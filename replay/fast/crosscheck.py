"""Second source check of the replay prices, as preregistered in docs/replay/PREREG-fast-tune.md, addendum five.

python -I replay/fast/crosscheck.py --env <file holding COINGECKO_API_KEY> [folder ...]

For every trade the tuned rule makes on the fast keeper fill: is the replay's entry price inside
CoinGecko's one minute candle for that minute? For every launch that passes the bar and never trades
again in Montra's data: does CoinGecko show a trade in the six hours after? The key is read from the
file or the environment and is never printed or stored.
"""
import gzip, json, os, sys, time, urllib.request, urllib.error

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import tune

BASE = "https://pro-api.coingecko.com/api/v3/onchain/networks/elysium"
SLACK = 0.01
KEY = os.environ.get("COINGECKO_API_KEY", "")


def read_key(path):
    for line in open(path, encoding="utf-8"):
        if line.startswith("COINGECKO_API_KEY="):
            return line.split("=", 1)[1].strip().strip('"').strip("'")
    return ""


def candles(pool, before, limit):
    req = urllib.request.Request(
        f"{BASE}/pools/{pool}/ohlcv/minute?aggregate=1&limit={limit}&currency=token&before_timestamp={before}",
        headers={"x-cg-pro-api-key": KEY, "accept": "application/json", "user-agent": "dowser-replay/1"})
    for _ in range(5):
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                return json.loads(r.read())["data"]["attributes"]["ohlcv_list"]
        except urllib.error.HTTPError as e:
            if e.code == 429:
                time.sleep(10)
                continue
            if e.code == 404:
                return None
            time.sleep(2)
        except Exception:
            time.sleep(2)
    return None


def load(folder):
    coins = []
    for e in os.scandir(os.path.join(tune.ROOT, folder)):
        if not e.name.endswith(".json.gz"):
            continue
        r = json.load(gzip.open(e.path, "rt", encoding="utf-8"))
        t = r["trades"]
        if len(t) < 50:
            continue
        coins.append(dict(
            addr=r["meta"]["address"], pool=r["meta"].get("poolId"), L=r["meta"]["launchedAt"],
            ts=[x["t"] for x in t], px=[float(x["price"]) for x in t], q=[float(x["quoteAmount"]) for x in t],
            buy=[x["isBuy"] for x in t], who=[x["trader"] for x in t],
        ))
    return coins


def entry(c, cfg):
    """(passes, entry index or None) under the fast keeper fill."""
    ts, px = c["ts"], c["px"]
    T = c["L"] + cfg["check"] * tune.MIN
    i = 0
    while i < len(ts) and ts[i] <= T:
        i += 1
    if i == 0 or px[0] <= 0 or px[i - 1] <= 0:
        return False, None
    buyers = {c["who"][k] for k in range(i) if c["buy"][k]}
    if len(buyers) < cfg["buyers"] or px[i - 1] / px[0] > cfg["max_px"]:
        return False, None
    j = i
    while j < len(ts) and ts[j] < T + 10_000:
        j += 1
    return True, (j if j < len(ts) and px[j] > 0 else None)


def main(folders):
    cfg = json.load(open(os.path.join(tune.HERE, "best.json")))
    out = {}
    for folder in folders:
        res = dict(trades=0, matched=0, flipped=[], outside=[], no_candle=[], dead=0, dead_confirmed=0, dead_traded=[], dead_no_data=[])
        for c in load(folder):
            ok, j = entry(c, cfg)
            if not ok or not c["pool"]:
                continue
            T = (c["L"] + cfg["check"] * tune.MIN) // 1000
            if j is None:
                res["dead"] += 1
                rows = candles(c["pool"], T + 6 * 3600, 400)
                time.sleep(0.25)
                if rows is None:
                    res["dead_no_data"].append(c["addr"])
                elif any(r[0] >= T + 10 and r[5] > 0 for r in rows):
                    res["dead_traded"].append(c["addr"])
                else:
                    res["dead_confirmed"] += 1
                continue
            res["trades"] += 1
            t = c["ts"][j] // 1000
            rows = candles(c["pool"], t + 120, 6)
            time.sleep(0.25)
            row = next((r for r in rows or [] if r[0] <= t < r[0] + 60), None)
            if row is None:
                res["no_candle"].append(c["addr"])
            elif row[3] * (1 - SLACK) <= c["px"][j] <= row[2] * (1 + SLACK):
                res["matched"] += 1
            elif row[3] > 0 and (1 - SLACK) / row[2] <= c["px"][j] <= (1 + SLACK) / row[3]:
                res["matched"] += 1  # CoinGecko quotes this pool the other way round
                res["flipped"].append(c["addr"])
            else:
                res["outside"].append(dict(addr=c["addr"], replay=c["px"][j], low=row[3], high=row[2]))
        out[folder] = res
        print(f"--- {folder}")
        print(f"entry price: {res['trades']} trades, {res['matched']} inside the CoinGecko candle, "
              f"{len(res['outside'])} outside, {len(res['no_candle'])} with no candle")
        for o in res["outside"]:
            off = o["replay"] / o["high"] - 1 if o["replay"] > o["high"] else o["replay"] / o["low"] - 1
            print(f"   outside {o['addr']} by {off:+.1%}")
        print(f"dead launches: {res['dead']} passed and never traded again, {res['dead_confirmed']} confirmed dead, "
              f"{len(res['dead_traded'])} traded on CoinGecko, {len(res['dead_no_data'])} with no data")
        for a in res["dead_traded"]:
            print(f"   traded {a}")
    json.dump(out, open(os.path.join(tune.HERE, "crosscheck-log.json"), "w"), indent=1)


if __name__ == "__main__":
    args = sys.argv[1:]
    if "--env" in args:
        k = args.index("--env")
        KEY = read_key(args[k + 1])
        del args[k:k + 2]
    if not KEY:
        sys.exit("set COINGECKO_API_KEY or pass --env <file>")
    main(args or ["cache-all", "cache-wk2", "cache-wk3", "cache-wk4"])
