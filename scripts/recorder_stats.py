"""Count recorder heartbeats to check the Phase 1 "done when": >= 99% of checks saved in 24 hours.

Usage: python scripts/recorder_stats.py <bucket> [hours=24]
Needs AWS credentials with s3:ListBucket and s3:GetObject on beats/.
"""
import collections
import json
import sys
from datetime import datetime, timedelta, timezone

import boto3


def beat_keys(s3, bucket, start, end):
    day = start.date()
    while day <= end.date():
        prefix = f"beats/{day:%Y/%m/%d}/"
        for page in s3.get_paginator("list_objects_v2").paginate(Bucket=bucket, Prefix=prefix):
            for obj in page.get("Contents", []):
                stamp = obj["Key"].rsplit("/", 1)[1].removesuffix(".json")
                at = datetime.strptime(stamp, "%Y-%m-%dT%H-%M-%SZ").replace(tzinfo=timezone.utc)
                if start <= at < end:
                    yield at, obj["Key"]
        day += timedelta(days=1)


def main(bucket, hours=24):
    s3 = boto3.client("s3")
    end = datetime.now(timezone.utc).replace(second=0, microsecond=0)
    start = end - timedelta(hours=hours)
    beats = sorted(beat_keys(s3, bucket, start, end))
    expected = hours * 60
    minutes_with_beat = {at.replace(second=0) for at, _ in beats}
    kinds = collections.Counter()
    for _, key in beats:
        beat = json.loads(s3.get_object(Bucket=bucket, Key=key)["Body"].read())
        kinds["ok" if beat.get("ok") else beat.get("error_kind", "UNKNOWN")] += 1
    gaps, prev = [], start
    for at, _ in beats:
        if (at - prev) > timedelta(minutes=10):
            gaps.append((prev.isoformat(), at.isoformat()))
        prev = at
    print(f"window: {start:%Y-%m-%d %H:%M} to {end:%Y-%m-%d %H:%M} UTC ({hours} h)")
    print(f"beats: {len(beats)} of {expected} expected minutes; minutes covered: {len(minutes_with_beat)}")
    print(f"good checks: {kinds['ok']} ({kinds['ok'] / expected:.2%} of expected)")
    print("failures by kind:", {k: v for k, v in kinds.items() if k != "ok"} or "none")
    print("gaps over 10 minutes:", gaps or "none")
    print("PASS" if kinds["ok"] / expected >= 0.99 else "NOT YET: below 99%")


if __name__ == "__main__":
    main(sys.argv[1], int(sys.argv[2]) if len(sys.argv) > 2 else 24)
