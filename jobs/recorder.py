"""Recorder Lambda: save the full MTA outage feed once a minute.

Writes, per run:
  raw/YYYY/MM/DD/<stamp>.json.gz   every different body received (even unparseable), never edited
  beats/YYYY/MM/DD/<stamp>.json    one heartbeat per run, ok or not, naming the raw file it saw
  public/live.json                 current step-free lift outages (only after a good check)
  public/status.json               last run result, so the app can tell "feed failing"

Raises at the end of a failed run so the CloudWatch Errors alarm fires.
"""
import gzip
import hashlib
import json
import os
import urllib.request
from datetime import datetime, timedelta, timezone

from feed import FEED_URL, FeedError, decode, is_current, is_step_free_lift, parse_time, to_utc_iso

UPCOMING_DAYS = 31


def fetch(url=FEED_URL, timeout=20):
    req = urllib.request.Request(url, headers={"User-Agent": "lift-odds-recorder"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.status, r.read()


def build_live(rows, checked_at):
    """The small public file the app needs to answer a rider without a server."""
    now_ny = checked_at
    out, upcoming = [], []
    for r in rows:
        if not is_step_free_lift(r):
            continue
        item = {
            "lift": r["equipment"],
            "station": r["station"],
            "lines": r["trainno"],
            "serving": r["serving"],
            "reason": r["reason"],
            "since": to_utc_iso(r["outagedate"]),
            "promised": to_utc_iso(r["estimatedreturntoservice"]),
        }
        if is_current(r):
            out.append(item)
        else:
            start = parse_time(r["outagedate"])
            if start and start - now_ny <= timedelta(days=UPCOMING_DAYS):
                upcoming.append(item)
    key = lambda i: (i["station"], i["lift"], i["since"] or "")
    return {
        "checked_at": checked_at.astimezone(timezone.utc).isoformat().replace("+00:00", "Z"),
        "source": "MTA elevator and escalator outage feed (not affiliated with the MTA)",
        "out_now": sorted(out, key=key),
        "planned": sorted(upcoming, key=key),
    }


def run(s3, bucket, now=None, fetcher=fetch, last=None):
    """One check. `last` remembers the previous body between runs: the feed is usually unchanged, and
    its heartbeat then names the file already saved, so we do not pay to store the same bytes again."""
    last = {} if last is None else last
    now = now or datetime.now(timezone.utc)
    stamp = now.strftime("%Y-%m-%dT%H-%M-%SZ")
    day = now.strftime("%Y/%m/%d")
    beat = {"at": stamp, "ok": False}
    try:
        try:
            status, raw = fetcher()
        except Exception as e:  # network, timeout, HTTP error status
            raise FeedError("HTTP_ERROR", repr(e)[:200])
        beat["http"] = status
        beat["bytes"] = len(raw)
        beat["sha256"] = hashlib.sha256(raw).hexdigest()
        if last.get("sha256") != beat["sha256"]:
            key = f"raw/{day}/{stamp}.json.gz"
            s3.put_object(Bucket=bucket, Key=key, Body=gzip.compress(raw),
                          ContentType="application/json", ContentEncoding="gzip")
            last.update(sha256=beat["sha256"], key=key)
        beat["key"] = last["key"]
        rows = decode(raw)
        beat.update(ok=True, rows=len(rows))
        live = build_live(rows, now)
        beat["out_now"] = len(live["out_now"])
        s3.put_object(Bucket=bucket, Key="public/live.json",
                      Body=json.dumps(live, separators=(",", ":")).encode(),
                      ContentType="application/json", CacheControl="public, max-age=30")
    except FeedError as e:
        beat["error_kind"] = e.kind
        beat["error"] = str(e)[:300]
    s3.put_object(Bucket=bucket, Key=f"beats/{day}/{stamp}.json",
                  Body=json.dumps(beat).encode(), ContentType="application/json")
    s3.put_object(Bucket=bucket, Key="public/status.json",
                  Body=json.dumps({k: beat.get(k) for k in ("at", "ok", "error_kind", "out_now")}).encode(),
                  ContentType="application/json", CacheControl="public, max-age=30")
    return beat


_LAST = {}  # lives as long as this copy of the Lambda does; a new copy just saves the body once more


def handler(event, context):
    import boto3  # available in the Lambda runtime

    url = os.environ.get("FEED_URL", FEED_URL)  # override only to test the alarm
    beat = run(boto3.client("s3"), os.environ["BUCKET"], fetcher=lambda: fetch(url), last=_LAST)
    if not beat["ok"]:
        raise RuntimeError(beat.get("error", "check failed"))  # makes the Errors alarm fire
    return beat
