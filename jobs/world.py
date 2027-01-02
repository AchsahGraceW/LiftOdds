"""Cities job: every 15 minutes, read the broken-lift lists of eight rail systems outside New York.

Writes, per run:
  public/cities.json      what is out now in each city, what riders are told, and our odds where we have them
  cities/recording.json   every outage we have seen begin and end, kept for each city's own odds

New York gives riders a return time and we check it. Most other systems give none, so here the odds
may be the only answer a rider has. They need no promise, only two things:
  - how long lifts that broke at about the same time of day stayed out. A lift that breaks after
    midnight waits for the morning shift.
  - how long this one has been out already.

Boston starts with a year of its operator's own public history (jobs/boston_year.json, tested in
scripts/build_cities.py). Every other city starts from nothing and gets odds by itself once we have
recorded OWN_MIN finished outages there. Until then we say we do not know.

Odds can only be trusted if they are checked. So the first odds we give for each outage are saved at
once, before anyone knows the ending, and marked a day later (mark()).
"""
import json
import os
import pathlib
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

import cities
from odds import kaplan_meier, survival_at

HORIZONS = [60, 180, 360, 1440]  # minutes from now
NEAR_HOURS = 1.5       # "about the same time of day", chosen in scripts/build_cities.py
MIN_NEAR, FALLBACK = 10, 50
MIN_POOL = 20          # below this, no odds: hardly any lift was ever out this long
TESTED_UP_TO = 14 * 1440  # minutes out. We have not tested the odds on lifts out for longer, so we give none
ALL_WEIGHT = 10        # pull towards outages at every time of day, worth this many outages
OWN_MIN = 50           # finished outages a city needs before we give odds from our own recording
GAP = timedelta(minutes=45)  # a longer silence means we did not see what happened
LATEST = 8             # marked forecasts shown one by one

HERE = pathlib.Path(__file__).parent


def odds(rows, hour, elapsed, horizons=HORIZONS):
    """Chance a lift that broke at `hour` and has been out `elapsed` minutes is back within each horizon.
    A row is [local hour it broke, minutes it lasted, 1 if it ended or 0 if still out], oldest first."""
    pool = [r for r in rows if r[1] > elapsed]
    if len(pool) < MIN_POOL or elapsed > TESTED_UP_TO:
        return None
    near = [r for r in pool if abs((r[0] - hour + 12) % 24 - 12) <= NEAR_HOURS]
    if len(near) < MIN_NEAR:
        near = pool[-FALLBACK:]
    n = len(near)
    a, b = (kaplan_meier([r[1] - elapsed for r in g], [bool(r[2]) for r in g]) for g in (near, pool))
    still = lambda h: (n * survival_at(a, h) + ALL_WEIGHT * survival_at(b, h)) / (n + ALL_WEIGHT)
    half = next((t for t in sorted({*a[0], *b[0]}) if still(t) <= 0.5 + 1e-9), None)
    return {"n": n, "back": [round(1 - still(h), 3) for h in horizons], "half": None if half is None else round(half)}


def local_hour(start, tz):
    d = start.astimezone(ZoneInfo(tz))
    return round(d.hour + d.minute / 60, 2)


def when(text):
    return datetime.fromisoformat(text.replace("Z", "+00:00"))


def text(d):
    return d.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def follow(city, outages, now):
    """Update one city's recording with a new good check. Same rule as New York: a lift is back once it
    is missing from two checks in a row, counted from the first."""
    city.setdefault("began", text(now))
    last_check = when(city["checked_at"]) if city.get("checked_at") else None
    watching = last_check is not None and now - last_check <= GAP
    forecasts = city.setdefault("forecasts", [])
    if not watching:  # anything could have happened meanwhile, so these forecasts cannot be marked fairly
        city["forecasts"] = [f for f in forecasts if "lasted" in f]
        city["lost"] = city.get("lost", 0) + len(forecasts) - len(city["forecasts"])
    seen, still_open = {o["lift"]: o for o in outages}, city.setdefault("open", {})
    for lift, o in seen.items():
        e = still_open.get(lift)
        if e is None:
            # We know when it went out if the operator says so, or if we were watching when it appeared.
            began_after_us = o["since"] is None or o["since"] >= city["began"]
            e = still_open[lift] = {"start": o["since"] or text(now), "seen_start": began_after_us and (watching or bool(o["since"]))}
        e.update(last=text(now), missed=None, planned=o["planned"])
    for lift in [k for k in still_open if k not in seen]:
        e = still_open[lift]
        if e["missed"] is None:
            e["missed"] = text(now)
            continue
        certain = when(e["missed"]) - when(e["last"]) <= GAP
        if e["seen_start"] and not e["planned"]:
            city.setdefault("done", []).append([e["start"], e["missed"] if certain else e["last"], int(certain)])
        for f in city["forecasts"]:
            if f["lift"] == lift and "lasted" not in f:
                f["lasted"] = minutes(f["at"], e["missed"])
        del still_open[lift]
    city["checked_at"] = text(now)
    return city


def minutes(a, b):
    return round((when(b) - when(a)).total_seconds() / 60)


