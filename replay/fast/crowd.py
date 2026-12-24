"""A lower crowd bar, as preregistered in docs/replay/PREREG-fast-tune.md, addendum four.

python -I replay/fast/crowd.py [folder ...]          the grid
python -I replay/fast/crowd.py --live [folder ...]   the live rule alone, dead launches booked

The tuned rule with only the crowd bar changed (buyers 30, 40, 50 by price cap 1.5, 2, 3), exits
untouched, fast keeper fill. Coins with 30 or more trades are kept. A launch that passes a bar and
never trades again cannot be filled by the model; it is counted, and a second mean books it at 0.98x.
"""
import gzip, itertools, json, os, statistics as st, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import tune

FLOOR = 30
DEAD = 0.98


def load(folder):
    coins = []
    for e in os.scandir(os.path.join(tune.ROOT, folder)):
        if not e.name.endswith(".json.gz"):
            continue
        r = json.load(gzip.open(e.path, "rt", encoding="utf-8"))
        t = r["trades"]
        if len(t) < FLOOR:
            continue
        coins.append(dict(
            L=r["meta"]["launchedAt"],
            ts=[x["t"] for x in t],
            px=[float(x["price"]) for x in t],
            q=[float(x["quoteAmount"]) for x in t],
            buy=[x["isBuy"] for x in t],
            who=[x["trader"] for x in t],
            n=len(t),
        ))
    return coins


def passes(c, cfg):
    """True when the launch passes the bar at the check, whether or not a later trade exists."""
    ts, px = c["ts"], c["px"]
    T = c["L"] + cfg["check"] * tune.MIN
    i = 0
    while i < len(ts) and ts[i] <= T:
        i += 1
    if i == 0 or px[0] <= 0 or px[i - 1] <= 0:
        return False
    buyers = {c["who"][k] for k in range(i) if c["buy"][k]}
    return len(buyers) >= cfg["buyers"] and px[i - 1] / px[0] <= cfg["max_px"]


def main(folders):
    best = json.load(open(os.path.join(tune.HERE, "best.json")))
    tune.EXEC = True
    tune.BUY_LAG, tune.EXIT_LAG, tune.GUARD_WIN = 10_000, 3_000, tune.GW
    out = {}
    for folder in folders:
        w = load(folder)
        thin = sum(1 for c in w if c["n"] < 50)
        print(f"--- {folder}: {len(w)} coins with {FLOOR}+ trades, {thin} of them under 50")
        rows = []
        for b, p in itertools.product([30, 40, 50], [1.5, 2, 3]):
            cfg = {**best, "buyers": b, "max_px": p}
            v, dead, thin_pass = [], 0, 0
            for c in w:
                if not passes(c, cfg):
                    continue
                if c["n"] < 50:
                    thin_pass += 1
                x = tune.trade(c, cfg)
                if x is None:
                    dead += 1
                else:
                    v.append(x)
            mean = st.mean(v) if v else 0
            allv = v + [DEAD] * dead
            mean2 = st.mean(allv) if allv else 0
            wins = sum(x > 1 for x in v) / len(v) if v else 0
            big = sum(x >= 2 for x in v)
            print(f"buyers {b:3} cap {p:<3}  trades {len(v):4}  mean {mean:.3f}x  median {(st.median(v) if v else 0):.3f}x  "
                  f"wins {wins:.0%}  2x or more {big:3}  never traded again {dead:3}  mean with those {mean2:.3f}x  "
                  f"passers under 50 trades {thin_pass}")
            rows.append(dict(buyers=b, max_px=p, trades=len(v), mean=round(mean, 4), median=round(st.median(v), 4) if v else 0,
                             wins=round(wins, 3), big=big, dead=dead, mean_with_dead=round(mean2, 4), thin_pass=thin_pass))
        out[folder] = dict(coins=len(w), under50=thin, rows=rows)
    json.dump(out, open(os.path.join(tune.HERE, "crowd-log.json"), "w"), indent=1)


def live(folders):
    """The live rule with dead launches booked at 0.98x: the row the site and the README show."""
    import random
    best = json.load(open(os.path.join(tune.HERE, "best.json")))
    tune.EXEC = True
    tune.BUY_LAG, tune.EXIT_LAG, tune.GUARD_WIN = 10_000, 3_000, tune.GW
    out = {}
    for folder in folders:
        v = []
        for c in load(folder):
            if passes(c, best):
                x = tune.trade(c, best)
                v.append(DEAD if x is None else x)
        random.seed(1)
        bs = sorted(st.mean(random.choices(v, k=len(v))) for _ in range(5000))
        out[folder] = dict(trades=len(v), mean=round(st.mean(v), 3), median=round(st.median(v), 3),
                           wins=round(sum(x > 1 for x in v) / len(v), 2), lo=round(bs[250], 3), hi=round(bs[4750], 3),
                           under1=round(sum(b < 1 for b in bs) / len(bs), 2))
        print(folder, out[folder])
    json.dump(out, open(os.path.join(tune.HERE, "live-row.json"), "w"), indent=1)


if __name__ == "__main__":
    args = sys.argv[1:]
    if "--live" in args:
        args.remove("--live")
        live(args or ["cache-all", "cache-wk2", "cache-wk3", "cache-wk4"])
    else:
        main(args or ["cache-all", "cache-wk2", "cache-wk3", "cache-wk4"])
