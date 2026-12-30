"""Profile the MTA subway GTFS zip so the route builder uses real structure."""
import collections
import csv
import io
import pathlib
import sys
import zipfile

ROOT = pathlib.Path(__file__).resolve().parents[1]
raw = sorted((ROOT / "data" / "raw").glob("20*"))[-1]
z = zipfile.ZipFile(raw / "gtfs_subway.zip")
sys.stdout.reconfigure(encoding="utf-8")
print("files:", z.namelist())


def rows(name):
    with z.open(name) as f:
        yield from csv.DictReader(io.TextIOWrapper(f, "utf-8-sig"))


cal = list(rows("calendar.txt"))
print("calendar services:", len(cal), "| sample:", cal[:3])
routes = list(rows("routes.txt"))
print("routes:", sorted(r["route_id"] for r in routes))
trips = list(rows("trips.txt"))
print("trips:", len(trips), "| keys:", list(trips[0]))
st = list(rows("stops.txt"))
print("stops:", len(st), "| keys:", list(st[0]), "| sample:", st[:2])
if "transfers.txt" in z.namelist():
    tr = list(rows("transfers.txt"))
    print("transfers:", len(tr), "| sample:", tr[:3])
n = 0
for r in rows("stop_times.txt"):
    if n < 3:
        print("stop_times sample:", r)
    n += 1
print("stop_times rows:", n)
