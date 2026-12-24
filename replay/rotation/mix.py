# Addendum two: hold all four composites at once, weighted by premium rank. Plan: docs/replay/PREREG-rotation.md
# Usage: python3 replay/rotation/mix.py DIR
import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gap
from rotate import COST

TARGET = [0.40, 0.30, 0.20, 0.10]
BAND = 0.01

def dd(path):
    hi, worst = path[0], 0.0
    for v in path:
        hi = max(hi, v); worst = max(worst, 1 - v / hi)
    return worst

def main(d):
    _, days = gap.run(d)
    names = list(days[0][1].keys())
    # one composite (addendum one), with its daily path at basket value
    held = "Bedrock"; sh = 1.0 / days[0][1][held]["pool"]; one_path = []; one_moves = 0; one_cost = 0.0
    for h, row in days:
        best = min(row, key=lambda n: row[n]["prem"])
        if best != held and row[held]["prem"] - row[best]["prem"] >= BAND:
            v = sh * row[held]["pool"]; one_cost += v * COST
            held = best; sh = v * (1 - COST) / row[held]["pool"]; one_moves += 1
        one_path.append(sh * row[held]["nav"])
    # four at once
    def targets(row):
        r = sorted(row, key=lambda n: row[n]["prem"])
        return {n: TARGET[i] for i, n in enumerate(r)}
    row0 = days[0][1]; t0 = targets(row0)
    cost = COST * 1.0 * 0.5 * (abs(1 - t0["Bedrock"]) + sum(t0[n] for n in names if n != "Bedrock"))  # entry from all-Bedrock-like start: pay on what changes hands
    val = 1.0 - cost
    shares = {n: val * t0[n] / row0[n]["pool"] for n in names}
    mix_path = []; moves = 0; paid = cost
    for j, (h, row) in enumerate(days):
        if j:
            big = max(shares, key=lambda n: shares[n] * row[n]["pool"])
            best = min(row, key=lambda n: row[n]["prem"])
            if best != big and row[big]["prem"] - row[best]["prem"] >= BAND:
                v = sum(shares[n] * row[n]["pool"] for n in names)
                w = {n: shares[n] * row[n]["pool"] / v for n in names}
                t = targets(row)
                turn = 0.5 * sum(abs(t[n] - w[n]) for n in names)
                c = v * turn * COST; paid += c; v -= c; moves += 1
                shares = {n: v * t[n] / row[n]["pool"] for n in names}
        mix_path.append(sum(shares[n] * row[n]["nav"] for n in names))
    last = days[-1][1]
    eq = {n: 0.25 / row0[n]["pool"] for n in names}
    eq_path = [sum(eq[n] * r[n]["nav"] for n in names) for _, r in days]
    bed = 1.0 / row0["Bedrock"]["pool"]
    bed_path = [bed * r["Bedrock"]["nav"] for _, r in days]
    out = {
        "one composite": {"end at basket value": round(one_path[-1], 4), "moves": one_moves, "cost paid": round(one_cost, 4), "worst drop": round(dd(one_path), 4)},
        "all four, weighted": {"end at basket value": round(mix_path[-1], 4), "end at pool prices": round(sum(shares[n] * last[n]["pool"] for n in names), 4), "rebalances": moves, "cost paid": round(paid, 4), "worst drop": round(dd(mix_path), 4)},
        "all four, equal, never moved": {"end at basket value": round(eq_path[-1], 4), "worst drop": round(dd(eq_path), 4)},
        "hold Bedrock": {"end at basket value": round(bed_path[-1], 4), "worst drop": round(dd(bed_path), 4)},
    }
    print(json.dumps(out, indent=1))

if __name__ == "__main__":
    main(sys.argv[1])
