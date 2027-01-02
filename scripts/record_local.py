"""Run the recorder on this computer, once a minute, until the AWS recorder takes over.

The feed only shows the present, so every unrecorded hour is lost for good. This uses the same
recorder.run() as the Lambda and writes the same layout (raw/, beats/, public/) to a folder, so
the result can be copied into the S3 bucket later:

    python scripts/record_local.py [folder] [hours]
    aws s3 sync data/recording/raw   s3://<DataBucketName>/raw
    aws s3 sync data/recording/beats s3://<DataBucketName>/beats

Stop it with Ctrl+C. A minute the computer sleeps through is a gap, and the stitcher treats it so.
"""
import sys
import time
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "jobs"))

import recorder  # noqa: E402
from feed import FEED_URL  # noqa: E402


class FolderS3:
    """The one S3 call the recorder makes, writing to a folder instead."""

    def __init__(self, root):
        self.root = Path(root)

    def put_object(self, Bucket, Key, Body, **_):
        path = self.root / Key
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_suffix(path.suffix + ".tmp")
        tmp.write_bytes(Body)
        tmp.replace(path)


def fetch():
    req = urllib.request.Request(FEED_URL, headers={"User-Agent": "Mozilla/5.0 (compatible; transit-data-research)"})
    with urllib.request.urlopen(req, timeout=20) as r:
        return r.status, r.read()


def main():
    folder = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "data" / "recording"
    hours = float(sys.argv[2]) if len(sys.argv) > 2 else 24 * 14
    s3, stop = FolderS3(folder), time.time() + hours * 3600
    print(f"recording to {folder} for up to {hours:g} hours", flush=True)
    good = failed = 0
    last = {}
    while time.time() < stop:
        beat = recorder.run(s3, "local", now=datetime.now(timezone.utc), fetcher=fetch, last=last)
        good, failed = good + beat["ok"], failed + (not beat["ok"])
        if not beat["ok"] or good % 60 == 1:
            print(beat["at"], "ok" if beat["ok"] else beat.get("error"), f"good={good} failed={failed}", flush=True)
        time.sleep(60 - time.time() % 60)


if __name__ == "__main__":
    main()
