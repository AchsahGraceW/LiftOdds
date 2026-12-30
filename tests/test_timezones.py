"""Time zone checks from the build plan, Phase 10."""
import pathlib
import sys
import unittest
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "jobs"))
from feed import parse_time, to_utc_iso  # noqa: E402


class TimeZoneTests(unittest.TestCase):
    def test_9am_new_york_in_january_is_1400_utc_and_730pm_india(self):
        t = parse_time("01/05/2027 09:00:00 AM")
        self.assertEqual(t.astimezone(timezone.utc).hour, 14)
        india = t.astimezone(ZoneInfo("Asia/Kolkata"))
        self.assertEqual((india.hour, india.minute), (19, 30))

    def test_summer_time(self):
        # July: New York is UTC-4.
        self.assertEqual(to_utc_iso("07/04/2027 09:00:00 AM"), "2027-07-04T13:00:00Z")

    def test_midnight_and_noon(self):
        self.assertEqual(to_utc_iso("01/05/2027 12:00:00 AM"), "2027-01-05T05:00:00Z")
        self.assertEqual(to_utc_iso("01/05/2027 12:00:00 PM"), "2027-01-05T17:00:00Z")

    def test_month_and_year_end(self):
        self.assertEqual(to_utc_iso("12/31/2026 11:30:00 PM"), "2027-01-01T04:30:00Z")
        self.assertEqual(to_utc_iso("01/31/2027 11:59:59 PM"), "2027-02-01T04:59:59Z")

    def test_empty_time_is_none(self):
        self.assertIsNone(parse_time(""))
        self.assertIsNone(to_utc_iso(None))

    def test_clocks_change_day(self):
        # 14 Mar 2027, 2:30 AM does not exist in New York; zoneinfo resolves it without crashing.
        t = parse_time("03/14/2027 01:30:00 AM")
        self.assertEqual(t.astimezone(timezone.utc), datetime(2027, 3, 14, 6, 30, tzinfo=timezone.utc))


if __name__ == "__main__":
    unittest.main()
