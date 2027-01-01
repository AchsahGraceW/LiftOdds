"""Write tests/fixtures/model_cases.json: answers from jobs/model.py that the browser version
(app/src/lib/model.ts) must match. Re-run after changing the method: python scripts/build_model_cases.py
"""
import json
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "jobs"))
from model import load_baseline, predict, time_for  # noqa: E402

HORIZONS = [0, 10, 30, 60, 180, 360, 1440]
# reason, promised minutes, minutes already out
ASKS = [("Repair", 480, 5), ("Repair", 60, 30), ("Repair", None, 90), ("Under Investigation", 510, 45),
        ("Under Investigation", 510, 600), ("Maintenance", 360, 0), ("Maintenance", 360, 250), ("Inspection", 350, 20),
        ("A reason never seen", 300, 15), ("Repair", 99999, 2000), ("Repair", 480, 10**6)]


def cases():
    # Every 9th outage, with every 7th of those still open, so unfinished outages are covered too.
    rows = [[*r[:3], 0 if i % 7 == 3 else 1, r[4]] for i, r in enumerate(load_baseline()[::9])]
    return {"rows": rows, "horizons": HORIZONS, "cases": [
        {"reason": reason, "promised": promised, "elapsed": elapsed, "want": predict(rows, reason, promised, elapsed, HORIZONS),
         "half": time_for(rows, reason, promised, elapsed, 0.5)} for reason, promised, elapsed in ASKS]}


if __name__ == "__main__":
    out = ROOT / "tests" / "fixtures" / "model_cases.json"
    out.write_text(json.dumps(cases(), separators=(",", ":")) + "\n", encoding="utf-8", newline="\n")
    print(out.relative_to(ROOT), out.stat().st_size, "bytes")
