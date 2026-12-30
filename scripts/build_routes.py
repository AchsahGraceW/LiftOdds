"""Build app/public/data/routes.json from the MTA subway GTFS timetable.

For each pair of consecutive platform stops on a route and direction, store the median ride
time. For each platform and route, store the median headway (gap between trains) in three
periods: weekday day (6:00-19:00), weekday evening (19:00-24:00) and weekend day (8:00-20:00).

The browser builds the step-free graph from this plus stations.json (Phase 4, Level B).
Usage: python scripts/build_routes.py [routes=A,C,...]   (default: all routes)
"""
import collections
import csv
import io
import json
import pathlib
import statistics
import sys
import zipfile

ROOT = pathlib.Path(__file__).resolve().parents[1]
RAW = sorted((ROOT / "data" / "raw").glob("20*"))[-1]
PERIODS = {
    "weekday_day": ("Weekday", 6 * 3600, 19 * 3600),
    "weekday_evening": ("Weekday", 19 * 3600, 24 * 3600),
    "weekend_day": ("Saturday", 8 * 3600, 20 * 3600),
}


def secs(hms):
    h, m, s = (int(x) for x in hms.split(":"))
    return h * 3600 + m * 60 + s


def main():
    only = set(sys.argv[1].split(",")) if len(sys.argv) > 1 else None
    z = zipfile.ZipFile(RAW / "gtfs_subway.zip")

    def rows(name):
        with z.open(name) as f:
            yield from csv.DictReader(io.TextIOWrapper(f, "utf-8-sig"))

    trips = {t["trip_id"]: t for t in rows("trips.txt") if not only or t["route_id"] in only}
    stops = {s["stop_id"]: s for s in rows("stops.txt")}
    by_trip = collections.defaultdict(list)
    for r in rows("stop_times.txt"):
        if r["trip_id"] in trips:
            by_trip[r["trip_id"]].append((int(r["stop_sequence"]), r["stop_id"], secs(r["departure_time"]), secs(r["arrival_time"])))

    rides = collections.defaultdict(list)       # (from_platform, to_platform, route) -> [seconds]
    departures = collections.defaultdict(list)  # (platform, route, period) -> [departure seconds]
    for tid, st in by_trip.items():
        t = trips[tid]
        st.sort()
        for (_, a, dep, _), (_, b, _, arr) in zip(st, st[1:]):
            if arr >= dep:
                rides[(a, b, t["route_id"])].append(arr - dep)
        for _, p, dep, _ in st[:-1]:
            for name, (svc, lo, hi) in PERIODS.items():
                if t["service_id"] == svc and lo <= dep % 86400 < hi:
                    departures[(p, t["route_id"], name)].append(dep)

    edges = []
    for (a, b, route), xs in sorted(rides.items()):
        edges.append([a, b, route, round(statistics.median(xs) / 60, 2)])
    headways = collections.defaultdict(dict)
    for (p, route, period), deps in departures.items():
        deps = sorted(set(deps))
        gaps = [y - x for x, y in zip(deps, deps[1:]) if y > x]
        if gaps:
            headways[f"{p}|{route}"][period] = round(statistics.median(gaps) / 60, 1)
    transfers = []
    for r in rows("transfers.txt"):
        if r["from_stop_id"] != r["to_stop_id"]:
            transfers.append([r["from_stop_id"], r["to_stop_id"], round(int(r["min_transfer_time"] or 0) / 60, 1)])

    platforms = sorted({e[0] for e in edges} | {e[1] for e in edges})
    names = {p: stops[p]["stop_name"] for p in platforms if p in stops}
    parent = {p: stops[p].get("parent_station") or p[:-1] for p in platforms if p in stops}
    out = {
        "meta": {"source": "MTA subway GTFS (static)", "built_from": str(RAW.relative_to(ROOT)).replace("\\", "/"),
                 "routes": sorted(only) if only else "all", "periods": {k: [v[0], v[1] // 3600, v[2] // 3600] for k, v in PERIODS.items()},
                 "units": "minutes", "note": "Ride time is the timetable median. Waiting is half the median headway."},
        "names": names, "parent": parent, "edges": edges, "headways": headways, "transfers": transfers,
    }
    path = ROOT / "app" / "public" / "data" / "routes.json"
    path.write_text(json.dumps(out, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    print(f"trips {len(trips)} | ride edges {len(edges)} | platforms {len(platforms)} | headway keys {len(headways)} | "
          f"transfers {len(transfers)} | bytes {path.stat().st_size}")


if __name__ == "__main__":
    main()
