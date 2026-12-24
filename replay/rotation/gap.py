# Addendum one: rotate on the gap between a composite's pool price and its basket value. Plan: docs/replay/PREREG-rotation.md
# Usage: python3 replay/rotation/gap.py DIR  (DIR holds composites.json from /api/composites and each composite's candles JSON)
import json, os, sys
from datetime import datetime, timezone

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from rotate import NAMES, START, COST, H, load, grid

D = 24 * H
BAND = 0.01

def run(d):
    comps = {x["address"]: x for x in json.load(open(os.path.join(d, "composites.json")))["composites"]}
    hours, ser = grid(load(d))
    usd = {}
    for a in NAMES:
        for c in json.load(open(os.path.join(d, a + ".json")))["candles"]:
            usd[c["t"]] = c["hypeUsd"]
    ut = sorted(usd)
    now = max(comps[a]["value"]["at"] for a in NAMES)
    days = []
    for k in range(29, -1, -1):
        t = now - k * D
        if t < START:
            continue
        h = t - t % H
        if h > hours[-1]:
            h = hours[-1]
        i = hours.index(h)
        hu = usd[min(ut, key=lambda x: abs(x - h))]
        row = {}
        for a, n in NAMES.items():
            v = comps[a]["spark"][29 - k]
            if v is None or ser[n][i] is None:
                continue
            nav = v / hu  # basket value in HYPE per share
            row[n] = {"pool": ser[n][i], "nav": nav, "prem": ser[n][i] / nav - 1}
        days.append((h, row))
    # hold one composite; value tracked in shares of what is held
    held = "Bedrock"
    hype0 = 1.0
    shares = hype0 / days[0][1][held]["pool"]
    log = []
    for j, (h, row) in enumerate(days):
        best = min(row, key=lambda n: row[n]["prem"])
        if best != held and row[held]["prem"] - row[best]["prem"] >= BAND:
            hype = shares * row[held]["pool"] * (1 - COST)
            log.append({"at": datetime.fromtimestamp(h / 1000, timezone.utc).strftime("%d %b"), "from": held, "to": best,
                        "fromPremium": round(row[held]["prem"] * 100, 2), "toPremium": round(row[best]["prem"] * 100, 2)})
            held = best
            shares = hype / row[held]["pool"]
    last = days[-1][1]
    first = days[0][1]
    out = {
        "days": len(days),
        "premiums by day (pool over basket, %)": {datetime.fromtimestamp(h / 1000, timezone.utc).strftime("%d %b"): {n: round(r[n]["prem"] * 100, 2) for n in r} for h, r in days},
        "moves": log,
        "rule at basket value": round(shares * last[held]["nav"] / (hype0 / first["Bedrock"]["pool"] * first["Bedrock"]["pool"]), 4),
        "rule at pool price": round(shares * last[held]["pool"], 4),
    }
    for n in NAMES.values():
        s = 1.0 / first[n]["pool"]
        out[f"hold {n} at basket value"] = round(s * last[n]["nav"], 4)
        out[f"hold {n} at pool price"] = round(s * last[n]["pool"], 4)
    return out, days

if __name__ == "__main__":
    out, _ = run(sys.argv[1])
    print(json.dumps(out, indent=1))
