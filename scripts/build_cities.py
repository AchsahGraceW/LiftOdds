"""Build and test what the cities page knows: Boston's year of lift outages, and French station names.

Boston's operator publishes every service alert since 2019 (MBTA LAMP, "publicly available for any
and all to use", under the MassDOT developers licence). We keep lift closures, turn them into
outages, and test our odds on all of 2026.

    uv run --with pyarrow --with tzdata python scripts/build_cities.py --download
    uv run --with pyarrow --with tzdata python scripts/build_cities.py --tune    # choose settings on 2024 and 2025
    uv run --with pyarrow --with tzdata python scripts/build_cities.py           # test on 2026 and write the files
    uv run --with tzdata python scripts/build_cities.py --snapshot               # the app's spare copy of every city's list

The test is like real life: for each outage, the odds know only the 365 days before it began, with
lifts that were still out counted as still out. Riders turn up every 30 minutes, first 12 hours.
A second test asks about lifts out for longer, every 12 hours up to 14 days.

It also counts two things nobody publishes: which lifts break most, and how often the way round that
riders were given needed a lift that was itself out (ways_round()).

Writes jobs/boston_year.json and jobs/french_stations.json (packaged with the cities job) and
app/public/data/boston.json (the results, for the app). --snapshot runs the cities job once, without
AWS, and writes app/public/data/cities.json: shown, with its age, when the live file cannot be reached.
"""
import argparse
import bisect
import collections
import json
import pathlib
import re
import statistics
import sys
import urllib.request
from datetime import datetime, timezone
from multiprocessing import Pool
from zoneinfo import ZoneInfo

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "jobs"))
import cities  # noqa: E402
import world  # noqa: E402

LAMP = "https://performancedata.mbta.com/lamp/tableau/alerts/LAMP_RT_ALERTS.parquet"
STATIONS = ("https://ressources.data.sncf.com/api/explore/v2.1/catalog/datasets/gares-de-voyageurs/exports/json"
            "?select=id%2Cnom")
FACILITIES = "https://api-v3.mbta.com/facilities?filter%5Btype%5D=ELEVATOR&fields%5Bfacility%5D=long_name"
RAW = ROOT / "data" / "raw" / "boston" / "lift_closures.parquet"
TZ = "America/New_York"
NY = ZoneInfo(TZ)
YEAR = 365 * 86400
WORKERS = 6
COLUMNS = ["id", "effect_detail", "created_timestamp", "last_modified_timestamp", "closed_timestamp",
           "active_period.start_timestamp", "active_period.end_timestamp", "informed_entity.facility_id",
           "description_text.translation.text"]


def download():
    """Only the columns and rows we need, from a 137 MB file."""
    import fsspec
    import pyarrow as pa
    import pyarrow.compute as pc
    import pyarrow.parquet as pq
    from concurrent.futures import ThreadPoolExecutor

    groups = pq.ParquetFile(fsspec.filesystem("http").open(LAMP)).metadata.num_row_groups

    def part(k):
        f = pq.ParquetFile(fsspec.filesystem("http", skip_instance_cache=True).open(LAMP, block_size=2**19))
        tables = [f.read_row_group(g, columns=COLUMNS) for g in range(k, groups, 12)]
        return [t.filter(pc.equal(t["effect_detail"], "ELEVATOR_CLOSURE")) for t in tables]

    with ThreadPoolExecutor(12) as ex:
        t = pa.concat_tables([x for p in ex.map(part, range(12)) for x in p])
    RAW.parent.mkdir(parents=True, exist_ok=True)
    pq.write_table(t, RAW)
    print(t.num_rows, "rows saved")


