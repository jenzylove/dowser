"""Pull Montra history for the replay.

Universe: every coin in Montra's top 2,400 by holders, plus the top 2,400 graduated coins (the API stops there,
which reaches down to coins with about 4 holders, so it covers every coin that
ever drew real buyers). For each coin: its metadata, every trade back to
launch (with the buyer wallet), hourly candles and current holders.

Writes one gzip JSON per coin to replay/cache/. Safe to rerun: coins already
pulled are skipped unless --refresh is given.
"""

import argparse
import concurrent.futures as cf
import gzip
import json
import os
import random
import sys
import time
import urllib.error
import urllib.request

API = "https://api.montramarkets.xyz"
HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(HERE, "cache")


def get(path, tries=8):
    url = API + path
    delay = 1.0
    for attempt in range(tries):
        try:
            req = urllib.request.Request(url, headers={"user-agent": "dowser-replay/1"})
            with urllib.request.urlopen(req, timeout=40) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            if e.code == 429:
                wait = float(e.headers.get("retry-after") or delay)
                time.sleep(wait + random.random())
                delay = min(delay * 2, 30)
                continue
            if e.code == 404:
                return None
            if attempt == tries - 1:
                raise
        except Exception:
            if attempt == tries - 1:
                raise
        time.sleep(delay + random.random())
        delay = min(delay * 2, 30)
    raise RuntimeError("gave up on " + url)


def universe():
    # Top 2,400 by holders today, plus top 2,400 graduated coins. The second
    # list brings back coins that ran and then died (most now have 3 holders
    # or fewer), so the replay is not judged on survivors only.
    seen, coins = set(), []
    for sort in ("holders", "graduated"):
        for page in range(1, 25):
            d = get(f"/api/tokens?sort={sort}&limit=100&page={page}")
            for c in d["tokens"]:
                a = c["address"].lower()
                if a not in seen:
                    seen.add(a)
                    coins.append(c)
    return coins


def pull_trades(addr):
    out, before = [], None
    while True:
        q = f"/api/tokens/{addr}/trades?limit=100" + (f"&before={before}" if before else "")
        d = get(q)
        page = (d or {}).get("trades") or []
        if not page:
            break
        out += page
        before = page[-1]["id"]
        if len(page) < 100:
            break
    out.sort(key=lambda t: (t["block"], t["logIndex"]))
    return out


def pull_candles(addr, launched_at):
    out, frm = [], launched_at - 3600_000
    now = int(time.time() * 1000)
    while frm < now:
        d = get(f"/api/tokens/{addr}/candles?interval=1h&from={frm}&limit=500")
        page = (d or {}).get("candles") or []
        if not page:
            break
        out += page
        nxt = page[-1]["t"] + 3600_000
        if nxt <= frm or len(page) < 500:
            break
        frm = nxt
    seen, dedup = set(), []
    for c in out:
        if c["t"] not in seen:
            seen.add(c["t"])
            dedup.append(c)
    return dedup


def pull_coin(meta, refresh=False):
    addr = meta["address"].lower()
    path = os.path.join(CACHE, addr + ".json.gz")
    if os.path.exists(path) and not refresh:
        return addr, "skip", 0
    trades = pull_trades(addr)
    candles = pull_candles(addr, meta["launchedAt"])
    holders = (get(f"/api/tokens/{addr}/holders?limit=100") or {}).get("holders") or []
    rec = {
        "pulledAt": int(time.time() * 1000),
        "meta": meta,
        "trades": trades,
        "candles": candles,
        "holders": holders,
    }
    tmp = path + ".tmp"
    with gzip.open(tmp, "wt", encoding="utf-8") as f:
        json.dump(rec, f)
    os.replace(tmp, path)
    return addr, "ok", len(trades)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--workers", type=int, default=6)
    ap.add_argument("--refresh", action="store_true")
    ap.add_argument("--limit", type=int, default=0)
    a = ap.parse_args()
    os.makedirs(CACHE, exist_ok=True)
    coins = universe()
    with open(os.path.join(CACHE, "_universe.json"), "w", encoding="utf-8") as f:
        json.dump({"pulledAt": int(time.time() * 1000), "coins": coins}, f)
    if a.limit:
        coins = coins[: a.limit]
    print(f"universe {len(coins)} coins", flush=True)
    done = trades = 0
    t0 = time.time()
    with cf.ThreadPoolExecutor(a.workers) as ex:
        futs = {ex.submit(pull_coin, c, a.refresh): c for c in coins}
        for fut in cf.as_completed(futs):
            c = futs[fut]
            try:
                addr, status, n = fut.result()
                trades += n
            except Exception as e:
                print(f"FAIL {c['symbol']} {c['address']}: {e}", flush=True)
                continue
            done += 1
            if done % 50 == 0:
                print(f"{done}/{len(coins)} coins, {trades} trades, {round(time.time() - t0)}s", flush=True)
    print(f"done {done}/{len(coins)} coins, {trades} trades, {round(time.time() - t0)}s", flush=True)


if __name__ == "__main__":
    sys.exit(main())
