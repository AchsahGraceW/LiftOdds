"""The map: every station, the tracks between them and the shoreline, ready to draw.

    python scripts/build_network.py

Reads NY Open Data 5f5g-n3cz (stations and step-free status), NYC Open Data gthc-hcne (borough
outlines) and app/public/data/routes.json (which stations trains join). Writes
app/public/data/network.json. It is our own drawing from coordinates, not the MTA's map.
"""
import heapq
import json
import math
import pathlib
import re
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

from build_places import ask

ROOT = pathlib.Path(__file__).resolve().parents[1]
DATA = ROOT / "app" / "public" / "data"
WIDTH = 1000
PAD = 30
LAND_TOLERANCE = 2.2  # map units: detail finer than this is invisible at phone size
TRACK_STRETCH = 1.25  # an express hop this close to the local tracks is not drawn twice


def boroughs():
    url = "https://data.cityofnewyork.us/resource/gthc-hcne.json"
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "lift-odds-data"}), timeout=60) as r:
        return json.loads(r.read())


def projector(points):
    """Longitude and latitude -> x, y on a map WIDTH wide, north up, true shape at this latitude."""
    lats, lons = [p[0] for p in points], [p[1] for p in points]
    squeeze = math.cos(math.radians((min(lats) + max(lats)) / 2))
    k = (WIDTH - 2 * PAD) / ((max(lons) - min(lons)) * squeeze)
    to = lambda lat, lon: (PAD + (lon - min(lons)) * squeeze * k, PAD + (max(lats) - lat) * k)
    return to, round(2 * PAD + (max(lats) - min(lats)) * k)


def simplify(pts, tol):
    """Douglas-Peucker without recursion: drop points that move the line by less than tol."""
    keep, stack = {0, len(pts) - 1}, [(0, len(pts) - 1)]
    while stack:
        a, b = stack.pop()
        (x1, y1), (x2, y2) = pts[a], pts[b]
        dx, dy = x2 - x1, y2 - y1
        length = math.hypot(dx, dy)
        far, at = 0, None
        for i in range(a + 1, b):
            x, y = pts[i]
            d = abs(dy * (x - x1) - dx * (y - y1)) / length if length else math.hypot(x - x1, y - y1)
            if d > far:
                far, at = d, i
        if far > tol:
            keep.add(at)
            stack += [(a, at), (at, b)]
    return [pts[i] for i in sorted(keep)]


def shortest(graph, a, b, limit):
    best, heap = {a: 0}, [(0, a)]
    while heap:
        d, n = heapq.heappop(heap)
        if n == b:
            return d
        for m, w in graph.get(n, ()):
            if d + w <= limit and d + w < best.get(m, math.inf):
                best[m] = d + w
                heapq.heappush(heap, (d + w, m))
    return math.inf


def tracks(pairs, at):
    """Joins between stations, shortest first. An express hop is left out when the local stops
    already trace nearly the same way, or the map would show two lines where there is one."""
    graph, kept = {}, []
    far = lambda p: math.dist(at[p[0]], at[p[1]])
    for a, b in sorted(pairs, key=lambda p: (far(p), p)):
        w = far((a, b))
        if shortest(graph, a, b, w * TRACK_STRETCH) <= w * TRACK_STRETCH:
            continue
        graph.setdefault(a, []).append((b, w))
        graph.setdefault(b, []).append((a, w))
        kept.append((a, b))
    return kept


def build(complexes, land, edges, lift_stations):
    complexes = [c for c in complexes if c["borough"] != "SI"]  # the Staten Island Railway is not joined to the subway
    to, height = projector([(float(c["latitude"]), float(c["longitude"])) for c in complexes])
    at, of_stop, stations = {}, {}, []
    for c in sorted(complexes, key=lambda c: int(c["complex_id"])):
        x, y = to(float(c["latitude"]), float(c["longitude"]))
        at[c["complex_id"]] = (x, y)
        for stop in re.split(r"[;,\s]+", c["gtfs_stop_ids"]):
            of_stop[stop] = c["complex_id"]
        row = [c["complex_id"], c["stop_name"], round(x), round(y), int(c["ada"]), c["borough"]]
        stations.append(row + [1] if c["complex_id"] in lift_stations else row)
    pairs = set()
    for a, b, *_ in edges:
        a, b = of_stop.get(a[:-1]), of_stop.get(b[:-1])
        if a and b and a != b:
            pairs.add((min(a, b), max(a, b)))
    path = lambda pts: "M" + "L".join(f"{round(x)} {round(y)}" for x, y in pts)
    shore = []
    for b in land:
        for (outer, *_) in b["the_geom"]["coordinates"]:
            pts = simplify([to(lat, lon) for lon, lat in outer], LAND_TOLERANCE)
            inside = any(-50 < x < WIDTH + 50 and -50 < y < height + 50 for x, y in pts)
            if inside and len(pts) > 3:
                shore.append(path(pts) + "z")
    return {
        "size": [WIDTH, height],
        "stations": stations,
        "tracks": "".join(path([at[a], at[b]]) for a, b in tracks(pairs, at)),
        "land": "".join(shore),
    }


def main():
    lifts = json.loads((DATA / "stations.json").read_text(encoding="utf-8"))["lifts"]
    edges = json.loads((DATA / "routes.json").read_text(encoding="utf-8"))["edges"]
    with ThreadPoolExecutor() as pool:
        land = pool.submit(boroughs)
        complexes = pool.submit(ask, "5f5g-n3cz", limit=5000)
        net = build(complexes.result(), land.result(), edges, {x["c"] for x in lifts})
    missing = {x["c"] for x in lifts} - {s[0] for s in net["stations"]}
    meta = {
        "sources": ["https://data.ny.gov/d/5f5g-n3cz", "https://data.cityofnewyork.us/d/gthc-hcne"],
        "fetched_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "fields": ["complex ID", "name", "x", "y", "step-free: 0 no, 1 yes, 2 one direction", "borough", "1 = has lifts in our lift map"],
    }
    out = DATA / "network.json"
    out.write_text(json.dumps({"meta": meta, **net}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    step_free = sum(1 for s in net["stations"] if s[4])
    print(f"{len(net['stations'])} stations, {step_free} step-free, size {net['size']}, land {len(net['land'])} chars, "
          f"tracks {len(net['tracks'])} chars, {out.stat().st_size / 1024:.0f} KB. Lift stations not on the map: {sorted(missing)}")


if __name__ == "__main__":
    main()
