import pathlib
import sys
import unittest
from datetime import datetime, timedelta, timezone

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "jobs"))
from build_odds import build  # noqa: E402

NOW = datetime(2027, 1, 10, 12, 0, tzinfo=timezone.utc)


def outage(i, minutes, reason="Repair", ended=True, promised_h=1.0, seen=True):
    start = NOW - timedelta(days=5, minutes=i)
    o = {"lift": f"EL{100 + i}", "start": start, "first_seen": start, "reason": reason,
         "seen_from_start": seen, "end_certain": True,
         "promises": [(start, start + timedelta(hours=promised_h))]}
    if ended:
        o["returned_at"] = start + timedelta(minutes=minutes)
    return o


class BuildOddsTests(unittest.TestCase):
    def test_groups_curves_and_traceability(self):
        finished = [outage(i, 30 + i) for i in range(12)]
        still = [outage(50, 0, ended=False)]
        out, recs = build(finished, still, now=NOW)
        g = out["groups"]["Repair|under 2 h"]
        self.assertEqual(g["n"], 13)
        self.assertIn("curve", g)
        self.assertEqual(len(g["ids"]), 13)  # every number traceable to outage IDs
        self.assertEqual(out["counts"]["still_open"], 1)

    def test_small_group_has_no_curve(self):
        out, _ = build([outage(i, 30) for i in range(3)], [], now=NOW)
        self.assertNotIn("curve", out["groups"]["all"])

    def test_planned_work_excluded_from_repair_odds(self):
        out, _ = build([outage(i, 30, reason="Planned Work") for i in range(12)], [], now=NOW)
        self.assertEqual(out["counts"]["usable"], 0)
        self.assertEqual(out["counts"]["excluded"]["planned_work"], 12)

    def test_promise_stats(self):
        # promised 60 min: 6 back in 30 (on time), 6 back in 90 (late)
        out, _ = build([outage(i, 30) for i in range(6)] + [outage(10 + i, 90) for i in range(6)], [], now=NOW)
        self.assertEqual(out["promises"]["n"], 12)
        self.assertEqual(out["promises"]["back_by_first_promise"], 6)
        self.assertEqual(out["promises"]["share"], 0.5)


if __name__ == "__main__":
    unittest.main()
