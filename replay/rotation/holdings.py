# Pick the basket whose holdings rose most, decided a day before, traded at pool prices.
# Asked on 24 Dec: should the pick rest on what each basket holds? Same data, fee and 1 point band as check.py.
# Usage: python3 replay/rotation/holdings.py DIR
import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gap
from rotate import NAMES, COST, H

D = gap.D

def navs(d):
    """Basket value in HYPE per share, by day, from Montra's daily dollar value and that hour's HYPE price."""
    comps = {x["address"]: x for x in json.load(open(os.path.join(d, "composites.json")))["composites"]}
    usd = {}
    for a in NAMES:
        for c in json.load(open(os.path.join(d, a + ".json")))["candles"]:
            usd[c["t"]] = c["hypeUsd"]
    ut = sorted(usd)
    now = max(comps[a]["value"]["at"] for a in NAMES)
    out = {}
    for k in range(29, -1, -1):
        h = now - k * D; h -= h % H
        hu = usd[min(ut, key=lambda x: abs(x - h))]
        for a, n in NAMES.items():
            v = comps[a]["spark"][29 - k]
            if v is not None:
                out.setdefault(n, {})[h] = v / hu
    return out

def run(days, nav, look, band=0.01):
    held = "Bedrock"; sh = 1 / days[0][1][held]["pool"]; moves = 0; path = []
    for j, (h, row) in enumerate(days):
        if j:
            hp = days[j - 1][0]
            tr = {n: (nav[n][hp] / nav[n][hp - look * D] - 1) if hp - look * D in nav[n] and hp in nav[n] else None for n in row}
            if all(v is not None for v in tr.values()):
                best = max(tr, key=tr.get)
                if best != held and tr[best] - tr[held] >= band:
                    v = sh * row[held]["pool"] * (1 - COST); held = best; sh = v / row[best]["pool"]; moves += 1
        path.append(sh * row[held]["pool"])
    hi, dd = path[0], 0.0
    for v in path:
        hi = max(hi, v); dd = max(dd, 1 - v / hi)
    return {"end at pool prices": round(path[-1], 4), "moves": moves, "worst drop": round(dd, 4)}

if __name__ == "__main__":
    _, days = gap.run(sys.argv[1])
    nav = navs(sys.argv[1])
    print(json.dumps({f"holdings rose most over {k} days": run(days, nav, k) for k in (3, 7)}, indent=1))
