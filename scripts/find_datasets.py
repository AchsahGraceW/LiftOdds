"""Search NY Open Data for MTA datasets and print their IDs, row counts and columns."""
import json
import sys
import urllib.parse
import urllib.request


def get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "lift-odds"}), timeout=60) as r:
        return json.loads(r.read().decode("utf-8"))


for q in sys.argv[1:]:
    res = get("https://api.us.socrata.com/api/catalog/v1?domains=data.ny.gov&limit=8&q=" + urllib.parse.quote(q))
    print(f"== {q}: {res['resultSetSize']} results")
    for r in res["results"]:
        d = r["resource"]
        print(f"  {d['id']} | {d['name']} | updated {d.get('data_updated_at', '')[:10]} | cols: {', '.join(d.get('columns_field_name', [])[:18])}")
