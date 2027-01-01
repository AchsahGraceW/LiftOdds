"""Is a 2018 recording still a fair starting point? Ask the MTA's own monthly figures.

    python scripts/then_and_now.py

Reads NY Open Data rc78-7x78 (added up by their server, so only a few bytes travel) for the months
of the 2018 recording and for the last 12 published months: hours out of service per outage. Also
counts breakdowns and people trapped. Writes app/public/data/impact.json.

NYC Transit lifts only: lifts run by others report no breakdowns, which means missing, not perfect.
"""
import json
import pathlib
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

ROOT = pathlib.Path(__file__).resolve().parents[1]
API = "https://data.ny.gov/resource/rc78-7x78.json"
TOTALS = ("sum(total_outages) as outages, sum(unscheduled_outages) as breakdowns, sum(entrapments) as trapped, "
          "sum(_24_hour_total_hours) as hours, sum(_24_hour_hours_available) as available, "
          "count(distinct equipment_code) as lifts")


def ask(**params):
    url = API + "?" + urllib.parse.urlencode({f"${k}": v for k, v in params.items()})
    req = urllib.request.Request(url, headers={"User-Agent": "lift-odds-data"})
    with urllib.request.urlopen(req, timeout=40) as r:
        return json.loads(r.read())


def period(first, last):
    row = ask(select=TOTALS, where=f"equipment_type='Elevator' AND managed_by='NYCT' AND month between '{first}' and '{last}'")[0]
    hours_out = float(row["hours"]) - float(row["available"])
    outages = int(float(row["outages"]))
    return {"from": first[:7], "to": last[:7], "lifts": int(row["lifts"]), "outages": outages,
            "breakdowns": int(float(row["breakdowns"])), "times_people_trapped": int(float(row["trapped"])),
            "hours_out_per_outage": round(hours_out / outages, 2)}


def main():
    last = ask(select="max(month) as m")[0]["m"][:10]
    year, month = int(last[:4]), int(last[5:7])
    first = f"{year - 1}-{month + 1:02d}-01" if month < 12 else f"{year}-01-01"
    with ThreadPoolExecutor(2) as pool:
        then, now = pool.map(lambda p: period(*p), [("2018-03-01", "2018-05-01"), (first, last)])
    doc = {"source": "https://data.ny.gov/d/rc78-7x78", "fetched_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
           "note": "NYC Transit lifts. Hours out include planned work, because the MTA does not split them.",
           "then": then, "now": now}
    out = ROOT / "app" / "public" / "data" / "impact.json"
    out.write_text(json.dumps(doc, indent=1) + "\n", encoding="utf-8", newline="\n")
    print(json.dumps(doc, indent=1))


if __name__ == "__main__":
    main()
