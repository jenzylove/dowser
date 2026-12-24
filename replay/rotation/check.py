# Addendum three: is the one composite result real, and does holding all four hold up at pool prices alone?
# Plan: docs/replay/PREREG-rotation.md. Usage: python3 replay/rotation/check.py DIR
import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gap
from rotate import COST

BAND = 0.01
DRIFT = 0.05

def dd(path):
    hi, worst = path[0], 0.0
    for v in path:
        hi = max(hi, v); worst = max(worst, 1 - v / hi)
    return worst

def one(days, lag):
    """The one composite rule at pool prices. lag 0: today's gaps; lag 1: the gaps measured the day before."""
    held = "Bedrock"; sh = 1.0 / days[0][1][held]["pool"]; moves = 0; path = []
    for j, (h, row) in enumerate(days):
        if j >= lag:
            sig = days[j - lag][1]
            ok = [n for n in sig if n in row]
            if held in ok:
                best = min(ok, key=lambda n: sig[n]["prem"])
                if best != held and sig[held]["prem"] - sig[best]["prem"] >= BAND:
                    v = sh * row[held]["pool"] * (1 - COST)
                    held = best; sh = v / row[held]["pool"]; moves += 1
        path.append(sh * row[held]["pool"])
    return {"end at pool prices": round(path[-1], 4), "moves": moves, "worst drop": round(dd(path), 4)}

def main(d):
    out, days = gap.run(d)
    names = list(days[0][1].keys())
    first = days[0][1]
    gaps = [abs(r[n]["prem"]) for _, r in days for n in r]
    big = sum(1 for g in gaps if g > 0.015)
    bed = [r["Bedrock"]["pool"] / first["Bedrock"]["pool"] for _, r in days]
    eq0 = {n: 0.25 / first[n]["pool"] for n in names}
    eq = [sum(eq0[n] * r[n]["pool"] for n in names) for _, r in days]
    # all four, kept equal: entered from Bedrock, set back to a quarter each when one drifts 5 points
    v = 1.0 - COST * 0.75
    sh = {n: v * 0.25 / first[n]["pool"] for n in names}
    kept = []; resets = 0; paid = COST * 0.75
    for j, (h, r) in enumerate(days):
        v = sum(sh[n] * r[n]["pool"] for n in names)
        if j:
            w = {n: sh[n] * r[n]["pool"] / v for n in names}
            if max(abs(w[n] - 0.25) for n in names) > DRIFT:
                c = v * 0.5 * sum(abs(0.25 - w[n]) for n in names) * COST
                paid += c; v -= c; resets += 1
                sh = {n: v * 0.25 / r[n]["pool"] for n in names}
        kept.append(v)
    res = {
        "data": {"days": len(days), "first": days[0][0], "last": days[-1][0]},
        "one composite, as first run (at basket value / at pool prices)": [out["rule at basket value"], out["rule at pool price"]],
        "check one: one composite, today's gaps": one(days, 0),
        "check one: one composite, gaps a day late": one(days, 1),
        "check two: measured gaps over 1.5 points": {"count": big, "of": len(gaps), "share": round(big / len(gaps), 3), "largest": round(max(gaps) * 100, 2)},
        "check three, pool prices only": {
            "Bedrock alone": {"end": round(bed[-1], 4), "worst drop": round(dd(bed), 4)},
            "all four equal, never moved": {"end": round(eq[-1], 4), "worst drop": round(dd(eq), 4)},
            "each alone, end": {n: round(days[-1][1][n]["pool"] / first[n]["pool"], 4) for n in names},
        },
        "check four: all four, kept equal": {"end at pool prices": round(kept[-1], 4), "resets": resets, "cost paid": round(paid, 4), "worst drop": round(dd(kept), 4)},
    }
    print(json.dumps(res, indent=1))

if __name__ == "__main__":
    main(sys.argv[1])
