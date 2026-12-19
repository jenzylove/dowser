"""Historical spot vs 30 min TWAP gap for Montra launch pools on Elysium.

Reads slot0 of each pool through PoolManager.extsload at past blocks (archive RPC), sampled
every SAMPLE seconds, builds the same step TWAP the recorder builds, and reports how far spot
sits from it. That gap is what an honest move must fit inside the holder's deviation bound.

Needs `cast` (Foundry) on PATH for keccak.
python -I script/analysis/twap_lag.py [hours] [sample_seconds]
"""
import json
import statistics
import subprocess
import sys
import time
import urllib.error
import urllib.request

RPC = "https://rpc.montramarkets.xyz"
PM = "0xE2e105d3F7209A9DA11f83cCf3E7398a753823F1"
POOLS = {
    "MONTRA/KNTQ": "0x3e373dfe40db272433dca58527abac38dbd7acb0b6c92090c202a1eac7272a1d",
    "EQTR": "0x898996f6eee8c3eb91b597e5eff8566316d3746df59c38cec72856aece1e5795",
    "EACCAT": "0x35bd0e6a8b82e0e18b0381757d97ba01cde11a02740f006132dd40395ffc8ce2",
    "LEASH": "0x9efec8121638cf38c195ae18854d50893bdfc86d27d991756b0776ea769bc6e1",
    "UNSEEN": "0xc405f5a1878e005804ee20b3b0007860aefb552f58cb54b056ecbb8c39ca6d89",
    "HERMES": "0x3fe54b898fbf73073b994e23112fee747657b97f5fdcca27424a1c00b4d641a8",
    "LiquidV": "0xf8fd4b7062bba1c01d8d981e982cc80a8598a787280ce0c4ef08fee659a5217a",
    "PANTHEON": "0x454ced2b97c1c0024b555eb061f478f8a538393cddc2c7989b2b201f4657e25d",
}
WINDOW = 1800
BLOCK_TIME = 0.15


def rpc(batch):
    req = urllib.request.Request(RPC, data=json.dumps(batch).encode(), headers={"content-type": "application/json"})
    for attempt in range(8):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                out = json.loads(r.read())
            time.sleep(0.4)
            return out
        except urllib.error.HTTPError as e:
            if e.code != 429:
                raise
            time.sleep(2 ** attempt)
    raise SystemExit("rpc kept rate limiting")


def slot_of(pool_id):
    data = pool_id[2:] + "00" * 31 + "06"
    return subprocess.check_output(["cast", "keccak", "0x" + data], text=True).strip()


def tick_of(word):
    v = int(word, 16)
    t = (v >> 160) & ((1 << 24) - 1)
    return t - (1 << 24) if t >= (1 << 23) else t


def main():
    hours = float(sys.argv[1]) if len(sys.argv) > 1 else 6
    sample = int(sys.argv[2]) if len(sys.argv) > 2 else 30
    head = int(rpc([{"jsonrpc": "2.0", "id": 0, "method": "eth_blockNumber", "params": []}])[0]["result"], 16)
    step_blocks = int(sample / BLOCK_TIME)
    n = int(hours * 3600 / sample)
    blocks = [head - step_blocks * (n - i) for i in range(n + 1)]
    print(f"head {head}, {n + 1} samples every {sample}s over {hours}h")
    for name, pid in POOLS.items():
        slot = slot_of(pid)
        ticks = []
        for i in range(0, len(blocks), 50):
            batch = [
                {"jsonrpc": "2.0", "id": j, "method": "eth_call",
                 "params": [{"to": PM, "data": "0x1e2eaeaf" + slot[2:]}, hex(b)]}
                for j, b in enumerate(blocks[i:i + 50])
            ]
            out = rpc(batch)
            if not isinstance(out, list):
                raise SystemExit(f"rpc refused the batch: {out}")
            for r in sorted(out, key=lambda x: x["id"]):
                word = r.get("result", "0x0")
                if int(word, 16) == 0:
                    ticks.clear()  # pool not live yet at this block: start after it is
                    continue
                ticks.append(tick_of(word))
        per = WINDOW // sample
        if len(ticks) <= per:
            print(f"{name:12s} not enough history")
            continue
        gaps = []
        for i in range(per, len(ticks)):
            twap = sum(ticks[i - per:i]) / per  # each sample holds until the next
            gaps.append(abs(ticks[i] - twap))
        gaps.sort()
        q = lambda p: gaps[min(len(gaps) - 1, int(p * len(gaps)))]
        moved = max(ticks) - min(ticks)
        print(f"{name:12s} spot-vs-TWAP30 gap in ticks (~bps): p50 {q(0.5):7.0f}  p90 {q(0.9):7.0f}  "
              f"p99 {q(0.99):7.0f}  max {gaps[-1]:7.0f}   range over period {moved} ticks")


if __name__ == "__main__":
    main()
