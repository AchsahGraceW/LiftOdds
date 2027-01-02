"""Settle job Lambda: every 3 hours, turn raw snapshots into outages, odds and scores.

Order (build plan Phase 6):
  1. Read the heartbeats and snapshots that are new since the last run.
  2. Stitch them into outages.
  3. Rebuild the odds.
  4. Make forecasts for new outages and score finished ones.
  5. Write to Postgres (optional: if it fails, keep going).
  6. Publish odds.json, history.json and scorecard.json to S3.
Step 6 always runs, even if step 5 fails, so the app keeps answering when Postgres is paused.

Forecasts are also written to S3 under forecasts/<made_at>/<id>.json the first time they are
made and never overwritten. `made_at` is the moment the forecast is for and `written_at` is when this job
saved it, up to 3 hours later (longer for recordings copied in from a PC).
"""
import gzip
import json
import os
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

from build_odds import build, outage_id
from feed import FeedError, decode, is_current, is_step_free_lift
from model import MODEL_VERSION, PLANNED_REASONS, load_baseline
from scorecard import make_forecasts, score, summarise
from stitch import stitch

PUBLIC = "public/"


def _iso(t):
    return t.astimezone(timezone.utc).isoformat().replace("+00:00", "Z") if t else None


STATE = "state/polls.json.gz"
KEEP = ("equipment", "equipmenttype", "ADA", "outagedate", "estimatedreturntoservice", "reason", "isupcomingoutage")


def _slim(raw):
    """What the stitcher needs from one snapshot: the step-free lifts that are out now."""
    try:
        rows = decode(gzip.decompress(raw))
    except (FeedError, OSError, EOFError):
        return None
    return [{k: r.get(k) for k in KEEP} for r in rows if is_step_free_lift(r) and is_current(r)]


def load_polls(store):
    """Every check so far, as (time, rows or None), and counts of them. Returns (polls, stats).

    Each heartbeat and snapshot is read from S3 once, ever. What matters from it is then kept in one
    small file, or the job would read the whole recording again every 3 hours: slower and dearer each
    day. The raw files stay the source of truth. Delete the state file and the next run rebuilds it,
    which is also what to do after adding older heartbeats by hand.
    """
    state = {"through": "", "bodies": [], "polls": []}
    if STATE in store.list("state/"):
        try:
            state = json.loads(gzip.decompress(store.get(STATE)))
        except (OSError, EOFError, ValueError):
            pass  # damaged: rebuild it from the raw files
    bodies, polls = state["bodies"], state["polls"]  # a poll is [stamp, index into bodies or None, error]

    new = list(store.list("beats/", after=state["through"]))
    with ThreadPoolExecutor(8) as pool:
        beats = [json.loads(b) for b in pool.map(store.get, new)]
        keys = sorted({b["key"] for b in beats if b.get("ok") and b.get("key")})
        seen = dict(zip(keys, pool.map(lambda k: _slim(store.get(k)), keys)))
    index = {json.dumps(b): i for i, b in enumerate(bodies)}
    for beat in beats:
        rows = seen.get(beat.get("key")) if beat.get("ok") else None
        if rows is None:
            polls.append([beat["at"], None, beat.get("error_kind", "UNREADABLE")])
            continue
        text = json.dumps(rows)
        if text not in index:
            index[text] = len(bodies)
            bodies.append(rows)
        polls.append([beat["at"], index[text], None])
    polls.sort(key=lambda p: p[0])
    if new:
        state["through"] = new[-1]
        store.put(STATE, gzip.compress(json.dumps(state, separators=(",", ":")).encode()))

    failed = Counter(kind for _, i, kind in polls if i is None)
    stats = {"beats": len(polls), "good": len(polls) - failed.total(), "failed": failed.total(), "failed_kinds": dict(failed)}
    out = [(datetime.strptime(at, "%Y-%m-%dT%H-%M-%SZ").replace(tzinfo=timezone.utc), None if i is None else bodies[i]) for at, i, _ in polls]
    if out:
        stats["first"], stats["last"] = _iso(out[0][0]), _iso(out[-1][0])
        stats["hours"] = round((out[-1][0] - out[0][0]).total_seconds() / 3600, 1)
    return out, stats


def forecast_key(f):
    return f"{outage_id(f['outage'])}|{f['horizon_label']}|{f['model_version']}"


