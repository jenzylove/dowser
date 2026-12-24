# Addendum four: lean the four baskets toward the strongest. Plan: docs/replay/PREREG-rotation.md
# Usage: python3 replay/rotation/lean.py DIR
import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from rotate import NAMES, START, COST, H, load, grid

D = 24
DRIFT = 0.05
AIMS = [0.40, 0.30, 0.20, 0.10]
EQUAL = [0.25, 0.25, 0.25, 0.25]

def dd(path):
    hi, worst = path[0], 0.0
    for v in path:
        hi = max(hi, v); worst = max(worst, 1 - v / hi)
    return worst

def run(hours, ser, look_days=3, lag=0, aims=AIMS, flip=False):
    names = list(NAMES.values())
    i0 = next(i for i, t in enumerate(hours) if t >= START)
    steps = list(range(i0, len(hours), D))
    if steps[-1] != len(hours) - 1:
        steps.append(len(hours) - 1)
    px = lambda n, i: ser[n][i]

    def aim_at(i):
        """Aims from the ranking as seen at hour i."""
        if aims == EQUAL:
            return {n: 0.25 for n in names}
        st = {}
        for n in names:
            j = i - look_days * D
            st[n] = px(n, i) / px(n, j) if j >= 0 and px(n, j) else 1.0
        order = sorted(names, key=lambda n: st[n], reverse=not flip)
        return {n: aims[k] for k, n in enumerate(order)}

    # start: all in Bedrock
    sh = {n: 0.0 for n in names}
    sh["Bedrock"] = 1.0 / px("Bedrock", i0)
    path, moves, paid = [], 0, 0.0
    for k, i in enumerate(steps):
        v = sum(sh[n] * px(n, i) for n in names)
        if i != steps[-1] or k == 0:
            sig = steps[k - lag] if k - lag >= 0 else None
            if sig is not None:
                a = aim_at(sig)
                w = {n: sh[n] * px(n, i) / v for n in names}
                if max(abs(w[n] - a[n]) for n in names) > DRIFT:
                    c = v * 0.5 * sum(abs(a[n] - w[n]) for n in names) * COST
                    paid += c; v -= c; moves += 1
                    sh = {n: v * a[n] / px(n, i) for n in names}
        path.append(v)
    return {"end": round(path[-1], 4), "moves": moves, "cost paid": round(paid, 4), "worst drop": round(dd(path), 4)}

def main(d):
    hours, ser = grid(load(d))
    i0 = next(i for i, t in enumerate(hours) if t >= START)
    steps = list(range(i0, len(hours), D))
    if steps[-1] != len(hours) - 1:
        steps.append(len(hours) - 1)
    bed = [ser["Bedrock"][i] / ser["Bedrock"][i0] for i in steps]
    res = {
        "data": {"hours": len(hours), "daily steps": len(steps)},
        "Bedrock alone": {"end": round(bed[-1], 4), "worst drop": round(dd(bed), 4)},
        "equal parts, kept equal": run(hours, ser, aims=EQUAL),
        "equal parts, a day late": run(hours, ser, aims=EQUAL, lag=1),
        "lean, 3 days (primary)": run(hours, ser, 3),
        "lean, 3 days, a day late": run(hours, ser, 3, lag=1),
        "lean, 2 days": run(hours, ser, 2),
        "lean, 5 days": run(hours, ser, 5),
        "opposite lean, 3 days": run(hours, ser, 3, flip=True),
    }
    print(json.dumps(res, indent=1))

if __name__ == "__main__":
    main(sys.argv[1])
