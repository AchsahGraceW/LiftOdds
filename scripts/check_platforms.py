"""Spot-check the lift -> GTFS platform mapping against known stations."""
import json
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
lifts = {x["id"]: x for x in json.loads((ROOT / "data" / "lifts.json").read_text(encoding="utf-8"))["lifts"]}
sys.stdout.reconfigure(encoding="utf-8")
for lid in sys.argv[1:] or ["EL143", "EL144", "EL211", "EL233", "EL303", "EL392", "EL429", "EL159", "EL122", "EL100"]:
    x = lifts.get(lid)
    if x:
        print(f"{lid:7s} {x['station'][:24]:24s} {x['from_level']} -> {x['to_level']:26s} platforms={x['platforms']} matched={x['platforms_matched']}")
unmatched = [x for x in lifts.values() if not x["platforms_matched"]]
print("\nunmatched:", len(unmatched))
for x in unmatched[:25]:
    print(f"  {x['id']:7s} {x['station'][:24]:24s} {x['to_level']}")
