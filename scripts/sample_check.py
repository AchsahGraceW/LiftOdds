"""Print N random rule-parsed lifts beside their MTA text, for the Phase 2 hand check.

Usage: python scripts/sample_check.py [n=20] [seed=2027]
Writes the sample to data/sample_check.md so the check is recorded in the repo.
"""
import json
import pathlib
import random
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
n = int(sys.argv[1]) if len(sys.argv) > 1 else 20
seed = int(sys.argv[2]) if len(sys.argv) > 2 else 2027
lifts = json.loads((ROOT / "data" / "lifts.json").read_text(encoding="utf-8"))["lifts"]
pool = [x for x in lifts if x["level_method"] == "rule"]
pick = random.Random(seed).sample(pool, n)
lines = [f"# Phase 2 hand check: {n} random rule-parsed lifts (seed {seed})", "",
         "| Lift | Station | MTA short description | from | to | Match? |", "|---|---|---|---|---|---|"]
for x in pick:
    lines.append(f"| {x['id']} | {x['station']} | {x['short']} | {x['from_level']} | {x['to_level']} | |")
(ROOT / "data" / "sample_check.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
sys.stdout.reconfigure(encoding="utf-8")
print("\n".join(lines))
