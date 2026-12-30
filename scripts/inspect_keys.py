"""Check how the downloaded datasets join, before trusting any join."""
import collections
import json
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
raw = sorted((ROOT / "data" / "raw").glob("20*"))[-1]
load = lambda f: json.loads((raw / f).read_text(encoding="utf-8"))
sys.stdout.reconfigure(encoding="utf-8")

eq = load("nyct_ene_equipments.json")
inv = load("inventory_94fv-bak7.json")
st = load("stations_39hk-dx4f.json")
av = load("availability_rc78-7x78.json")

lifts = {r["equipmentno"]: r for r in eq if r["equipmenttype"] == "EL" and r["ADA"] == "Y" and r["isactive"] == "Y"}
inv_by = {r["equipment_code"]: r for r in inv}
print("lifts", len(lifts), "| in inventory:", sum(k in inv_by for k in lifts))
print("inventory sample keys:", {k: inv_by["EL100"].get(k) for k in ("station_complex_mrn", "station_mrn", "elevator_platform_access", "redundant_elevator", "service_status")})
print("equipment EL100:", {k: lifts["EL100"][k] for k in ("stationcomplexid", "elevatormrn", "elevatorsgtfsstopid", "nextadanorth", "nextadasouth", "redundant")})
print("stations keys:", sorted(st[0]))
print("stations ada values:", dict(collections.Counter(r.get("ada") for r in st)))
st_complex = collections.defaultdict(list)
for r in st:
    st_complex[r["complex_id"]].append(r)
print("lift complexes found in stations:", sum(r["stationcomplexid"] in st_complex for r in lifts.values()), "of", len(lifts))
gtfs_ids = {r["gtfs_stop_id"] for r in st}
missing = [k for k, r in lifts.items() if any(g not in gtfs_ids for g in (r.get("elevatorsgtfsstopid") or "").split("/") if g)]
print("lifts with a GTFS stop id not in stations:", len(missing), missing[:6])
months = sorted({r["month"][:7] for r in av})
print("history months:", months[0], "..", months[-1], len(months))
last12 = set(months[-12:])
h = collections.defaultdict(lambda: collections.Counter())
for r in av:
    if r["month"][:7] in last12 and r["equipment_code"] in lifts:
        c = h[r["equipment_code"]]
        c["months"] += 1
        for k in ("total_outages", "unscheduled_outages", "entrapments"):
            c[k] += int(float(r.get(k) or 0))
        if r.get("_24_hour_hours_available") and r.get("_24_hour_total_hours"):
            c["avail"] += float(r["_24_hour_hours_available"])
            c["total"] += float(r["_24_hour_total_hours"])
print("lifts with 12-month history:", len(h))
top = sorted(h.items(), key=lambda kv: -kv[1]["unscheduled_outages"])[:5]
for k, c in top:
    print(f"  {k} {lifts[k]['station']}: unscheduled={c['unscheduled_outages']} entrapments={c['entrapments']} avail={c['avail'] / c['total']:.1%}")
x = [k for k in h if k.endswith("X")]
print("X lifts with history:", len(x), "| their unscheduled total:", sum(h[k]["unscheduled_outages"] for k in x))
