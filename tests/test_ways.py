"""Counting how often the way round riders were given needed a lift that was out (scripts/build_cities.py)."""
import pathlib
import sys
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

import build_cities  # noqa: E402

H = 3600
DAY = 24 * H


def alert(lift, start, closed, *versions, end=None):
    """versions: (when it was written, message). One row per version, as in the operator's file."""
    return [{"created": start, "last": at, "closed": closed, "start": start, "end": end, "lift": lift, "text": text}
            for at, text in versions or [(start, None)]]


def count(*alerts, lo=0, hi=10 * DAY):
    got = build_cities.ways_round(dict(enumerate(alerts)), 10 * DAY, lo, hi)
    return got["needed_another_lift"], got["that_lift_was_out"], got["hours"]


class WaysRound(unittest.TestCase):
    def test_counts_the_time_both_lifts_were_out(self):
        a = alert("10", 1 * H, 9 * H, (1 * H, "Use Elevator 20."))
        self.assertEqual(count(a), (1, 0, 0))
        self.assertEqual(count(a, alert("20", 5 * H, 30 * H)), (1, 1, 4))
        self.assertEqual(count(a, alert("20", 9 * H, 30 * H)), (1, 0, 0))  # one ended as the other began
        self.assertEqual(count(a, alert("20", 9 * H - 600, 30 * H)), (1, 0, 0))  # ten minutes is not counted

    def test_any_one_will_do_fails_only_when_all_are_out(self):
        a = alert("10", 1 * H, 9 * H, (1 * H, "Use Elevators 20 or 30."))
        self.assertEqual(count(a, alert("20", 2 * H, 8 * H))[1], 0)
        self.assertEqual(count(a, alert("20", 2 * H, 8 * H), alert("30", 6 * H, 20 * H)), (1, 1, 2))

    def test_only_the_message_riders_saw_at_that_moment_counts(self):
        fixed = alert("10", 1 * H, 9 * H, (1 * H, "Use Elevator 20."), (5 * H, "Use Elevator 30."))
        self.assertEqual(count(fixed, alert("20", 5 * H, 20 * H)), (1, 0, 0))
        self.assertEqual(count(fixed, alert("20", 3 * H, 20 * H)), (1, 1, 2))

    def test_planned_work_counts_only_while_it_is_on(self):
        a = alert("10", 1 * H, 9 * H, (1 * H, "Use Elevator 20."))
        self.assertEqual(count(a, alert("20", 2 * H, 200 * H, end=4 * H)), (1, 1, 2))

    def test_only_the_year_asked_for(self):
        a = alert("10", 1 * H, 9 * H, (1 * H, "Use Elevator 20."))
        self.assertEqual(count(a, alert("20", 2 * H, 8 * H), lo=7 * H), (1, 1, 1))
        self.assertEqual(count(a, alert("20", 2 * H, 8 * H), lo=10 * H), (0, 0, 0))


if __name__ == "__main__":
    unittest.main()
