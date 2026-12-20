"""Where each early buyer's money came from, for the bundle rule.

For every cached HYPE coin, the early buyers are the wallets that bought in the
coin's first LAUNCH_MIN minutes. For each one this fetches, from the Elysium
explorer API, the native HYPE it received (normal and internal transfers) in
the LOOKBACK_H hours up to its first early buy, and the coin itself that other
addresses sent it before that buy. Every sender is checked with eth_getCode so
the engine can ignore money that came from contracts (routers, the pool
manager, bridges), and every plain wallet sender gets its nonce as of the
transfer's block, so the engine can ignore services that send thousands of
transactions (exchange and bridge solver wallets).

Writes replay/cache/_funding.json.gz. Safe to stop and rerun: wallets and coins
windows already fetched for a wallet are never fetched again.

Usage: python replay/funding.py [--coins N] [--minutes M] [--lookback H]
"""

import argparse
import concurrent.futures as cf
import gzip
import json
import os
import random
import sys
import threading
import time
import urllib.error
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(HERE, "cache")
OUT = os.path.join(CACHE, "_funding.json.gz")
API = "https://elysium.kinetiq.xyz/api"
RPC = "https://rpc.montramarkets.xyz"
UA = {"user-agent": "dowser-replay/1"}
PAGE = 1000
MAX_PAGES = 10  # the API refuses page * offset above 10000
ZERO = "0x0000000000000000000000000000000000000000"

# The API allows 5 calls a second; keep well under it.
_rate_lock = threading.Lock()
_last = [0.0]
MIN_GAP = 0.25


def _pace():
    with _rate_lock:
        now = time.time()
        wait = _last[0] + MIN_GAP - now
        if wait > 0:
            time.sleep(wait)
        _last[0] = time.time()


stats = {"calls": 0, "retries": 0}


def api(params, tries=10):
    q = "&".join(f"{k}={v}" for k, v in params.items())
    url = f"{API}?{q}"
    delay = 1.0
    for attempt in range(tries):
        _pace()
        stats["calls"] += 1
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
                d = json.load(r)
            res = d.get("result")
            if isinstance(res, list):
                return res
            msg = str(d.get("message", "")) + " " + str(res)
            if "No transactions found" in msg or "No token transfers found" in msg or "No internal transactions found" in msg:
                return []
            # Rate limit answers come back as NOTOK with a 200.
        except urllib.error.HTTPError as e:
            if e.code not in (429, 500, 502, 503, 504):
                raise
        except Exception:
            pass
        stats["retries"] += 1
        time.sleep(delay + random.random())
        delay = min(delay * 2, 30)
    raise RuntimeError("gave up on " + url)


def rpc_batch(calls, tries=8):
    """JSON-RPC calls in batches of 50 (the RPC limit). Returns results in order."""
    out = []
    for k in range(0, len(calls), 50):
        chunk = calls[k : k + 50]
        body = json.dumps([{"jsonrpc": "2.0", "id": i, "method": m, "params": p} for i, (m, p) in enumerate(chunk)]).encode()
        delay = 1.0
        for attempt in range(tries):
            try:
                req = urllib.request.Request(RPC, data=body, headers={**UA, "content-type": "application/json"})
                with urllib.request.urlopen(req, timeout=60) as r:
                    res = json.load(r)
                if not isinstance(res, list):
                    raise RuntimeError(str(res))
                by = {x["id"]: x.get("result") for x in res}
                if any(by.get(i) is None for i in range(len(chunk))):
                    raise RuntimeError("missing result")
                out += [by[i] for i in range(len(chunk))]
                break
            except Exception:
                if attempt == tries - 1:
                    raise
                time.sleep(delay + random.random())
                delay = min(delay * 2, 30)
    return out


def add_nonces(rows):
    """Transactions each wallet sender had sent as of the transfer's block. A service
    (exchange, bridge solver, bot) has thousands; a wallet set up to seed a farm has few."""
    need = [r for r in rows if r.get("fromIsContract") is False and "fromNonce" not in r]
    res = rpc_batch([("eth_getTransactionCount", [r["from"], hex(r["block"])]) for r in need])
    for r, n in zip(need, res):
        r["fromNonce"] = int(n, 16)


def get_code(addrs, tries=8):
    """eth_getCode for many addresses in batches of 50 (the RPC limit). True if the address has code."""
    out = {}
    addrs = list(addrs)
    for k in range(0, len(addrs), 50):
        chunk = addrs[k : k + 50]
        body = json.dumps(
            [{"jsonrpc": "2.0", "id": i, "method": "eth_getCode", "params": [a, "latest"]} for i, a in enumerate(chunk)]
        ).encode()
        delay = 1.0
        for attempt in range(tries):
            try:
                req = urllib.request.Request(RPC, data=body, headers={**UA, "content-type": "application/json"})
                with urllib.request.urlopen(req, timeout=60) as r:
                    res = json.load(r)
                if not isinstance(res, list):
                    raise RuntimeError(str(res))
                by = {x["id"]: x.get("result") for x in res}
                if any(by.get(i) is None for i in range(len(chunk))):
                    raise RuntimeError("missing result")
                for i, a in enumerate(chunk):
                    code = by[i] or "0x"
                    # An EIP-7702 delegated account is still a person's wallet.
                    out[a] = not (code == "0x" or code.startswith("0xef0100"))
                break
            except Exception:
                if attempt == tries - 1:
                    raise
                time.sleep(delay + random.random())
                delay = min(delay * 2, 30)
    return out


