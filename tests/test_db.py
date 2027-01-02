"""The database writer: what it sends, and that AWS will accept the signature on it."""
import json
import sys
import unittest
from datetime import datetime, timezone
from pathlib import Path
from unittest import mock
from urllib.parse import parse_qsl, quote, urlsplit

sys.path.insert(0, str(Path(__file__).parents[1] / "jobs"))

try:
    import boto3
except ImportError:
    boto3 = None

AT = datetime(2027, 1, 2, 8, 0, tzinfo=timezone.utc)
RECORD = {"id": "EL1@x", "lift": "EL1", "start": AT.isoformat(), "returned_at": None, "reason": "Repair",
          "end_certain": True, "seen_from_start": True, "promises": [[AT.isoformat(), None]]}
FORECAST = {"id": "EL1@x|1h|m", "made_at": AT, "horizon_min": 60, "horizon_label": "1h", "sample_size": 50,
            "model_version": "m", "chances": {"liftodds": 0.4}}


@unittest.skipUnless(boto3, "boto3 is not installed")
class Writer(unittest.TestCase):
    def setUp(self):
        from db import BackendWriter

        sent = self.sent = []

        def urlopen(request, timeout):
            sent.append(request)
            return mock.MagicMock()

        session = boto3.Session(aws_access_key_id="test", aws_secret_access_key="test", region_name="us-east-1")
        with mock.patch("urllib.request.urlopen", urlopen):
            BackendWriter("https://backend.test/", "us-east-1", session).write(
                [RECORD], [FORECAST], [(FORECAST, {"liftodds": (True, 0.36)})])

    def test_every_table_is_written_in_an_order_its_links_allow(self):
        tables = [urlsplit(r.full_url).path.rsplit("/", 1)[1] for r in self.sent]
        self.assertEqual(tables, ["lifts", "outages", "promises", "forecasts", "scores"])
        self.assertEqual(json.loads(self.sent[3].data)[0]["chance"], 0.4)

    def test_addresses_are_encoded_the_way_aws_checks_signatures(self):
        for r in self.sent:
            query = urlsplit(r.full_url).query
            strict = "&".join(f"{quote(k, safe='-_.~')}={quote(v, safe='-_.~')}" for k, v in parse_qsl(query))
            self.assertEqual(query, strict)
            self.assertIn("/us-east-1/amplifygen3/aws4_request", r.get_header("Authorization"))

    def test_a_saved_forecast_is_never_replaced(self):
        prefer = {urlsplit(r.full_url).path.rsplit("/", 1)[1]: r.get_header("Prefer") for r in self.sent}
        self.assertIn("ignore-duplicates", prefer["forecasts"])


if __name__ == "__main__":
    unittest.main()
