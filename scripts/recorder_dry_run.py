"""Run the recorder once against the live MTA feed with an in-memory bucket. No AWS needed.

Usage: python scripts/recorder_dry_run.py
"""
import json
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "jobs"))
import recorder  # noqa: E402


class MemoryS3:
    def __init__(self):
        self.objects = {}

    def put_object(self, Bucket, Key, Body, **kw):
        self.objects[Key] = Body


s3 = MemoryS3()
beat = recorder.run(s3, "dry-run")
print("beat:", json.dumps(beat))
if beat["ok"]:
    live = json.loads(s3.objects["public/live.json"])
    print("live.json bytes:", len(s3.objects["public/live.json"]),
          "| out now:", len(live["out_now"]), "| planned in next 31 days:", len(live["planned"]))
    if live["out_now"]:
        print("first out-now item:", json.dumps(live["out_now"][0]))
print("objects written:", sorted(s3.objects))