def is_hype(meta):
    q = meta.get("quote") or {}
    return q.get("native") is True or q.get("symbol") == "HYPE"


def early_buyers(raw, minutes):
    """Wallet -> (first buy time ms, block) for buys in the first minutes, creator left out."""
    m = raw["meta"]
    creator = (m.get("creator") or "").lower()
    end = m["launchedAt"] + minutes * 60_000
    out = {}
    for t in sorted(raw["trades"], key=lambda x: (x["block"], x["logIndex"])):
        if t["t"] > end:
            break
        if not t["isBuy"]:
            continue
        sender = (t.get("sender") or "").lower()
        w = creator if creator and sender == creator else t["trader"].lower()
        if w == creator or w in out:
            continue
        out[w] = (t["t"], t["block"])
    return out


def load_cache(minutes):
    coins = []
    for f in sorted(os.listdir(CACHE)):
        if not (f.startswith("0x") and f.endswith(".json.gz")):
            continue
        try:
            with gzip.open(os.path.join(CACHE, f)) as fh:
                raw = json.load(fh)
        except Exception:
            continue  # still being written by pull.py
        if not is_hype(raw["meta"]):
            continue
        m = raw["meta"]
        coins.append(
            {
                "address": m["address"].lower(),
                "symbol": m.get("symbol", ""),
                "launchedAt": m["launchedAt"],
                "mcap": float(m.get("marketCap") or 0),
                "buyers": early_buyers(raw, minutes),
            }
        )
    return coins


def load_state(lookback, minutes):
    if os.path.exists(OUT):
        with gzip.open(OUT) as fh:
            s = json.load(fh)
        if s["lookbackH"] != lookback or s["launchMin"] != minutes:
            sys.exit(f"{OUT} was built with lookback {s['lookbackH']}h and {s['launchMin']} minutes; delete it to change")
        return s
    return {"lookbackH": lookback, "launchMin": minutes, "wallets": {}, "coins": {}, "code": {}}


_save_lock = threading.Lock()


def save(state):
    with _save_lock:
        tmp = OUT + ".tmp"
        with gzip.open(tmp, "wt", encoding="utf8") as fh:
            json.dump(state, fh, separators=(",", ":"))
        os.replace(tmp, OUT)


def incoming(action, w, end_block, start_t):
    """Native transfers into w at or before end_block, back to start_t (seconds). Newest first."""
    got = []
    truncated = False
    for page in range(1, MAX_PAGES + 1):
        res = api(
            {
                "module": "account",
                "action": action,
                "address": w,
                "sort": "desc",
                "endblock": end_block,
                "page": page,
                "offset": PAGE,
            }
        )
        for x in res:
            if int(x["timeStamp"]) < start_t:
                continue
            if x.get("to", "").lower() != w or x.get("isError", "0") != "0" or int(x.get("value") or 0) == 0:
                continue
            got.append(x)
        if len(res) < PAGE or int(res[-1]["timeStamp"]) < start_t:
            break
        if page == MAX_PAGES:
            truncated = True
    return got, truncated


def fetch_window(w, buy_t, buy_block, lookback):
    """Native HYPE into w (normal and internal) in the lookback hours up to one buy."""
    start_t = buy_t // 1000 - lookback * 3600
    rows = []
    truncated = False
    for action, internal in (("txlist", False), ("txlistinternal", True)):
        got, tr = incoming(action, w, buy_block, start_t)
        truncated = truncated or tr
        for x in got:
            rows.append(
                {
                    "from": x["from"].lower(),
                    "t": int(x["timeStamp"]) * 1000,
                    "block": int(x["blockNumber"]),
                    "valueWei": x["value"],
                    "internal": internal,
                    "hash": x["hash"],
                }
            )
    return w, [start_t * 1000, buy_t], rows, truncated


def covered(entry, buy_t, lookback):
    need = buy_t - lookback * 3_600_000
    return any(s <= need and e >= buy_t for s, e in entry["ranges"])


def merge(entry, rng, rows, truncated):
    seen = {(r["hash"], r["internal"], r["from"], r["valueWei"]) for r in entry["in"]}
    for r in rows:
        k = (r["hash"], r["internal"], r["from"], r["valueWei"])
        if k not in seen:
            seen.add(k)
            entry["in"].append(r)
    entry["in"].sort(key=lambda r: r["t"])
    entry["ranges"].append(rng)
    entry["truncated"] = entry["truncated"] or truncated


