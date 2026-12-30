"""Show station direction labels and lift platform directions, to map lifts onto N/S platforms."""
import collections
import json
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
raw = sorted((ROOT / "data" / "raw").glob("20*"))[-1]
st = json.loads((raw / "stations_39hk-dx4f.json").read_text(encoding="utf-8"))
lifts = json.loads((ROOT / "data" / "lifts.json").read_text(encoding="utf-8"))["lifts"]
sys.stdout.reconfigure(encoding="utf-8")
print("north labels:", collections.Counter(s.get("north_direction_label") for s in st).most_common(15))
print("south labels:", collections.Counter(s.get("south_direction_label") for s in st).most_common(15))
dirs = collections.Counter()
for x in lifts:
    for end in (x["from_level"], x["to_level"]):
        if end and end.startswith("platform"):
            dirs[end] += 1
print("lift platform ends:", dirs.most_common(40))
print("sample station:", {k: st[0].get(k) for k in ("gtfs_stop_id", "stop_name", "north_direction_label", "south_direction_label", "ada", "ada_northbound", "ada_southbound", "ada_notes")})
