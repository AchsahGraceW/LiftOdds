"""Build data/lifts.json (full, reviewable) and app/public/data/stations.json (small, for the app).

Joins by equipment ID and station complex ID only, never by station name.
Usage: python scripts/build_liftmap.py
"""
import collections
import json
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "jobs"))
from liftmap import clean_text, parse_levels, split_alternative_route  # noqa: E402

RAW = sorted((ROOT / "data" / "raw").glob("20*"))[-1]
REVIEW = ROOT / "data" / "lift_review.json"  # hand checks: {"EL143": {"verified": true, "from_level": ..., "to_level": ..., "note": ...}}


def load(name):
    return json.loads((RAW / name).read_text(encoding="utf-8"))


def history_12m(av, lift_ids):
    months = sorted({r["month"][:7] for r in av})
    last12 = set(months[-12:])
    h = collections.defaultdict(collections.Counter)
    for r in av:
        code = r["equipment_code"]
        if code not in lift_ids or r["month"][:7] not in last12:
            continue
        c = h[code]
        c["months"] += 1
        for k in ("total_outages", "scheduled_outages", "unscheduled_outages", "entrapments"):
            c[k] += int(float(r.get(k) or 0))
        if r.get("_24_hour_hours_available") and r.get("_24_hour_total_hours"):
            c["hours_available"] += float(r["_24_hour_hours_available"])
            c["hours_total"] += float(r["_24_hour_total_hours"])
    return h, (months[-12], months[-1])


SYNONYMS = {"uptown": ["uptown", "northbound", "the bronx", "bronx"], "downtown": ["downtown", "southbound", "brooklyn"],
            "northbound": ["northbound", "uptown"], "southbound": ["southbound", "downtown"],
            "bronx": ["the bronx", "bronx"], "mahhattan": ["manhattan"], "flushing mn st": ["flushing"]}


def platform_sides(end, stops):
    """Map a lift end like 'platform:manhattan-bound' to GTFS platform IDs (e.g. ['R01S']) using
    the station's own north/south labels. Returns (platform_ids, matched)."""
    if not end or not end.startswith("platform"):
        return [], True
    word = end.split(":", 1)[1].lower() if ":" in end else ""
    word = word.replace("-bound", "").replace(" via ", " ").strip()
    if word in ("", "both"):
        # A plain "platform" at a station is an island or shared platform: both directions.
        return sorted({s["gtfs_stop_id"] + d for s in stops for d in "NS"}), True
    keys = SYNONYMS.get(word, [word])
    # Also try the first and last words: "pelham bay park" vs label "pelham bay", "woodlawn" vs "the bronx".
    words = word.split()
    keys = keys + [w for w in (words[0], words[-1]) if len(w) > 3]
    hits = []
    for s in stops:
        sid = s["gtfs_stop_id"]
        n = (s.get("north_direction_label") or "").lower()
        so = (s.get("south_direction_label") or "").lower()
        match = lambda label: label not in ("", "last stop") and any(k and (k in label or label in k) for k in keys)
        hit_n, hit_s = match(n), match(so)
        if hit_n != hit_s:
            hits.append(sid + ("N" if hit_n else "S"))
    if hits:
        return sorted(set(hits)), True
    # No label matched: keep both sides as candidates and flag it, never guess one.
    return sorted({s["gtfs_stop_id"] + d for s in stops for d in "NS"}), False


def platform_headsigns():
    """GTFS platform -> set of lower-case trip headsigns that leave from it, e.g. '101S' -> {'south ferry'}."""
    import csv
    import io
    import zipfile
    z = zipfile.ZipFile(RAW / "gtfs_subway.zip")

    def rows(name):
        with z.open(name) as f:
            yield from csv.DictReader(io.TextIOWrapper(f, "utf-8-sig"))

    head = {t["trip_id"]: t["trip_headsign"].lower() for t in rows("trips.txt")}
    out = collections.defaultdict(set)
    for r in rows("stop_times.txt"):
        h = head.get(r["trip_id"])
        if h:
            out[r["stop_id"]].add(h)
    return out


BOROUGH_HINTS = {"bronx": ["bronx", "woodlawn", "pelham", "wakefield", "dyre", "eastchester", "van cortlandt", "norwood", "parkchester", "205"],
                 "brooklyn": ["brooklyn", "coney", "new lots", "flatbush", "bay ridge", "canarsie", "crown hts", "church av", "kings hwy", "brighton", "utica", "rockaway pkwy"],
                 "manhattan": ["manhattan", "8 av", "inwood", "harlem", "south ferry", "world trade", "whitehall", "chambers", "96 st", "57 st", "168 st", "34 st", "hudson yards", "fulton", "broad st", "2 av", "lower east"],
                 "queens": ["queens", "jamaica", "forest hills", "astoria", "flushing", "middle village", "ozone", "far rockaway", "rockaway park", "lefferts", "court sq"]}


