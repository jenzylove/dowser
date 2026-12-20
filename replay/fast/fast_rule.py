"""Fast entry rule, preregistered in docs/replay/PREREG-fast-entry.md.

For every launch in a scan folder: look at it CHECK_MIN minutes after launch. Enter if at least
MIN_BUYERS different wallets have bought and the price is at most MAX_PX times the first trade price.
Exit at TP times entry, or at SL times entry, or at the last trade inside 24 hours.

Two fills are reported:
  tuned:     entry at the last trade price at the check (the method used on week one)
  realistic: entry at the first trade at least LAG_S seconds after the check, 1% fee each way
Usage: python -I replay/fast/fast_rule.py <scan folder> [check_min]
"""
import gzip, json, os, statistics as st, sys

MIN_BUYERS, MAX_PX, TP, SL, LAG_S, FEE = 50, 2.0, 3.0, 0.7, 30, 0.01
H, MIN = 3600_000, 60_000


def exit_mult(ts, px, i, p0, T):
    for k in range(i, len(ts)):
        if ts[k] > T + 24 * H:
            break
        g = px[k] / p0
        if g >= TP:
            return TP
        if g <= SL:
            return g
    last = [k for k in range(i, len(ts)) if ts[k] <= T + 24 * H]
    return px[last[-1]] / p0 if last else 1.0


def main():
    folder, check = sys.argv[1], float(sys.argv[2]) if len(sys.argv) > 2 else 2
    tuned, real = [], []
    for e in os.scandir(folder):
        if not e.name.endswith(".json.gz"):
            continue
        r = json.load(gzip.open(e.path, "rt", encoding="utf-8"))
        t = r["trades"]
        if len(t) < 2:
            continue
        L = r["meta"]["launchedAt"]
        ts = [x["t"] for x in t]; px = [float(x["price"]) for x in t]
        T = L + check * MIN
        i = 0
        while i < len(ts) and ts[i] <= T:
            i += 1
        if i == 0 or px[i - 1] <= 0 or px[0] <= 0:
            continue
        buyers = len({t[k]["trader"] for k in range(i) if t[k]["isBuy"]})
        if buyers < MIN_BUYERS or px[i - 1] / px[0] > MAX_PX:
            continue
        sym = r["meta"].get("symbol", "?")
        tuned.append((sym, exit_mult(ts, px, i, px[i - 1], T)))
        j = i
        while j < len(ts) and ts[j] < T + LAG_S * 1000:
            j += 1
        if j < len(ts) and px[j] > 0:
            g = exit_mult(ts, px, j + 1, px[j], ts[j])
            real.append((sym, g * (1 - FEE) * (1 - FEE)))
    for name, v in (("tuned", tuned), ("realistic", real)):
        m = [x for _, x in v]
        if not m:
            print(name, "no trades"); continue
        print(f"{name:9} trades {len(m):4}  mean {st.mean(m):.3f}x  median {st.median(m):.3f}x  "
              f"wins {sum(x > 1 for x in m) / len(m):.0%}  hit 3x {sum(x >= TP * 0.97 for x in m)}")


if __name__ == "__main__":
    main()
