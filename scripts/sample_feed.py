"""Fetch the live MTA outage feed once, print what is in it, and save a trimmed fixture.

Usage: python scripts/sample_feed.py tests/fixtures/nyct_ene_sample.json
"""
import collections
import json
import sys
import urllib.request

URL = "https://api-endpoint.mta.info/Dataservice/mtagtfsfeeds/nyct%2Fnyct_ene.json"


def main(out_path):
    req = urllib.request.Request(URL, headers={"User-Agent": "lift-odds"})
    with urllib.request.urlopen(req, timeout=20) as r:
        raw = r.read()
        print("HTTP", r.status, "bytes", len(raw), "content-type", r.headers.get("Content-Type"))
    rows = json.loads(raw.decode("utf-8"))
    count = lambda key, it=rows: dict(collections.Counter(r[key] for r in it))
    print("rows", len(rows))
    print("keys", sorted(rows[0].keys()))
    print("equipmenttype", count("equipmenttype"))
    print("ADA", count("ADA"))
    print("reason", count("reason"))
    print("isupcomingoutage", count("isupcomingoutage"))
    print("ismaintenanceoutage on reason=Maintenance:",
          count("ismaintenanceoutage", [r for r in rows if r["reason"] == "Maintenance"]))
    cur = [r for r in rows if r["equipmenttype"] == "EL" and r["ADA"] == "Y" and r["isupcomingoutage"] == "N"]
    print("current step-free lifts out:", len(cur))
    dup = collections.Counter(r["equipment"] for r in rows)
    print("equipment listed more than once:", {k: v for k, v in dup.items() if v > 1})
    print("rows with empty return time:", sum(1 for r in rows if not r["estimatedreturntoservice"]))

    picks = []

    def first(pred):
        for r in rows:
            if pred(r) and r not in picks:
                picks.append(r)
                return

    lift = lambda r: r["equipmenttype"] == "EL" and r["ADA"] == "Y"
    first(lambda r: lift(r) and r["isupcomingoutage"] == "N")
    first(lambda r: lift(r) and r["isupcomingoutage"] == "N")
    first(lambda r: lift(r) and r["isupcomingoutage"] == "Y")
    first(lambda r: r["equipmenttype"] == "ES")
    first(lambda r: r["equipmenttype"] == "EL" and r["ADA"] != "Y")
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(picks, f, indent=2, ensure_ascii=False)
    print("fixture rows", len(picks), "->", out_path)


if __name__ == "__main__":
    main(sys.argv[1])