def side_by_headsign(end, stops, heads):
    """Second try: match the lift's direction against where trains from each platform go."""
    word = end.split(":", 1)[1].lower().replace("-bound", "").strip() if ":" in end else ""
    if not word:
        return []
    keys = [word] + [w for w in word.replace("&", " ").split() if len(w) > 3]
    for b, hints in BOROUGH_HINTS.items():
        if b in word:
            keys += hints
    hits = []
    for s in stops:
        sid = s["gtfs_stop_id"]
        hn = " | ".join(sorted(heads.get(sid + "N", ())))
        hs = " | ".join(sorted(heads.get(sid + "S", ())))
        n_hit = any(k in hn for k in keys)
        s_hit = any(k in hs for k in keys)
        if n_hit != s_hit:
            hits.append(sid + ("N" if n_hit else "S"))
    return sorted(set(hits))


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    heads = platform_headsigns()
    eq = load("nyct_ene_equipments.json")
    inv = {r["equipment_code"]: r for r in load("inventory_94fv-bak7.json")}
    stations = load("stations_39hk-dx4f.json")
    av = load("availability_rc78-7x78.json")
    review = json.loads(REVIEW.read_text(encoding="utf-8")) if REVIEW.exists() else {}
    review = {k: v for k, v in review.items() if not k.startswith("_")}

    lifts = [r for r in eq if r["equipmenttype"] == "EL" and r["ADA"] == "Y" and r["isactive"] == "Y"]
    ids = {r["equipmentno"] for r in lifts}
    hist, window = history_12m(av, ids)
    by_complex = collections.defaultdict(list)
    for s in stations:
        by_complex[s["complex_id"]].append(s)

    full, small, methods, alts = [], [], collections.Counter(), {}
    for r in lifts:
        lid = r["equipmentno"]
        a, b, method = parse_levels(r["shortdescription"], r["serving"])
        rv = review.get(lid, {})
        if rv.get("from_level"):
            a, b, method = rv["from_level"], rv["to_level"], "reviewed"
        methods[method] += 1
        h = hist.get(lid)
        stats = None
        if h:
            stats = {
                "months": h["months"],
                "breakdowns": h["unscheduled_outages"],
                "planned": h["scheduled_outages"],
                "entrapments": h["entrapments"],
                "availability": round(h["hours_available"] / h["hours_total"], 4) if h["hours_total"] else None,
            }
        cx = by_complex.get(r["stationcomplexid"], [])
        gtfs = [x for x in (r.get("elevatorsgtfsstopid") or "").split("/") if x]
        cx_stops = [s for s in cx if s["gtfs_stop_id"] in gtfs] or cx
        sides, side_ok = [], True
        for end in (a, b):
            p, ok = platform_sides(end, cx_stops)
            if not ok:
                hp = side_by_headsign(end, cx_stops, heads)
                if hp:
                    p, ok = hp, True
            sides += p
            side_ok = side_ok and ok
        row_platforms = sorted(set(sides))
        row = {
            "id": lid,
            "complex": r["stationcomplexid"],
            "station": clean_text(r["station"]),
            "lines": [x for x in (r.get("linesservedbyelevator") or r.get("trainno") or "").split("/") if x],
            "gtfs_stops": [x for x in (r.get("elevatorsgtfsstopid") or "").split("/") if x],
            "from_level": a,
            "to_level": b,
            "level_method": method,
            "verified": bool(rv.get("verified", False)),
            "short": clean_text(r["shortdescription"]),
            "serving": clean_text(r["serving"]),
            "alt": split_alternative_route(r.get("alternativeroute")),
            "next_ada_north": r.get("nextadanorth") or None,
            "next_ada_south": r.get("nextadasouth") or None,
            "redundant": int(r.get("redundant") or 0),
            "non_nyct": r.get("nonNYCT") == "Y",
            "inventory_status": inv.get(lid, {}).get("service_status"),
            "station_ada": sorted({s.get("ada") for s in cx}),
            "history_12m": stats,
            "borough": r.get("borough") or (cx[0]["borough"] if cx else None),
        }
        row["platforms"] = row_platforms
        row["platforms_matched"] = side_ok
        methods["platform_side_matched" if side_ok else "platform_side_unmatched"] += 1
        if rv.get("via"):
            row["via"] = rv["via"]
        full.append(row)
        # Small file the app loads first: one compact row per lift.
        s = {"id": lid, "c": row["complex"], "s": row["station"], "l": row["lines"],
             "a": a, "b": b, "t": row["short"]}
        if method == "unparsed":
            s["u"] = 1
        if row["non_nyct"]:
            s["x"] = 1
        if stats:
            s["h"] = [stats["breakdowns"], stats["entrapments"], stats["availability"]]
        if row_platforms:
            s["p"] = row_platforms
        if not side_ok:
            s["pu"] = 1
        small.append(s)
        alts[lid] = row["alt"]

    full.sort(key=lambda x: (x["station"], x["id"]))
    small.sort(key=lambda x: (x["s"], x["id"]))
    meta = {"built_from": str(RAW.relative_to(ROOT)).replace("\\", "/"), "history_window": window,
            "lift_count": len(full), "level_methods": dict(methods),
            "note": "Directions are the MTA's published text. Not affiliated with the MTA."}
    (ROOT / "data" / "lifts.json").write_text(json.dumps({"meta": meta, "lifts": full}, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    out = ROOT / "app" / "public" / "data"
    out.mkdir(parents=True, exist_ok=True)
    meta["fields"] = {"c": "complex", "s": "station", "l": "lines", "a": "from_level", "b": "to_level",
                      "t": "MTA short description", "u": "levels unparsed", "x": "not run by NYCT",
                      "h": "last 12 months [breakdowns, entrapments, availability]",
                      "p": "GTFS platforms this lift reaches", "pu": "platform direction not matched to N/S"}
    (out / "stations.json").write_text(json.dumps({"meta": meta, "lifts": small}, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    (out / "alternatives.json").write_text(json.dumps(alts, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    print("lifts:", len(full), "| level methods:", dict(methods))
    for f in ("stations.json", "alternatives.json"):
        print(f"{f} bytes:", (out / f).stat().st_size)
    unparsed = [x for x in full if x["level_method"] == "unparsed"]
    print("unparsed:", len(unparsed))
    for x in unparsed[:60]:
        print(f"  {x['id']:7s} {x['station'][:28]:28s} | {x['short']} || {x['serving'][:90]}")


if __name__ == "__main__":
    main()
