import gzip
import json
import pathlib
import sys
import unittest
from datetime import datetime, timezone

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "jobs"))

import recorder  # noqa: E402
from feed import FeedError, decode  # noqa: E402

SAMPLE = (ROOT / "tests" / "fixtures" / "nyct_ene_sample.json").read_bytes()
NOW = datetime(2027, 1, 10, 14, 0, 30, tzinfo=timezone.utc)  # 9:00:30 AM in New York


class FakeS3:
    def __init__(self):
        self.objects = {}

    def put_object(self, Bucket, Key, Body, **kw):
        self.objects[Key] = Body


def ok_fetch():
    return 200, SAMPLE


class RecorderTests(unittest.TestCase):
    def test_good_check_saves_raw_beat_live_and_status(self):
        s3 = FakeS3()
        beat = recorder.run(s3, "b", now=NOW, fetcher=ok_fetch)
        self.assertTrue(beat["ok"])
        raw_key = "raw/2027/01/10/2027-01-10T14-00-30Z.json.gz"
        self.assertEqual(gzip.decompress(s3.objects[raw_key]), SAMPLE)
        self.assertIn("beats/2027/01/10/2027-01-10T14-00-30Z.json", s3.objects)
        live = json.loads(s3.objects["public/live.json"])
        self.assertEqual(live["checked_at"], "2027-01-10T14:00:30Z")
        for item in live["out_now"] + live["planned"]:
            self.assertTrue(item["lift"].startswith("EL"))  # escalators and non-step-free dropped
        self.assertTrue(json.loads(s3.objects["public/status.json"])["ok"])

    def test_unchanged_feed_is_stored_once_but_every_check_leaves_a_beat(self):
        s3, last = FakeS3(), {}
        later = datetime(2027, 1, 10, 14, 1, 30, tzinfo=timezone.utc)
        first = recorder.run(s3, "b", now=NOW, fetcher=ok_fetch, last=last)
        second = recorder.run(s3, "b", now=later, fetcher=ok_fetch, last=last)
        self.assertEqual(second["key"], first["key"])
        self.assertEqual(sum(k.startswith("raw/") for k in s3.objects), 1)
        self.assertEqual(sum(k.startswith("beats/") for k in s3.objects), 2)
        self.assertEqual(json.loads(s3.objects["public/live.json"])["checked_at"], "2027-01-10T14:01:30Z")
        recorder.run(s3, "b", now=later, fetcher=lambda: (200, SAMPLE + b" "), last=last)
        self.assertEqual(sum(k.startswith("raw/") for k in s3.objects), 2)  # any change is saved

    def test_empty_feed_is_a_failure_not_all_lifts_working(self):
        s3 = FakeS3()
        beat = recorder.run(s3, "b", now=NOW, fetcher=lambda: (200, b"[]"))
        self.assertFalse(beat["ok"])
        self.assertEqual(beat["error_kind"], "EMPTY")
        self.assertNotIn("public/live.json", s3.objects)  # last good live file stays, and ages
        self.assertIn("raw/2027/01/10/2027-01-10T14-00-30Z.json.gz", s3.objects)  # evidence kept

    def test_network_failure_still_writes_a_beat(self):
        def boom():
            raise TimeoutError("timed out")
        s3 = FakeS3()
        beat = recorder.run(s3, "b", now=NOW, fetcher=boom)
        self.assertEqual(beat["error_kind"], "HTTP_ERROR")
        self.assertIn("beats/2027/01/10/2027-01-10T14-00-30Z.json", s3.objects)
        self.assertFalse(json.loads(s3.objects["public/status.json"])["ok"])

    def test_html_error_page_is_non_json(self):
        beat = recorder.run(FakeS3(), "b", now=NOW, fetcher=lambda: (200, b"<html>503</html>"))
        self.assertEqual(beat["error_kind"], "NON_JSON")

    def test_renamed_field_is_schema_drift(self):
        rows = json.loads(SAMPLE)
        rows[0]["estimatedReturn"] = rows[0].pop("estimatedreturntoservice")
        with self.assertRaises(FeedError) as cm:
            decode(json.dumps(rows).encode())
        self.assertEqual(cm.exception.kind, "SCHEMA_DRIFT")

    def test_handler_raises_on_failure_so_alarm_fires(self):
        orig = recorder.run
        recorder.run = lambda s3, bucket, fetcher=None, last=None: {"ok": False, "error": "EMPTY"}
        try:
            import types
            sys.modules["boto3"] = types.SimpleNamespace(client=lambda name: None)
            recorder.os.environ["BUCKET"] = "b"
            with self.assertRaises(RuntimeError):
                recorder.handler({}, None)
        finally:
            recorder.run = orig
            sys.modules.pop("boto3", None)


if __name__ == "__main__":
    unittest.main()
