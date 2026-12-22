"""How often the vault's buy check (fill price within d of the 60 s time weighted average) would block
a fast keeper buy. Uses the tuned rule and the fast keeper fill. Prints, per week, the ratio spread and the
mean of the trades the check lets through for d = 10%, 20%."""
import math, os, statistics as st, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import tune

WIN = 60_000
best = tune.json.load(open(tune.os.path.join(tune.HERE, "best.json")))
tune.EXEC = True
tune.BUY_LAG, tune.EXIT_LAG, tune.GUARD_WIN = 10_000, 3_000, 30_000


def ratio(c, cfg):
    ts, px = c["ts"], c["px"]
    T = c["L"] + cfg["check"] * tune.MIN
    j = 0
    while j < len(ts) and ts[j] < T + tune.BUY_LAG:
        j += 1
    if j >= len(ts):
        return None
    now, start = ts[j], ts[j] - WIN
    k = j - 1
    acc, end = 0.0, now
    while k >= 0 and end > start:
        a = max(ts[k], start)
        acc += math.log(px[k]) * (end - a)
        end = a
        k -= 1
    if end > start:
        return None
    return px[j] / math.exp(acc / WIN)


for folder in sys.argv[1:]:
    w = tune.load(folder)
    rows = []
    for c in w:
        m = tune.trade(c, best)
        if m is None:
            continue
        rows.append((ratio(c, best), m))
    r = sorted(x for x, _ in rows if x)
    print(f"--- {folder}  trades {len(rows)}  fill vs 60s average: median {st.median(r):.3f}  p75 {r[3*len(r)//4]:.3f}  p90 {r[9*len(r)//10]:.3f}")
    for d in (0.1, 0.2):
        ok = [m for x, m in rows if x and x <= 1 + d]
        print(f"  d={d:.0%}: allowed {len(ok)}/{len(rows)}  mean allowed {st.mean(ok):.3f}x  mean blocked {st.mean([m for x, m in rows if not (x and x <= 1 + d)] or [0]):.3f}x")
