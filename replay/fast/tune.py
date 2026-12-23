"""Staged tuning of the fast entry rule, as preregistered in docs/replay/PREREG-fast-tune.md.

python -I replay/fast/tune.py            tune on weeks one and two, write tune-log.txt and best.json
python -I replay/fast/tune.py --test     run the best setting and the frozen rule once on week three
"""
import gzip, itertools, json, os, statistics as st, sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
MIN, H = 60_000, 3600_000
LAG_MS, FEE = 30_000, 0.01
BUY_LAG, EXIT_LAG, GUARD_WIN = LAG_MS, LAG_MS, LAG_MS
EXEC = False
FROZEN = dict(check=2, buyers=50, max_px=2, tp=3, sl=0.7, trail=None, hold=24, top5=None)


def load(folder):
    coins = []
    for e in os.scandir(os.path.join(ROOT, folder)):
        if not e.name.endswith(".json.gz"):
            continue
        r = json.load(gzip.open(e.path, "rt", encoding="utf-8"))
        t = r["trades"]
        if len(t) < 50:
            continue
        coins.append(dict(
            L=r["meta"]["launchedAt"],
            ts=[x["t"] for x in t],
            px=[float(x["price"]) for x in t],
            q=[float(x["quoteAmount"]) for x in t],
            buy=[x["isBuy"] for x in t],
            who=[x["trader"] for x in t],
        ))
    return coins


def exit_mult(c, j, p0, cfg):
    ts, px = c["ts"], c["px"]
    t0 = ts[j]
    end = t0 + cfg["hold"] * H
    peak = p0
    last = p0
    for k in range(j + 1, len(ts)):
        if ts[k] > end:
            break
        p = px[k]
        last = p
        g = p / p0
        if cfg["tp"] and g >= cfg["tp"]:
            return cfg["tp"]
        if g <= cfg["sl"]:
            return g
        peak = max(peak, p)
        if cfg["trail"] and p <= peak * (1 - cfg["trail"]):
            return g
    return last / p0


def trigger_index(c, j, p0, cfg):
    """Index of the trade where the exit rule fires, or the last trade inside the hold."""
    ts, px = c["ts"], c["px"]
    end = ts[j] + cfg["hold"] * H
    peak, last = p0, j
    for k in range(j + 1, len(ts)):
        if ts[k] > end:
            break
        last = k
        g = px[k] / p0
        if (cfg["tp"] and g >= cfg["tp"]) or g <= cfg["sl"]:
            return k
        peak = max(peak, px[k])
        if cfg["trail"] and px[k] <= peak * (1 - cfg["trail"]):
            return k
    return last


def exit_exec(c, j, p0, cfg):
    """Keeper execution: fill at the first trade 30 s after the trigger whose price is at least
    80% of the average of the trades in the 30 s before it."""
    ts, px = c["ts"], c["px"]
    k = trigger_index(c, j, p0, cfg)
    for m in range(k + 1, len(ts)):
        if ts[m] < ts[k] + EXIT_LAG:
            continue
        lo = m
        while lo > 0 and ts[lo - 1] >= ts[m] - GUARD_WIN:
            lo -= 1
        window = px[lo:m] or [px[m]]
        if px[m] >= 0.8 * (sum(window) / len(window)):
            return px[m] / p0
    return px[-1] / p0


def trade(c, cfg):
    ts, px = c["ts"], c["px"]
    T = c["L"] + cfg["check"] * MIN
    i = 0
    while i < len(ts) and ts[i] <= T:
        i += 1
    if i == 0 or px[0] <= 0 or px[i - 1] <= 0:
        return None
    buyers = {}
    for k in range(i):
        if c["buy"][k]:
            buyers[c["who"][k]] = buyers.get(c["who"][k], 0) + c["q"][k]
    if len(buyers) < cfg["buyers"] or px[i - 1] / px[0] > cfg["max_px"]:
        return None
    if cfg["top5"] is not None:
        v = sorted(buyers.values(), reverse=True)
        if sum(v[:5]) / sum(v) > cfg["top5"]:
            return None
    j = i
    while j < len(ts) and ts[j] < T + BUY_LAG:
        j += 1
    if j >= len(ts) or px[j] <= 0:
        return None
    f = exit_exec if EXEC else exit_mult
    return f(c, j, px[j], cfg) * (1 - FEE) ** 2