def clean(alerts, now):
    """alerts: {id: [row, ...]}, one row per version, stop and period. Returns (outages, report).
    An outage is [start, end, ended 1/0, was given an end time at first 1/0], in Unix seconds."""
    dropped, by_lift, planned_told = collections.Counter(), collections.defaultdict(list), [0, 0]
    for rows in alerts.values():
        rows.sort(key=lambda r: r["last"])
        first = [r for r in rows if r["last"] == rows[0]["last"]]
        start = min((r["start"] for r in first if r["start"]), default=None)
        told = any(r["end"] for r in first)
        closed = max((r["closed"] for r in rows if r["closed"]), default=None)
        lifts = {r["lift"] for r in rows if r["lift"]}
        if start is None:
            dropped["no start time"] += 1
        elif start - rows[0]["created"] > 1800:
            dropped["planned ahead"] += 1
            planned_told[0] += told
            planned_told[1] += 1
        elif len(lifts) != 1:
            dropped["names no lift, or several"] += 1
        elif closed is None and rows[-1]["last"] < now - 7 * 86400:
            dropped["never closed and not touched for a week"] += 1
        elif (closed or now) <= start:
            dropped["ends before it starts"] += 1
        else:
            by_lift[lifts.pop()].append([start, closed or now, int(closed is not None), int(told)])
    outages = []
    for rows in by_lift.values():
        rows.sort()
        joined = []
        for r in rows:
            # A new alert for the same lift within 30 minutes is the same outage.
            if joined and r[0] <= joined[-1][1] + 1800:
                joined[-1][1] = max(joined[-1][1], r[1])
                joined[-1][2] = min(joined[-1][2], r[2])
            else:
                joined.append(r)
        outages += joined
    outages.sort()
    return outages, {"alerts": len(alerts), "dropped": dict(dropped.most_common()), "outages": len(outages),
                     "lifts": len(by_lift), "planned_ahead_told": planned_told}


def load():
    import pyarrow.parquet as pq

    alerts = collections.defaultdict(list)
    t = pq.read_table(RAW)
    names = [c for c in COLUMNS if c != "effect_detail"]
    for i, created, last, closed, start, end, lift, text in zip(*(t[c].to_pylist() for c in names)):
        alerts[i].append({"created": created, "last": last, "closed": closed, "start": start, "end": end, "lift": lift, "text": text})
    now = max(x for rows in alerts.values() for r in rows for x in (r["last"], r["closed"]) if x)
    return alerts, now


def one_lift(alerts):
    """Alerts about exactly one lift, by lift."""
    by = collections.defaultdict(dict)
    for i, rows in alerts.items():
        lifts = {r["lift"] for r in rows if r["lift"]}
        if len(lifts) == 1:
            by[lifts.pop()][i] = rows
    return by


def join(spans):
    """Overlapping [start, end] spans as one list without overlaps."""
    out = []
    for a, z in sorted(spans):
        if out and a <= out[-1][1]:
            out[-1][1] = max(out[-1][1], z)
        else:
            out.append([a, z])
    return out


def both(a, b):
    """The time two lists of spans share."""
    return [[max(p[0], q[0]), min(p[1], q[1])] for p in a for q in b if min(p[1], q[1]) > max(p[0], q[0])]


def ways_round(alerts, now, lo, hi, at_least=900):
    """How often the way round in an alert needed a lift that was listed as out at that same moment.
    Each version of the message counts only while it was the one riders saw. "Take 702 or 703" fails
    only while both are out. Overlaps under 15 minutes are left out: an alert can be closed late."""
    shown, out = [], collections.defaultdict(list)
    for lift, group in one_lift(alerts).items():
        for rows in group.values():
            rows = sorted(rows, key=lambda r: r["last"])
            closed = max((r["closed"] for r in rows if r["closed"]), default=None)
            if closed is None and rows[-1]["last"] < now - 7 * 86400:
                continue
            times = sorted({r["last"] for r in rows})
            spans = []
            for k, t in enumerate(times):
                version = [r for r in rows if r["last"] == t]
                begin, until = rows[0]["created"] if k == 0 else t, times[k + 1] if k + 1 < len(times) else closed or now
                live = [[max(r["start"], begin), min(r["end"] or until, until)] for r in version if r["start"]]
                live = join(x for x in live if x[1] > x[0])
                out[lift] += live
                text = cities.boston_way(next((r["text"] for r in version if r["text"]), None))
                spans += [(both(live, [[lo, hi]]), need) for need in cities.lifts_named(text, lift) or [None]]
            shown.append(spans)
    out = {k: join(v) for k, v in out.items()}
    named, failed, hours = 0, 0, 0
    for spans in shown:
        named += any(live and need for live, need in spans)
        lost = []
        for live, need in spans:
            for lift in need or []:
                live = both(live, out.get(lift, []))
            lost += live if need else []
        lost = [x for x in join(lost) if x[1] - x[0] >= at_least]
        failed += bool(lost)
        hours += sum(z - a for a, z in lost) / 3600
    return {"closures": sum(any(live for live, _ in spans) for spans in shown), "needed_another_lift": named, "that_lift_was_out": failed,
            "hours": round(hours)}


