"""What happens above the price cap, as preregistered in docs/replay/PREREG-fast-tune.md, addendum six.

python -I replay/fast/bands.py            bands by price at the check, weeks one to four
python -I replay/fast/bands.py --live     the launches the live keeper checked, pulled fresh and replayed

Fast keeper fill, exits untouched, dead launches booked at 0.98x.
"""
import gzip, json, os, statistics as st, sys, urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import tune, crowd

BANDS = [(0, 1.5), (1.5, 2), (2, 3), (3, 5), (5, 1e18)]
WEEKS = ["cache-all", "cache-wk2", "cache-wk3", "cache-wk4"]
FEED = "https://dowser-keeper-production.up.railway.app/checks.json"


def setup():
    best = json.load(open(os.path.join(tune.HERE, "best.json")))
    tune.EXEC = True
    tune.BUY_LAG, tune.EXIT_LAG, tune.GUARD_WIN = 10_000, 3_000, tune.GW
    return best


def look(c, best):
    """(buyers at the check, price at the check over the first trade, result, peak over the buy, minutes to the peak)."""
    ts, px = c["ts"], c["px"]
    T = c["L"] + best["check"] * tune.MIN
    i = 0
    while i < len(ts) and ts[i] <= T:
        i += 1
    if i == 0 or px[0] <= 0 or px[i - 1] <= 0:
        return None
    buyers = len({c["who"][k] for k in range(i) if c["buy"][k]})
    r = px[i - 1] / px[0]
    j = i
    while j < len(ts) and ts[j] < T + tune.BUY_LAG:
        j += 1
    if j >= len(ts) or px[j] <= 0:
        return buyers, r, crowd.DEAD, 1.0, 0
    x = tune.trade(c, {**best, "buyers": 0, "max_px": 1e18})
    end = ts[j] + best["hold"] * tune.H
    peak, at = px[j], ts[j]
    for k in range(j + 1, len(ts)):
        if ts[k] > end:
            break
        if px[k] > peak:
            peak, at = px[k], ts[k]
    return buyers, r, (crowd.DEAD if x is None else x), peak / px[j], (at - ts[j]) / 60_000


def row(v):
    if not v:
        return "trades    0"
    m = [x[2] for x in v]
    return (f"trades {len(v):4}  mean {st.mean(m):.3f}x  median {st.median(m):.3f}x  won {sum(x > 1 for x in m) / len(m):4.0%}  "
            f"reached 2x after the buy {sum(x[3] >= 2 for x in v) / len(v):4.0%}  typical peak {st.median(x[3] for x in v):.2f}x")


def bands():
    best = setup()
    data = {}
    for f in WEEKS:
        data[f] = [x for x in (look(c, best) for c in crowd.load(f)) if x]
    out = {}
    for floor in (50, 80):
        for f in WEEKS + ["weeks one to three"]:
            src = sum((data[w] for w in WEEKS[:3]), []) if f.startswith("weeks") else data[f]
            print(f"--- {f}, {floor}+ buyers at the check")
            for lo, hi in BANDS:
                v = [x for x in src if x[0] >= floor and lo < x[1] <= hi]
                name = f"up to {hi}x" if lo == 0 else (f"above {lo}x" if hi > 100 else f"{lo}x to {hi}x")
                print(f"  {name:12} {row(v)}")
                out[f"{f}|{floor}|{name}"] = dict(trades=len(v), mean=round(st.mean(x[2] for x in v), 4) if v else None,
                                                  won=round(sum(x[2] > 1 for x in v) / len(v), 3) if v else None,
                                                  reached2x=round(sum(x[3] >= 2 for x in v) / len(v), 3) if v else None)
    print("--- settings that add a band for big crowds (live rule, plus the band)")
    for name, floor, cap in (("live rule alone", 10**9, 0), ("plus 80+ buyers up to 2x", 80, 2), ("plus 80+ buyers up to 3x", 80, 3),
                             ("plus 120+ buyers up to 3x", 120, 3), ("plus 120+ buyers up to 5x", 120, 5)):
        cells = []
        for f in WEEKS:
            v = [x[2] for x in data[f] if (x[0] >= 50 and x[1] <= 1.5) or (x[0] >= floor and x[1] <= cap)]
            cells.append(f"{st.mean(v):.3f}x ({len(v)})" if v else "none")
            out[f"setting|{name}|{f}"] = dict(trades=len(v), mean=round(st.mean(v), 4) if v else None)
        print(f"  {name:28} " + "   ".join(cells))
    json.dump(out, open(os.path.join(tune.HERE, "bands-log.json"), "w"), indent=1)


def live():
    import pull
    best = setup()
    folder = os.path.join(tune.ROOT, "cache-live")
    os.makedirs(folder, exist_ok=True)
    pull.CACHE = folder
    checks = json.load(urllib.request.urlopen(urllib.request.Request(FEED, headers={"user-agent": "dowser-replay/1"}), timeout=30))
    checks = checks if isinstance(checks, list) else checks.get("checks", [])
    out = []
    for c in sorted(checks, key=lambda x: x["at"]):
        a = c["token"].lower()
        d = pull.get(f"/api/tokens?search={a}&limit=5") or {}
        meta = next((t for t in d.get("tokens", []) if t["address"].lower() == a), None)
        if not meta:
            print(c["symbol"], "not found"); continue
        pull.pull_coin(meta, refresh=True)
        r = json.load(gzip.open(os.path.join(folder, a + ".json.gz"), "rt", encoding="utf-8"))
        t = r["trades"]
        coin = dict(L=r["meta"]["launchedAt"], ts=[x["t"] for x in t], px=[float(x["price"]) for x in t],
                    q=[float(x["quoteAmount"]) for x in t], buy=[x["isBuy"] for x in t], who=[x["trader"] for x in t], n=len(t))
        x = look(coin, best)
        if not x:
            print(c["symbol"], "no trades by the check"); continue
        buyers, px, mult, peak, mins = x
        ok = buyers >= best["buyers"] and px <= best["max_px"]
        now = coin["px"][-1] / (coin["px"][0] * px)
        print(f"{c['symbol']:8} buyers {buyers:3}  price at the check {px:5.2f}x  {'PASSED ' if ok else 'refused'}  "
              f"exit rule from the check: {mult:.2f}x  peak after the buy {peak:.2f}x at {mins:.0f} min  last price vs the check {now:.2f}x  trades {len(t)}")
        out.append(dict(symbol=c["symbol"], token=a, buyers=buyers, px=round(px, 3), passed=ok, mult=round(mult, 3),
                        peak=round(peak, 3), peak_min=round(mins, 1), now=round(now, 3), trades=len(t)))
    json.dump(out, open(os.path.join(tune.HERE, "live-checks-log.json"), "w"), indent=1)


if __name__ == "__main__":
    live() if "--live" in sys.argv else bands()