def week(coins, cfg):
    v = [x for x in (trade(c, cfg) for c in coins) if x is not None]
    return v


def score(weeks, cfg):
    res = [week(w, cfg) for w in weeks]
    means = [st.mean(v) if v else 0 for v in res]
    n = sum(len(v) for v in res)
    return (min(means) if n >= 100 else -1), means, [len(v) for v in res]


def show(cfg):
    return " ".join(f"{k}={v}" for k, v in cfg.items())


def tune():
    weeks = [load("cache-all"), load("cache-wk2")]
    log = open(os.path.join(HERE, "tune-log.txt"), "w", encoding="utf-8")
    def out(s):
        print(s); log.write(s + "\n"); log.flush()
    best = dict(FROZEN)
    bs, bm, bn = score(weeks, best)
    out(f"start  score {bs:.3f}  weeks {bm[0]:.3f} {bm[1]:.3f}  trades {bn}  {show(best)}")
    stages = [
        ("exit", [dict(tp=a, sl=b, trail=c, hold=d) for a, b, c, d in
                  itertools.product([2, 3, 5, None], [0.5, 0.7, 0.8], [None, 0.3, 0.5], [1, 6, 24])]),
        ("check", [dict(check=x) for x in (1, 1.5, 2)]),
        ("crowd", [dict(buyers=a, max_px=b) for a, b in itertools.product([50, 80, 120], [1.5, 2, 3])]),
        ("who", [dict(top5=x) for x in (None, 0.5, 0.35)]),
    ]
    for name, options in stages:
        out(f"\n== stage {name}")
        rows = []
        for o in options:
            cfg = {**best, **o}
            s, m, n = score(weeks, cfg)
            rows.append((s, m, n, cfg))
            out(f"  score {s:7.3f}  weeks {m[0]:.3f} {m[1]:.3f}  trades {n}  {show(o)}")
        s, m, n, cfg = max(rows, key=lambda r: r[0])
        if s >= bs + 0.01:
            best, bs = cfg, s
            out(f"  KEPT  score {s:.3f}  {show(cfg)}")
        else:
            out(f"  no change (best option {s:.3f} vs {bs:.3f})")
    out(f"\nFINAL score {bs:.3f}  {show(best)}")
    json.dump(best, open(os.path.join(HERE, "best.json"), "w"))


def test(folders=("cache-wk3",)):
    global EXEC, BUY_LAG, EXIT_LAG, GUARD_WIN
    import random
    best = json.load(open(os.path.join(HERE, "best.json")))
    for folder in folders:
      w = load(folder)
      print(f"--- {folder}")
      for name, cfg, ex in (("tuned", best, False), ("tuned executed", best, True), ("frozen", FROZEN, False), ("frozen executed", FROZEN, True), ("fast keeper", best, "fast")):
        EXEC = bool(ex)
        BUY_LAG, EXIT_LAG, GUARD_WIN = (10_000, 3_000, GW) if ex == "fast" else (LAG_MS, LAG_MS, LAG_MS)
        random.seed(1)
        v = week(w, cfg)
        bs = sorted(st.mean(random.choices(v, k=len(v))) for _ in range(5000))
        print(f"{name:16} trades {len(v)}  mean {st.mean(v):.3f}x  median {st.median(v):.3f}x  "
              f"wins {sum(x > 1 for x in v) / len(v):.0%}  90% range {bs[250]:.3f} to {bs[4750]:.3f}  "
              f"chance under 1.0: {sum(b < 1 for b in bs) / len(bs):.0%}  {show(cfg)}")


GW = int(os.environ.get("GUARD_WIN_MS", LAG_MS))

if __name__ == "__main__":
    if "--week" in sys.argv:
        test((sys.argv[sys.argv.index("--week") + 1],))
    elif "--test" in sys.argv:
        test()
    elif "--seen" in sys.argv:
        test(("cache-all", "cache-wk2"))
    else:
        tune()
