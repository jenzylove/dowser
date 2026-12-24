# Rotation between Montra's four deep composites. Plan: docs/replay/PREREG-rotation.md
# Usage: python3 replay/rotation/rotate.py DIR_WITH_CANDLE_JSONS
import json, sys, os
from datetime import datetime, timezone

NAMES = {
    "0x78688be7f30a2c57614ea3ac62ad48bcc8c69806": "Bedrock",
    "0x6b248cc3b33f9ca98bfe64fa2f46e18379c0caa4": "Elon",
    "0xc76051ec06d24f434d8cca2929c90af32fee3a66": "Megacap",
    "0x78dcc3cd151357faf207bdc126bef46ef5d01df1": "Compute",
}
H = 3600_000
START = int(datetime(2026, 12, 7, tzinfo=timezone.utc).timestamp() * 1000)
COST = 0.008

def load(d):
    out = {}
    for a, n in NAMES.items():
        c = json.load(open(os.path.join(d, a + ".json")))["candles"]
        out[n] = {x["t"]: float(x["close"]) for x in c}
    return out

def grid(px):
    end = min(max(s) for s in px.values())
    t0 = min(min(s) for s in px.values())
    hours = list(range(t0, end + 1, H))
    ser = {}
    for n, s in px.items():
        last, row = None, []
        for t in hours:
            last = s.get(t, last)
            row.append(last)
        ser[n] = row
    return hours, ser

def run(hours, ser, look=24, band=0.02, every=6, start=START, stop=None):
    idx = [i for i, t in enumerate(hours) if t >= start and (stop is None or t <= stop)]
    i0, i1 = idx[0], idx[-1]
    held, value, moves = "Bedrock", 1.0, 0
    for i in range(i0, i1):
        if (i - i0) % every == 0 and i - look >= 0:
            ch = {n: s[i] / s[i - look] - 1 for n, s in ser.items() if s[i] and s[i - look]}
            best = max(ch, key=ch.get)
            if best != held and ch[best] - ch.get(held, -9) >= band:
                held, value, moves = best, value * (1 - COST), moves + 1
        value *= ser[held][i + 1] / ser[held][i]
    return value, moves

def hold(hours, ser, n, start=START, stop=None):
    idx = [i for i, t in enumerate(hours) if t >= start and (stop is None or t <= stop)]
    return ser[n][idx[-1]] / ser[n][idx[0]]

if __name__ == "__main__":
    hours, ser = grid(load(sys.argv[1]))
    end = hours[-1]
    mid = START + (end - START) // 2
    mid -= mid % H
    fmt = lambda t: datetime.fromtimestamp(t / 1000, timezone.utc).strftime("%d %b %H:00")
    res = {"window": [fmt(START), fmt(end)], "half": fmt(mid)}
    for label, a, b in (("whole", START, None), ("first half", START, mid), ("second half", mid, None)):
        v, m = run(hours, ser, start=a, stop=b)
        row = {"rule": round(v, 4), "moves": m}
        for n in NAMES.values():
            row[n] = round(hold(hours, ser, n, a, b), 4)
        row["equal"] = round(sum(row[n] for n in NAMES.values()) / 4, 4)
        res[label] = row
    sens = {}
    for look in (12, 24, 48):
        for band in (0.01, 0.02, 0.04):
            v, m = run(hours, ser, look=look, band=band)
            sens[f"look {look}h, margin {int(band*100)} pt"] = [round(v, 4), m]
    res["sensitivity (not used to pick)"] = sens
    w = res["whole"]; s2 = res["second half"]
    res["verdict"] = "pass" if w["rule"] > w["Bedrock"] and s2["rule"] > s2["Bedrock"] else "fail"
    print(json.dumps(res, indent=1))