def mark(city, now):
    """Mark every forecast that is a day old, whether the lift came back or not. Marking the quick
    repairs first would make us look better than we are."""
    waiting, score = [], city.setdefault("score", {"outages": 0, "said": [0] * len(HORIZONS), "happened": [0] * len(HORIZONS),
                                                   "sure": {"said": 0, "right": 0}, "latest": []})
    for f in city["forecasts"]:
        missing = city["open"].get(f["lift"], {}).get("missed")  # gone from one check: the next one decides
        if now - when(f["at"]) < timedelta(minutes=HORIZONS[-1]) or ("lasted" not in f and missing):
            waiting.append(f)
            continue
        came = [int(f.get("lasted", HORIZONS[-1] + 1) <= h) for h in HORIZONS]
        score["outages"] += 1
        for k, (p, y) in enumerate(zip(f["back"], came)):
            score["said"][k] = round(score["said"][k] + p, 3)
            score["happened"][k] += y
            if p >= 0.9:
                score["sure"]["said"] += 1
                score["sure"]["right"] += y
        score["latest"] = [{**f, "lasted": f["lasted"] if came[-1] else None}, *score["latest"]][:LATEST]
    city["forecasts"] = waiting


def rows_of(city, tz, now):
    """What we recorded, as the rows odds() learns from. Lifts still out count as "still out so far"."""
    done = [(s, minutes(s, e), ended) for s, e, ended in city.get("done", [])]
    going = [(e["start"], minutes(e["start"], text(now)), 0) for e in city.get("open", {}).values() if e["seen_start"] and not e["planned"]]
    return [[local_hour(when(s), tz), m, ended] for s, m, ended in sorted(done + going)]


def publish(city, outages, tz, history, now):
    """One city as the app shows it."""
    finished = sum(d[2] for d in city.get("done", []))
    rows = history or (rows_of(city, tz, now) if finished >= OWN_MIN else None)
    shown = []
    for o in outages:
        e = city["open"][o["lift"]]
        item = {k: v for k, v in o.items() if v}
        if not o["since"]:
            item["seen"] = e["start"]  # out since at least then
        if rows and not o["planned"] and (o["since"] or e["seen_start"]):
            start = when(o["since"] or e["start"])
            item["odds"] = odds(rows, local_hour(start, tz), (now - start).total_seconds() / 60)
            if item["odds"] and "asked" not in e:  # only the first odds count, so we cannot improve them later
                e["asked"] = text(now)
                city["forecasts"].append({"lift": o["lift"], "station": o["station"], "at": e["asked"], "back": item["odds"]["back"]})
        shown.append(item)
    result = {"outages": sorted(shown, key=lambda o: (o["station"], o["lift"])), "recorded": finished, "began": city["began"],
              "basis": "history" if history else "recording" if rows else None}
    return {**result, "score": {**city["score"], "waiting": len(city["forecasts"]), "lost": city.get("lost", 0)}} if rows else result


def run(state, fetcher, now, histories):
    """One round over every city. A feed that fails keeps its last good answer, with that answer's age."""
    def ask(c):
        try:
            return c[4](fetcher(c[5]), now)
        except Exception as e:  # the network, or a reply we cannot read: this city only
            return repr(e)[:200]

    with ThreadPoolExecutor(len(cities.CITIES)) as pool:
        answers = list(pool.map(ask, cities.CITIES))
    for (cid, name, country, tz, *_), answer in zip(cities.CITIES, answers):
        city = state.setdefault(cid, {})
        if isinstance(answer, str):
            city["error"] = answer
            continue
        outages, lifts = answer
        follow(city, outages, now)
        mark(city, now)
        city.pop("error", None)
        city["shown"] = {"id": cid, "name": name, "country": country, "tz": tz, "checked_at": text(now), "lifts": lifts,
                         **publish(city, outages, tz, histories.get(cid), now)}
    return {"checked_at": text(now), "horizons": HORIZONS, "needs": OWN_MIN,
            "cities": [{**state[c[0]]["shown"], "ok": "error" not in state[c[0]]} for c in cities.CITIES if "shown" in state[c[0]]]}


def fetch(url, timeout=20):
    req = urllib.request.Request(url, headers={"User-Agent": "lift-odds-recorder", "Accept": "application/json, text/plain"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def load_packaged():
    """Boston's year of history and the names of French stations (both from scripts/build_cities.py)."""
    read = lambda name: json.loads((HERE / name).read_text(encoding="utf-8"))
    cities.france.names = read("french_stations.json")
    return {"boston": read("boston_year.json")["rows"]}


KEY = "cities/recording.json"


def handler(event, context):
    import boto3  # available in the Lambda runtime

    s3, bucket = boto3.client("s3"), os.environ["BUCKET"]
    try:
        state = json.loads(s3.get_object(Bucket=bucket, Key=KEY)["Body"].read())
    except s3.exceptions.NoSuchKey:  # only a truly missing file means "first run"; any other error stops here
        state = {}
    public = run(state, fetch, datetime.now(timezone.utc), load_packaged())
    for key, body, cache in ((KEY, state, "no-store"), ("public/cities.json", public, "public, max-age=300")):
        s3.put_object(Bucket=bucket, Key=key, Body=json.dumps(body, separators=(",", ":"), ensure_ascii=False).encode(),
                      ContentType="application/json", CacheControl=cache)
    failed = {k: v["error"] for k, v in state.items() if "error" in v}
    print(json.dumps({"failed": failed, "out": {c["id"]: len(c["outages"]) for c in public["cities"]}}))
    if len(failed) > len(cities.CITIES) / 2:
        raise RuntimeError(f"most feeds failed: {failed}")  # makes the Errors alarm fire
    return {"ok": len(cities.CITIES) - len(failed)}
