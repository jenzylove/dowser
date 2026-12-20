"""Every Montra launch in a time window, straight from the chain, dead ones included.

Each launch initialises a Uniswap v4 pool on Elysium with Montra's launch hook. This reads every
PoolManager Initialize event in the window, keeps the ones with that hook, looks up each token's
metadata in Montra's API, and pulls its trades with pull.py into replay/cache-all/.

Usage: python -I replay/scan_launches.py --from 2026-11-10 --to 2026-11-17 [--workers 6]
"""
import argparse, concurrent.futures as cf, datetime as dt, json, os, random, sys, time, urllib.request
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import pull

RPC = "https://rpc.montramarkets.xyz"
PM = "0xe2e105d3f7209a9da11f83ccf3e7398a753823f1"
INIT = "0xdd466e674ea557f56295e2d0218a125ea4b4f0f6f3307b95f85e6110838d6438"
HOOK = "6b1216a40b65c83e9c9e18a562c446697b8cf8ec"
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), os.environ.get("SCAN_OUT", "cache-all"))

def rpc(method, params):
    req = urllib.request.Request(RPC, json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params}).encode(),
                                 {"content-type": "application/json", "user-agent": "dowser-replay/1"})
    delay = 1.0
    for _ in range(12):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                d = json.load(r)
            if "error" in d: raise RuntimeError(d["error"])
            return d["result"]
        except Exception as e:
            err = e
            time.sleep(delay + random.random()); delay = min(delay * 2, 30)
    raise err

def ts(b): return int(rpc("eth_getBlockByNumber", [hex(b), False])["timestamp"], 16)

def block_at(t):
    lo, hi = 1, int(rpc("eth_blockNumber", []), 16)
    while lo < hi:
        m = (lo + hi) // 2
        if ts(m) < t: lo = m + 1
        else: hi = m
    return lo

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--from", dest="a", required=True); ap.add_argument("--to", dest="b", required=True)
    ap.add_argument("--workers", type=int, default=6)
    o = ap.parse_args()
    t0 = int(dt.datetime.fromisoformat(o.a).replace(tzinfo=dt.timezone.utc).timestamp())
    t1 = int(dt.datetime.fromisoformat(o.b).replace(tzinfo=dt.timezone.utc).timestamp())
    b0, b1 = block_at(t0), block_at(t1)
    print(f"blocks {b0} to {b1}", flush=True)
    spans = [(s, min(s + 9_999, b1)) for s in range(b0, b1 + 1, 10_000)]
    tokens = {}
    os.makedirs(OUT, exist_ok=True)
    listf = os.path.join(OUT, f"_launches_{o.a}_{o.b}.json")
    if os.path.exists(listf):
        tokens = {k: tuple(v) for k, v in json.load(open(listf)).items()}
        spans = []
    with cf.ThreadPoolExecutor(3) as ex:
        for logs in ex.map(lambda s: rpc("eth_getLogs", [{"address": PM, "topics": [INIT], "fromBlock": hex(s[0]), "toBlock": hex(s[1])}]), spans):
            for l in logs:
                d = l["data"][2:]
                hooks = d[64 * 2 + 24: 64 * 3]  # fee, tickSpacing, hooks
                if hooks.lower() != HOOK: continue
                c0, c1 = "0x" + l["topics"][2][-40:], "0x" + l["topics"][3][-40:]
                tokens[l["topics"][1]] = (c0, c1)
    json.dump(tokens, open(listf, "w"))
    print(f"{len(tokens)} launches in the window", flush=True)
    os.makedirs(OUT, exist_ok=True)
    pull.CACHE = OUT
    cands = sorted({a for pair in tokens.values() for a in pair if a != "0x" + "0" * 40})
    def one(a):
        d = pull.get(f"/api/tokens?search={a}&limit=5") or {}
        m = next((t for t in d.get("tokens", []) if t["address"].lower() == a), None)
        if not m or not (t0 * 1000 <= m["launchedAt"] < t1 * 1000): return a, "notlaunch", 0
        # Optional: skip the trade pull for coins with fewer swaps than a rule could ever need.
        if int(m.get("swaps") or 0) < int(os.environ.get("SCAN_MIN_SWAPS", "0")): return a, "thin", 0
        return pull.pull_coin(m)
    done = {"ok": 0, "skip": 0, "notlaunch": 0, "thin": 0}
    with cf.ThreadPoolExecutor(o.workers) as ex:
        for i, (a, st, n) in enumerate(ex.map(one, cands)):
            done[st] = done.get(st, 0) + 1
            if i % 200 == 0: print(i, len(cands), done, flush=True)
    json.dump({"from": o.a, "to": o.b, "blocks": [b0, b1], "launches": len(tokens), "pulled": done}, open(os.path.join(OUT, "_scan.json"), "w"))
    print("done", done, flush=True)

if __name__ == "__main__":
    main()
