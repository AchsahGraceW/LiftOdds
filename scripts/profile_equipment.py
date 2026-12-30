"""Profile the equipment feed so the level parser is built on real text, not guesses."""
import collections
import json
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parents[1]
raw = sorted((ROOT / "data" / "raw").glob("20*"))[-1]
eq = json.loads((raw / "nyct_ene_equipments.json").read_text(encoding="utf-8"))
sys.stdout.reconfigure(encoding="utf-8")

c = lambda k, rows=eq: collections.Counter(str(r.get(k)) for r in rows)
print("rows", len(eq), "| keys", sorted(eq[0]))
print("equipmenttype", dict(c("equipmenttype")))
print("ADA", dict(c("ADA")), "| isactive", dict(c("isactive")), "| nonNYCT", dict(c("nonNYCT")))
print("redundant", dict(c("redundant")))
lifts = [r for r in eq if r["equipmenttype"] == "EL" and r["ADA"] == "Y" and r["isactive"] == "Y"]
print("step-free active lifts:", len(lifts))
print("ending in X:", sum(r["equipmentno"].endswith("X") for r in lifts))
print("multi gtfs stop ids:", sum("/" in (r.get("elevatorsgtfsstopid") or "") for r in lifts))
print("empty alternativeroute:", sum(not r.get("alternativeroute") for r in lifts))
bad = [r["equipmentno"] for r in lifts if re.search("[\u00c2\u00e2\u20ac]", json.dumps(r, ensure_ascii=False))]
print("rows with mojibake (â€ etc):", len(bad), bad[:8])
print("\nshortdescription top 40:")
for s, n in collections.Counter(r["shortdescription"] for r in lifts).most_common(40):
    print(f"  {n:3d}  {s}")
print("\ndistinct shortdescription:", len(set(r["shortdescription"] for r in lifts)))
print("\nalternativeroute 'If you are' splits:",
      dict(collections.Counter(len(re.findall(r"If you are (?:on|at|in) the", r.get("alternativeroute") or "", re.I)) for r in lifts)))
print("\nsample alternativeroute:\n ", lifts[0]["alternativeroute"][:700])
