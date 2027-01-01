"""Download every source dataset into data/raw/<date>/ and record hashes in data/manifest.json.

Usage: python scripts/download_data.py [--only name1,name2]

Raw files are not committed (see .gitignore). The manifest is, so anyone can check they
fetched the same bytes. Re-run any time; each run makes a new dated folder.
"""
import argparse
import hashlib
import json
import pathlib
import urllib.request
from datetime import datetime, timezone

ROOT = pathlib.Path(__file__).resolve().parents[1]
SOCRATA = "https://data.ny.gov/resource/{id}.json?$limit=500000"

SOURCES = {
    "equipment": {
        "url": "https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/nyct%2Fnyct_ene_equipments.json",
        "file": "nyct_ene_equipments.json",
        "about": "MTA elevator and escalator equipment feed: station, serving text, GTFS stop, next ADA stations, alternative route",
    },
    "outages_now": {
        "url": "https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/nyct%2Fnyct_ene.json",
        "file": "nyct_ene.json",
        "about": "MTA current and upcoming outages (one snapshot; the recorder keeps the history)",
    },
    "inventory": {
        "url": SOCRATA.format(id="94fv-bak7"),
        "file": "inventory_94fv-bak7.json",
        "about": "NY Open Data 94fv-bak7: MTA Subway Elevator and Escalator Asset Inventory",
    },
    "availability": {
        "url": SOCRATA.format(id="rc78-7x78"),
        "file": "availability_rc78-7x78.json",
        "about": "NY Open Data rc78-7x78: monthly availability and outages per lift since 2015",
    },
    "stations": {
        "url": SOCRATA.format(id="39hk-dx4f"),
        "file": "stations_39hk-dx4f.json",
        "about": "NY Open Data 39hk-dx4f: MTA Subway Stations, with ADA by direction",
    },
    "complexes": {
        "url": SOCRATA.format(id="5f5g-n3cz"),
        "file": "complexes_5f5g-n3cz.json",
        "about": "NY Open Data 5f5g-n3cz: MTA Subway Stations and Complexes",
    },
    "gtfs": {
        "url": "https://rrgtfsfeeds.s3.amazonaws.com/gtfs_subway.zip",
        "file": "gtfs_subway.zip",
        "about": "MTA regular subway GTFS timetable (static), for train times in Phase 4",
    },
    "outages_2018": {
        "url": "https://www.jeremiak.com/data/mta-elevators/outages-estimated-returns.csv",
        "file": "outages-estimated-returns.csv",
        "folder": "study-2018",  # a finished study, so one fixed folder instead of a dated one
        "about": "Jeremia Kimelman's 2018 minute-by-minute recording of lift outages, promises and returns (CC BY 4.0)",
    },
}


def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": "lift-odds-data"})
    with urllib.request.urlopen(req, timeout=300) as r:
        return r.status, r.read()


def latest_dir():
    dirs = sorted(p for p in (ROOT / "data" / "raw").glob("20*") if p.is_dir())
    return dirs[-1] if dirs else None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", default="")
    args = ap.parse_args()
    names = [n for n in args.only.split(",") if n] or list(SOURCES)
    now = datetime.now(timezone.utc)
    manifest_path = ROOT / "data" / "manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8")) if manifest_path.exists() else {}
    for name in names:
        src = SOURCES[name]
        status, body = fetch(src["url"])
        path = ROOT / "data" / "raw" / src.get("folder", now.strftime("%Y-%m-%d")) / src["file"]
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(body)
        entry = {
            "url": src["url"],
            "about": src["about"],
            "fetched_at": now.isoformat().replace("+00:00", "Z"),
            "file": str(path.relative_to(ROOT)).replace("\\", "/"),
            "bytes": len(body),
            "sha256": hashlib.sha256(body).hexdigest(),
            "http": status,
        }
        if path.suffix == ".json":
            try:
                entry["rows"] = len(json.loads(body.decode("utf-8")))
            except ValueError:
                entry["rows"] = None
        manifest[name] = entry
        print(f"{name:13s} {status} {len(body):>10,} bytes  rows={entry.get('rows', '-')}  -> {entry['file']}")
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
