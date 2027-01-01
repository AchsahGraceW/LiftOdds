"""Clean the 2018 minute-by-minute recording into the baseline the odds start from.

Source: Jeremia Kimelman, "How long will that subway elevator be out of service?" (May 2018),
https://www.jeremiak.com/blog/mta-elevator-estimated-return/. The project page licenses the data
CC BY 4.0: https://www.jeremiak.com/projects/subway-elevators/

Usage:
    python scripts/download_data.py --only outages_2018
    python scripts/build_baseline.py

Writes jobs/baseline_2018.json (packaged with the settle job, every exclusion counted) and
app/public/data/baseline.json (the same rows, for the browser). A row is [reason, promised_minutes, minutes_lasted, ended 1/0, id], oldest outage first:
the shape jobs/model.py reads.
"""
import collections
import csv
import json
import pathlib
import re
from datetime import datetime, timedelta, timezone

ROOT = pathlib.Path(__file__).resolve().parents[1]
RAW = ROOT / "data" / "raw" / "study-2018" / "outages-estimated-returns.csv"

# Reasons the MTA feed still uses for unplanned outages. The others (rehabilitation, Con Edison
# upgrades and so on) no longer appear and would be compared with nothing.
REASONS = {"Under Investigation", "Maintenance", "Repair", "Inspection"}
# Busy hours never went 6 h without one return, except when the 2018 scraper itself was down.
# A return first noticed after such a silence has an unknown end time.
SILENCE = timedelta(hours=6)
# The file lists finished outages only. One that started in the last week and was still open is
# missing, which would make repairs look faster, so that week is left out.
TAIL = timedelta(days=7)

STAMP = re.compile(r"^\w{3} (\w{3} \d{2} \d{4} \d{2}:\d{2}:\d{2}) GMT([+-]\d{4})")


def when(text):
    m = STAMP.match(text or "")
    if not m:
        return None
    return datetime.strptime(m.group(1) + m.group(2), "%b %d %Y %H:%M:%S%z").astimezone(timezone.utc)


def minutes(a, b):
    return round((b - a).total_seconds() / 60)


def clean(raw_rows, step_free_ids):
    """Returns (rows, report). Every dropped row is counted under exactly one reason."""
    parsed = [(r["elevator"], r["reason"], when(r["out_of_service"]), when(r["first_missed"]), when(r["estimated_return"]))
              for r in raw_rows]
    returns = sorted({back for *_, back, _ in parsed if back})
    after_silence = {b for a, b in zip(returns, returns[1:]) if b - a > SILENCE}
    # The first silence ends the scraper's stop-start first day: recording proper begins there.
    begins = min(after_silence) if after_silence else returns[0]
    last = returns[-1]
    dropped, rows = collections.Counter(), []
    for lift, reason, out, back, eta in parsed:
        if out is None or back is None or eta is None:
            dropped["a time could not be read"] += 1
        elif lift not in step_free_ids:
            dropped["not a step-free lift in today's map"] += 1
        elif reason not in REASONS:
            dropped["a reason the feed no longer uses"] += 1
        elif out < begins:
            dropped["already out when the recording began"] += 1
        elif back in after_silence:
            dropped["ended while the 2018 scraper was down"] += 1
        elif out > last - TAIL:
            dropped["started in the last week (open ones are missing)"] += 1
        else:
            rows.append((out, [reason, minutes(out, eta), minutes(out, back), 1, f"{lift}@{out:%Y%m%dT%H%MZ}"]))
    rows.sort(key=lambda r: (r[0], r[1][4]))
    report = {"read": len(parsed), "kept": len(rows), "dropped": dict(dropped.most_common()),
              "recording": [begins.isoformat(), last.isoformat()],
              "silences_over_6h_ending": sorted(t.isoformat() for t in after_silence)}
    return [r for _, r in rows], report


def main():
    lifts = {l["id"] for l in json.loads((ROOT / "data" / "lifts.json").read_text(encoding="utf-8"))["lifts"]}
    with RAW.open(encoding="utf-8-sig", newline="") as f:
        rows, report = clean(list(csv.DictReader(f)), lifts)
    credit = {
        "source": "https://www.jeremiak.com/blog/mta-elevator-estimated-return/",
        "credit": "Jeremia Kimelman, 2018 recording of MTA lift outages",
        "licence": "CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/)",
        "changes": "Cleaned and filtered by Lift Odds; see scripts/build_baseline.py",
    }
    full = {**credit, **report, "columns": ["reason", "promised_min", "lasted_min", "ended", "id"], "rows": rows}
    small = {**credit, "recording": report["recording"], "rows": rows}
    for path, doc in ((ROOT / "jobs" / "baseline_2018.json", full), (ROOT / "app" / "public" / "data" / "baseline.json", small)):
        path.write_text(json.dumps(doc, separators=(",", ":")) + "\n", encoding="utf-8", newline="\n")
        print(f"{path.relative_to(ROOT)}: {path.stat().st_size:,} bytes")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