def records(alerts, now, lo, hi):
    """Each lift's sudden outages between two moments: [how many, minutes until half were back]."""
    got = {}
    for lift, group in one_lift(alerts).items():
        mine = [o for o in clean(group, now)[0] if lo <= o[0] < hi]
        if mine:
            got[lift] = [len(mine), round(statistics.median((e - s) / 60 for s, e, _, _ in mine))]
    return dict(sorted(got.items(), key=lambda kv: -kv[1][0]))


def lift_names():
    with urllib.request.urlopen(FACILITIES, timeout=60) as r:
        found = {f["id"]: re.match(r"(.+?) Elevator \d+ \((.+)\)$", f["attributes"]["long_name"]) for f in json.load(r)["data"]}
    return {k: (m[1], m[2]) for k, m in found.items() if m}


def hour(t):
    return world.local_hour(datetime.fromtimestamp(t, timezone.utc), TZ)


def jan1(year):
    return datetime(year, 1, 1, tzinfo=NY).timestamp()


_all = _starts = None


def _init(outages, settings):
    global _all, _starts
    _all, _starts = outages, [o[0] for o in outages]
    for k, v in settings.items():
        setattr(world, k, v)


def replay(i):
    """Everyone who turns up during one outage: what we would have said, and whether it came true."""
    start, end, ended, _ = _all[i]
    before = _all[bisect.bisect_left(_starts, start - YEAR):i]
    rows = [[hour(s), (min(e, start) - s) / 60, int(done and e <= start)] for s, e, done, _ in before]
    lasted, h, checks, answered, asked = (end - start) / 60, hour(start), [], 0, 0
    for elapsed in range(5, int(min(lasted, 720)), 30):
        asked += 1
        said = world.odds(rows, h, elapsed)
        if said:
            answered += 1
            checks += [(j, p, int(lasted - elapsed <= m)) for j, (p, m) in enumerate(zip(said["back"], world.HORIZONS))]
    first = world.odds(rows, h, 5)
    miss = abs(first["half"] - (lasted - 5)) if first and first["half"] is not None and lasted > 5 else None
    late = []
    for elapsed in range(720, int(min(lasted, world.TESTED_UP_TO)), 720):
        said = world.odds(rows, h, elapsed)
        late += [(m, p, int(lasted - elapsed <= m)) for p, m in zip(said["back"], world.HORIZONS)] if said else []
    return checks, asked, answered, miss, late


def test(outages, year, settings=None):
    index = [i for i, o in enumerate(outages) if jan1(year) <= o[0] < jan1(year + 1) and o[2]]
    with Pool(WORKERS, initializer=_init, initargs=(outages, settings or {})) as p:
        got = p.map(replay, index, chunksize=16)
    checks = [c for g in got for c in g[0]]
    base = [statistics.mean(y for j, _, y in checks if j == k) for k in range(len(world.HORIZONS))]
    bins = collections.defaultdict(list)
    for _, p, y in checks:
        bins[min(9, int(p * 10))].append((p, y))
    late = [[(p, y) for g in got for m, p, y in g[4] if m == h] for h in world.HORIZONS]
    sure = [y for _, p, y in checks if p >= 0.9]
    return {
        "outages": len(index), "riders": sum(g[1] for g in got), "answered": sum(g[2] for g in got), "checks": len(checks),
        "brier": round(statistics.mean((p - y) ** 2 for _, p, y in checks), 4),
        "brier_same_answer_every_time": round(statistics.mean((base[j] - y) ** 2 for j, _, y in checks), 4),
        "calibration": [{"bin": f"{b * 10} to {b * 10 + 10}%", "n": len(v), "said": round(statistics.mean(p for p, _ in v), 3),
                         "happened": round(statistics.mean(y for _, y in v), 3)} for b, v in sorted(bins.items())],
        "out_over_12h": [{"within_min": h, "n": len(v), "said": round(statistics.mean(p for p, _ in v), 3),
                          "happened": round(statistics.mean(y for _, y in v), 3)} for h, v in zip(world.HORIZONS, late)],
        "sure": {"said": len(sure), "right": sum(sure)},
        "typical_miss_min": round(statistics.median(g[3] for g in got if g[3] is not None)),
    }