def fetch_coin_transfers(coin, minutes):
    """Transfers of the coin in its first minutes, to early buyers, from anyone but the zero address."""
    end_t = coin["launchedAt"] // 1000 + minutes * 60
    buyers = coin["buyers"]
    keep = []
    truncated = False
    for page in range(1, MAX_PAGES + 1):
        res = api(
            {
                "module": "account",
                "action": "tokentx",
                "contractaddress": coin["address"],
                "sort": "asc",
                "page": page,
                "offset": PAGE,
            }
        )
        for x in res:
            if int(x["timeStamp"]) > end_t:
                continue
            to = x["to"].lower()
            fr = x["from"].lower()
            if to in buyers and fr != ZERO and fr != to:
                keep.append(
                    {
                        "from": fr,
                        "to": to,
                        "t": int(x["timeStamp"]) * 1000,
                        "block": int(x["blockNumber"]),
                        "valueWei": x["value"],
                        "hash": x["hash"],
                    }
                )
        if len(res) < PAGE or int(res[-1]["timeStamp"]) > end_t:
            break
        if page == MAX_PAGES:
            truncated = True
    return {"transfers": keep, "truncated": truncated}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--coins", type=int, default=0, help="only the N biggest coins by market cap (0 = all)")
    ap.add_argument("--minutes", type=int, default=10, help="early buyer window, matches BUNDLE_LAUNCH_MIN")
    ap.add_argument("--lookback", type=int, default=48, help="hours of funding history before each buy")
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--first", default="", help="comma separated coin addresses to do first")
    args = ap.parse_args()

    t0 = time.time()
    coins = load_cache(args.minutes)
    coins.sort(key=lambda c: -c["mcap"])
    first = [a.strip().lower() for a in args.first.split(",") if a.strip()]
    coins.sort(key=lambda c: (0 if c["address"] in first else 1))
    if args.coins:
        coins = coins[: args.coins]
    print(f"{len(coins)} HYPE coins, {sum(len(c['buyers']) for c in coins)} early buyer pairs, loaded in {time.time() - t0:.0f}s", flush=True)

    state = load_state(args.lookback, args.minutes)
    code = state["code"]

    # Contract buyers (routers, aggregators) have no personal funding to trace.
    all_buyers = sorted({w for c in coins for w in c["buyers"]})
    todo_code = [a for a in all_buyers if a not in code]
    if todo_code:
        code.update(get_code(todo_code))
        save(state)
    print(f"{len(all_buyers)} early buyer wallets, {sum(1 for a in all_buyers if code[a])} are contracts", flush=True)

    done_w = state["wallets"]
    done_c = state["coins"]
    t_start = time.time()
    calls0 = stats["calls"]
    for ci, coin in enumerate(coins):
        addr = coin["address"]
        # Only windows not already fetched for this wallet (it may have bought other coins).
        jobs = []
        for w, (bt, bb) in coin["buyers"].items():
            if code[w]:
                continue
            e = done_w.get(w)
            if e is None or not covered(e, bt, args.lookback):
                jobs.append((w, bt, bb))
        with cf.ThreadPoolExecutor(args.workers) as ex:
            futs = [ex.submit(fetch_window, w, bt, bb, args.lookback) for w, bt, bb in jobs]
            for f in cf.as_completed(futs):
                w, rng, rows, tr = f.result()
                merge(done_w.setdefault(w, {"ranges": [], "in": [], "truncated": False}), rng, rows, tr)
        wallets = jobs
        if addr not in done_c:
            done_c[addr] = fetch_coin_transfers(coin, args.minutes)
        # Classify every sender seen so far.
        senders = set()
        for w in coin["buyers"]:
            for r in done_w.get(w, {}).get("in", []):
                senders.add(r["from"])
        for r in done_c[addr]["transfers"]:
            senders.add(r["from"])
        new = [a for a in senders if a not in code]
        if new:
            code.update(get_code(new))
        for w in coin["buyers"]:
            for r in done_w.get(w, {}).get("in", []):
                r["fromIsContract"] = code[r["from"]]
        for r in done_c[addr]["transfers"]:
            r["fromIsContract"] = code[r["from"]]
        add_nonces([r for w in coin["buyers"] for r in done_w.get(w, {}).get("in", [])] + done_c[addr]["transfers"])
        save(state)
        el = time.time() - t_start
        print(
            f"[{ci + 1}/{len(coins)}] {coin['symbol']} {len(coin['buyers'])} buyers, {len(wallets)} fetched, "
            f"{len(done_c[addr]['transfers'])} coin transfers; total {len(done_w)} wallets, "
            f"{stats['calls'] - calls0} calls, {stats['retries']} retries, {el:.0f}s",
            flush=True,
        )
    print(f"done: {len(done_w)} wallets, {len(done_c)} coins, {stats['calls']} calls, {time.time() - t0:.0f}s", flush=True)


if __name__ == "__main__":
    main()
