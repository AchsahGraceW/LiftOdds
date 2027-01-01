"""Each station's own record: where it is, and how its lifts did in each of the last 24 months.

    python scripts/build_places.py

Reads NY Open Data rc78-7x78 (monthly figures per lift) and 5f5g-n3cz (locations and ADA status),
for the lifts in app/public/data/stations.json. Writes app/public/data/places.json.

Lifts not run by NYC Transit report no breakdowns. That means missing, not perfect, so they are
left out and a station with only such lifts has no record.
"""
import json
import pathlib
import urllib.parse
import urllib.request
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

ROOT = pathlib.Path(__file__).resolve().parents[1]
DATA = ROOT / "app" / "public" / "data"
MONTHS = 24


def ask(dataset, **params):
    url = f"https://data.ny.gov/resource/{dataset}.json?" + urllib.parse.urlencode({f"${k}": v for k, v in params.items()})
    req = urllib.request.Request(url, headers={"User-Agent": "lift-odds-data"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read())


def months_back(last, n):
    """The n months ending with `last` ("YYYY-MM"), oldest first."""
    y, m = map(int, last.split("-"))
    k = y * 12 + m - 1
    return [f"{i // 12}-{i % 12 + 1:02d}" for i in range(k - n + 1, k + 1)]


def build(lifts, rows, complexes, months):
    station_of = {x["id"]: x["c"] for x in lifts if not x.get("x")}
    blank = lambda: [0] * len(months)
    rec = defaultdict(lambda: {"b": blank(), "o": [0.0] * len(months), "t": 0, "lifts": set()})
    for r in rows:
        c, m = station_of.get(r["equipment_code"]), r["month"][:7]
        if c is None or m not in months or not r.get("_24_hour_total_hours"):
            continue
        i, s = months.index(m), rec[c]
        s["b"][i] += int(float(r.get("unscheduled_outages") or 0))
        s["o"][i] += float(r["_24_hour_total_hours"]) - float(r["_24_hour_hours_available"])
        if i >= len(months) - 12:
            s["t"] += int(float(r.get("entrapments") or 0))
            s["lifts"].add(r["equipment_code"])
    where = {x["complex_id"]: x for x in complexes}
    out = {}
    for c in sorted({x["c"] for x in lifts}, key=int):
        w = where.get(c)
        if not w:
            continue
        p = {"ll": [round(float(w["latitude"]), 5), round(float(w["longitude"]), 5)], "ada": int(w["ada"])}
        if c in rec and rec[c]["lifts"]:
            s = rec[c]
            p.update(n=len(s["lifts"]), b=s["b"], o=[round(h) for h in s["o"]], t=s["t"])
        out[c] = p
    return out


def main():
    lifts = json.loads((DATA / "stations.json").read_text(encoding="utf-8"))["lifts"]
    last = ask("rc78-7x78", select="max(month) as m")[0]["m"][:7]
    months = months_back(last, MONTHS)
    with ThreadPoolExecutor(2) as pool:
        rows = pool.submit(ask, "rc78-7x78", limit=50000, where=f"equipment_type='Elevator' AND month>='{months[0]}-01'",
                           select="month,equipment_code,unscheduled_outages,entrapments,_24_hour_total_hours,_24_hour_hours_available")
        complexes = pool.submit(ask, "5f5g-n3cz", limit=2000)
        rows, complexes = rows.result(), complexes.result()
    stations = build(lifts, rows, complexes, months)
    doc = {"meta": {"source": "https://data.ny.gov/d/rc78-7x78", "fetched_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
                    "months": [months[0], months[-1]],
                    "fields": {"ll": "latitude, longitude", "ada": "1 accessible, 2 partly, 0 not", "n": "lifts with a record in the last 12 months",
                               "b": "breakdowns per month", "o": "lift hours out per month, planned work included", "t": "times people were trapped, last 12 months"}},
           "stations": stations}
    out = DATA / "places.json"
    out.write_text(json.dumps(doc, separators=(",", ":")), encoding="utf-8", newline="\n")
    got = [s for s in stations.values() if "b" in s]
    print(out.stat().st_size, "bytes |", len(stations), "stations,", len(got), "with a record | lifts", sum(s["n"] for s in got),
          "| breakdowns 12m", sum(sum(s["b"][-12:]) for s in got), "| trapped", sum(s["t"] for s in got), "| ada", {a: sum(s["ada"] == a for s in stations.values()) for a in (0, 1, 2)})
    missing = {x["c"] for x in lifts} - set(stations)
    print("no location:", missing)
    for c, s in sorted(stations.items(), key=lambda kv: -sum(kv[1].get("b", [0])[-12:]) / kv[1].get("n", 1))[:5]:
        print(c, next(x["s"] for x in lifts if x["c"] == c), s)


if __name__ == "__main__":
    main()
