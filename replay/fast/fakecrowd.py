"""Crowds that have already left, as preregistered in docs/replay/PREREG-fast-tune.md, addendum seven.

python -I replay/fast/fakecrowd.py

The live rule plus one condition: at least one buy in the last W seconds before the check.
Fast keeper fill, dead launches booked at 0.98x.
"""
import json, os, statistics as st, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import tune, crowd

WEEKS = ["cache-all", "cache-wk2", "cache-wk3", "cache-wk4"]


def main():
    best = json.load(open(os.path.join(tune.HERE, "best.json")))
    tune.EXEC = True
    tune.BUY_LAG, tune.EXIT_LAG, tune.GUARD_WIN = 10_000, 3_000, tune.GW
    out = {}
    for f in WEEKS:
        rows = []
        for c in crowd.load(f):
            if not crowd.passes(c, best):
                continue
            T = c["L"] + best["check"] * tune.MIN
            last_buy = max((c["ts"][k] for k in range(len(c["ts"])) if c["ts"][k] <= T and c["buy"][k]), default=0)
            x = tune.trade(c, best)
            rows.append(((T - last_buy) / 1000, x is None, crowd.DEAD if x is None else x))
        print(f"--- {f}")
        res = {}
        for W in (None, 15, 30, 60):
            v = [r for r in rows if W is None or r[0] <= W]
            dead_all = sum(r[1] for r in rows)
            filled_all = len(rows) - dead_all
            dead = sum(r[1] for r in v)
            filled = len(v) - dead
            mean = st.mean(r[2] for r in v) if v else 0
            name = "live rule" if W is None else f"buy in last {W} s"
            print(f"  {name:18} trades {len(v):4}  mean {mean:.3f}x  dead bought {dead:3} of {dead_all:3}  filled kept {filled:4} of {filled_all:4}")
            res[name] = dict(trades=len(v), mean=round(mean, 4), dead=dead, dead_all=dead_all, filled=filled, filled_all=filled_all)
        gaps = sorted(r[0] for r in rows if r[1])
        print(f"  seconds from the last buy to the check, dead launches: {[round(g) for g in gaps]}")
        out[f] = res
    json.dump(out, open(os.path.join(tune.HERE, "fakecrowd-log.json"), "w"), indent=1)


if __name__ == "__main__":
    main()