def summary(outages, lo, hi):
    """How long lifts that broke between two moments were out, and how many riders were given a time."""
    mins = sorted((e - s) / 60 for s, e, done, _ in outages if lo <= s < hi and done)
    told = [o[3] for o in outages if lo <= o[0] < hi]
    q = lambda p: round(mins[int(p * (len(mins) - 1))])
    return {"outages": len(told), "told": sum(told), "half_back_min": q(0.5), "nine_in_ten_back_min": q(0.9),
            "over_a_day": sum(m > 1440 for m in mins)}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--download", action="store_true")
    ap.add_argument("--tune", action="store_true")
    ap.add_argument("--snapshot", action="store_true")
    args = ap.parse_args()
    dump = lambda path, data: path.write_text(json.dumps(data, separators=(",", ":"), ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")
    if args.snapshot:
        state = {}
        copy = world.run(state, world.fetch, datetime.now(timezone.utc), world.load_packaged())
        for c in copy["cities"]:
            c.pop("score", None)  # these forecasts are not kept, so the copy must not say they are
        dump(ROOT / "app/public/data/cities.json", copy)
        return print({k: v.get("error", "ok") for k, v in state.items()})
    if args.download:
        return download()
    alerts, now = load()
    outages, report = clean(alerts, now)
    print(json.dumps(report))
    if args.tune:
        for near in (0.75, 1.5, 3, 12):
            r = [test(outages, y, {"NEAR_HOURS": near}) for y in (2024, 2025)]
            print(f"within {near:>4} h of the same time of day: Brier", [x["brier"] for x in r], "one answer for all", [x["brier_same_answer_every_time"] for x in r], flush=True)
        return
    year = [[hour(s), round((e - s) / 60), done] for s, e, done, _ in outages if s >= now - YEAR]
    day = lambda t: datetime.fromtimestamp(t, NY).strftime("%Y-%m-%d")
    dump(ROOT / "jobs/boston_year.json", {"from": day(now - YEAR), "to": day(now), "rows": year})
    recent = [o for o in outages if jan1(2025) <= o[0] < jan1(2027)]
    parts = collections.defaultdict(list)
    for s, e, done, _ in recent:
        if done:
            parts[int(hour(s)) // 3 * 3].append((e - s) / 60)
    lifts, names = records(alerts, now, jan1(2026), jan1(2027)), lift_names()
    result = {
        "cleaning": report, "data_to": day(now),
        "years": {y: summary(outages, jan1(y), jan1(y + 1)) for y in range(2019, 2027)},
        "by_hour": [{"from": h, "n": len(v), "half_back_min": round(statistics.median(v))} for h, v in sorted(parts.items())],
        "test_2026": test(outages, 2026),
        "ways_2026": ways_round(alerts, now, jan1(2026), jan1(2027)),
        "lifts_2026": lifts,
        "most_2026": [{"lift": i, "station": names[i][0], "where": names[i][1], "times": lifts[i][0]} for i in list(lifts)[:10] if i in names],
        "top_tenth_share": round(sum(n for n, _ in list(lifts.values())[:len(names) // 10]) / sum(n for n, _ in lifts.values()), 3),
    }
    dump(ROOT / "app/public/data/boston.json", result)
    print(json.dumps({k: v for k, v in result.items() if k not in ("cleaning", "lifts_2026")}, indent=1))
    with urllib.request.urlopen(STATIONS, timeout=60) as r:
        names = {s["id"]: s["nom"] for s in json.load(r) if s["id"]}
    dump(ROOT / "jobs/french_stations.json", names)
    print(len(names), "French stations")


if __name__ == "__main__":
    main()