def run(store, db=None, now=None, log=print, baseline=()):
    now = now or datetime.now(timezone.utc)
    polls, stats = load_polls(store)
    finished, still_open = stitch(polls)
    everything = finished + still_open
    odds, records = build(finished, still_open, now=now)
    odds["recording"] = stats

    # Forecasts: made once, from earlier outages only, then frozen in S3.
    existing = {k.rsplit("/", 1)[1][:-5] for k in store.list("forecasts/")}
    forecasts = []
    for o in everything:
        if not o["seen_from_start"] or o["reason"] in PLANNED_REASONS:
            continue  # we never saw its first promise, or it is scheduled work
        for f in make_forecasts(o, everything, MODEL_VERSION, baseline):
            fid = forecast_key(f)
            f["id"] = fid
            forecasts.append(f)
            name = fid.replace("|", "_")
            if name not in existing:  # asking S3 again for each old forecast would cost a write every time
                body = {"id": fid, "outage": outage_id(o), "made_at": _iso(f["made_at"]),
                        "horizon": f["horizon_label"], "horizon_min": f["horizon_min"],
                        "chances": f["chances"], "sample_size": f["sample_size"], "group": f["group"],
                        "model_version": f["model_version"], "written_at": _iso(now)}
                store.put_new(f"forecasts/{f['made_at']:%Y/%m/%d}/{name}.json", json.dumps(body))
    scored = []
    for f in forecasts:
        r = score(f, f["outage"], now)
        if r:
            scored.append((f, r))
    card = summarise(scored)
    card.update(model_version=MODEL_VERSION, built_at=_iso(now), recording=stats,
                excluded=odds["counts"]["excluded"],
                last20=[{"id": f["id"], "made_at": _iso(f["made_at"]), "horizon": f["horizon_label"],
                         "said": f["chances"].get("liftodds"), "sign": f["chances"].get("sign"),
                         "happened": r.get("liftodds", next(iter(r.values())))[0]}
                        for f, r in sorted(scored, key=lambda x: x[0]["made_at"])[-20:]])

    db_ok, db_error = None, None
    if db is not None:
        try:
            db.write(records, forecasts, scored)
            db_ok = True
        except Exception as e:  # Postgres paused or unreachable: publish anyway
            db_ok, db_error = False, repr(e)[:300]
            log(json.dumps({"db_write": "failed", "error": db_error}))

    history = {"built_at": _iso(now), "outages": records}
    for name, doc, age in (("odds.json", odds, 300), ("history.json", history, 300), ("scorecard.json", card, 300)):
        store.put(PUBLIC + name, json.dumps(doc, separators=(",", ":"), default=str), cache_seconds=age)
    summary = {"polls": len(polls), "finished": len(finished), "open": len(still_open),
               "forecasts": len(forecasts), "scored": len(scored), "db_ok": db_ok, "db_error": db_error}
    log(json.dumps(summary))
    return summary


class S3Store:
    """The subset of S3 the job needs, so tests can swap in an in-memory store."""

    def __init__(self, s3, bucket):
        self.s3, self.bucket = s3, bucket

    def list(self, prefix, after=""):
        for page in self.s3.get_paginator("list_objects_v2").paginate(Bucket=self.bucket, Prefix=prefix, StartAfter=after):
            for obj in page.get("Contents", []):
                yield obj["Key"]

    def get(self, key):
        return self.s3.get_object(Bucket=self.bucket, Key=key)["Body"].read()

    def put(self, key, body, cache_seconds=60):
        self.s3.put_object(Bucket=self.bucket, Key=key, Body=body if isinstance(body, bytes) else body.encode(),
                           ContentType="application/json", CacheControl=f"public, max-age={cache_seconds}")

    def put_new(self, key, body):
        """Write only if the key does not exist yet: a forecast is never overwritten."""
        try:
            self.s3.put_object(Bucket=self.bucket, Key=key, Body=body.encode(),
                               ContentType="application/json", IfNoneMatch="*")
        except self.s3.exceptions.ClientError as e:
            if e.response.get("Error", {}).get("Code") not in ("PreconditionFailed", "412"):
                raise


def handler(event, context):
    import boto3

    store = S3Store(boto3.client("s3"), os.environ["BUCKET"])
    db = None
    if os.environ.get("AMPLIFY_BACKEND_URL"):
        from db import BackendWriter
        db = BackendWriter(os.environ["AMPLIFY_BACKEND_URL"], os.environ.get("AWS_REGION", "us-east-1"))
    return run(store, db, baseline=load_baseline())
