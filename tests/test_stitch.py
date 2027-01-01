import pathlib
import sys
import unittest
from datetime import datetime, timedelta, timezone

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "jobs"))
from stitch import promise_errors, stitch  # noqa: E402

T0 = datetime(2027, 1, 5, 14, 0, tzinfo=timezone.utc)  # 9:00 AM New York


def row(lift="EL100", start="01/05/2027 08:30:00 AM", eta="01/05/2027 02:00:00 PM",
        reason="Repair", upcoming="N", kind="EL", ada="Y"):
    return {"equipment": lift, "equipmenttype": kind, "ADA": ada, "outagedate": start,
            "estimatedreturntoservice": eta, "reason": reason, "isupcomingoutage": upcoming,
            "ismaintenanceoutage": "N", "station": "S", "serving": "", "trainno": "1", "borough": ""}


OTHER = row(lift="EL999", start="01/01/2027 08:00:00 AM", eta="01/31/2027 05:00:00 PM", reason="Capital Replacement")


def minute(i):
    return T0 + timedelta(minutes=i)


class StitchTests(unittest.TestCase):
    def test_simple_outage_closes_after_two_misses(self):
        polls = [(minute(0), [OTHER]), (minute(1), [OTHER, row()]), (minute(2), [OTHER, row()]),
                 (minute(3), [OTHER]), (minute(4), [OTHER])]
        done, open_ = stitch(polls)
        self.assertEqual(len(done), 1)
        o = done[0]
        self.assertEqual(o["returned_at"], minute(3))
        self.assertTrue(o["seen_from_start"])
        self.assertTrue(o["end_certain"])

    def test_one_minute_flicker_is_not_a_repair(self):
        polls = [(minute(0), [OTHER]), (minute(1), [OTHER, row()]), (minute(2), [OTHER]),
                 (minute(3), [OTHER, row()]), (minute(4), [OTHER, row()])]
        done, open_ = stitch(polls)
        self.assertEqual(done, [])
        self.assertEqual([o["lift"] for o in open_ if o["lift"] == "EL100"], ["EL100"])

    def test_failed_poll_proves_nothing(self):
        polls = [(minute(0), [OTHER]), (minute(1), [OTHER, row()]), (minute(2), None),
                 (minute(3), None), (minute(4), [OTHER, row()])]
        done, _ = stitch(polls)
        self.assertEqual(done, [])

    def test_changed_promise_keeps_every_version(self):
        polls = [(minute(0), [OTHER]), (minute(1), [OTHER, row(eta="01/05/2027 02:00:00 PM")]),
                 (minute(2), [OTHER, row(eta="01/05/2027 06:00:00 PM")]), (minute(3), [OTHER]), (minute(4), [OTHER])]
        done, _ = stitch(polls)
        self.assertEqual(len(done[0]["promises"]), 2)

    def test_planned_and_escalator_rows_ignored(self):
        polls = [(minute(0), [OTHER, row(lift="EL5", upcoming="Y"), row(lift="ES1", kind="ES", ada="N")])]
        _, open_ = stitch(polls)
        self.assertEqual(sorted(o["lift"] for o in open_), ["EL999"])

    def test_open_at_first_check_marked(self):
        _, open_ = stitch([(minute(0), [OTHER])])
        self.assertFalse(open_[0]["seen_from_start"])

    def test_gap_marks_end_uncertain(self):
        polls = [(minute(0), [OTHER]), (minute(1), [OTHER, row()]), (minute(30), [OTHER]), (minute(31), [OTHER])]
        done, _ = stitch(polls)
        self.assertFalse(done[0]["end_certain"])

    def test_first_seen_after_a_gap_is_not_seen_from_start(self):
        # It may have gone out, and had its promise changed, while we were not looking.
        polls = [(minute(0), [OTHER]), (minute(30), [OTHER, row()]), (minute(31), [OTHER, row()])]
        _, open_ = stitch(polls)
        self.assertFalse(next(o for o in open_ if o["lift"] == "EL100")["seen_from_start"])

    def test_start_time_edit_joins_records(self):
        polls = [(minute(0), [OTHER]), (minute(1), [OTHER, row(start="01/05/2027 08:30:00 AM")]),
                 (minute(2), [OTHER, row(start="01/05/2027 08:25:00 AM")]), (minute(3), [OTHER]), (minute(4), [OTHER])]
        done, _ = stitch(polls)
        self.assertEqual(len(done), 1)
        self.assertEqual(len(done[0]["start_edits"]), 1)

    def test_same_lift_listed_twice(self):
        # One current outage and one planned one for the same lift (seen in the real feed).
        polls = [(minute(0), [OTHER]), (minute(1), [OTHER, row(), row(start="01/20/2027 10:00:00 PM", upcoming="Y")]),
                 (minute(2), [OTHER]), (minute(3), [OTHER])]
        done, _ = stitch(polls)
        self.assertEqual(len(done), 1)

    def test_promise_errors_example_from_plan(self):
        # Sign said 2 PM, changed to 6 PM, lift back 5:30 PM (New York): 3.5 h late on the first, 30 min early on the last.
        o = {"seen_from_start": True, "start": datetime(2027, 1, 5, 13, 30, tzinfo=timezone.utc),
             "promises": [(minute(0), datetime(2027, 1, 5, 19, 0, tzinfo=timezone.utc)),
                          (minute(60), datetime(2027, 1, 5, 23, 0, tzinfo=timezone.utc))],
             "returned_at": datetime(2027, 1, 5, 22, 30, tzinfo=timezone.utc)}
        e = promise_errors(o)
        self.assertEqual(e["first_error_min"], 210.0)
        self.assertEqual(e["last_error_min"], -30.0)
        self.assertEqual(e["changes"], 1)

    def test_promise_errors_skips_outages_seen_midway(self):
        self.assertIsNone(promise_errors({"seen_from_start": False, "returned_at": minute(0)}))


if __name__ == "__main__":
    unittest.main()
