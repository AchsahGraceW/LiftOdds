import json
import pathlib
import sys
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "jobs"))
sys.path.insert(0, str(ROOT / "scripts"))
import backtest  # noqa: E402
import build_baseline  # noqa: E402
import build_model_cases  # noqa: E402
import model  # noqa: E402


def rows(n, lasted, reason="Repair", promised=60, ended=1, day=1):
    return [[reason, promised, lasted, ended, f"EL{i}@201803{day:02d}T{i // 60:02d}{i % 60:02d}Z"] for i in range(n)]


class ModelTests(unittest.TestCase):
    def test_only_outages_that_lasted_this_long_count(self):
        # 40 were fixed in 20 minutes. They say nothing about a lift that has been out for an hour.
        p = model.predict(rows(40, 20) + rows(20, 90), "Repair", 60, 60, [15, 30])
        self.assertEqual(p["n"], 20)
        self.assertEqual(p["chances"], [0.0, 1.0])

    def test_too_few_gives_no_odds(self):
        self.assertIsNone(model.predict(rows(9, 90), "Repair", 60, 0, [30]))
        self.assertIsNone(model.predict(rows(50, 90), "Repair", 60, 90, [30]))  # none lasted longer than this
        self.assertIsNone(model.time_for(rows(9, 90), "Repair", 60, 0, 0.5))

    def test_rare_reason_uses_all_reasons_and_says_so(self):
        p = model.predict(rows(30, 90) + rows(3, 10, "Inspection"), "Inspection", 60, 0, [30])
        self.assertTrue(p["widened"])

    def test_closest_promises_are_chosen(self):
        p = model.predict(rows(60, 30, promised=60) + rows(60, 600, promised=900), "Repair", 70, 0, [45])
        self.assertEqual((p["n"], p["back"]), (50, [50]))

    def test_three_of_three_style_certainty_is_pulled_back(self):
        p = model.predict(rows(50, 30, promised=60) + rows(50, 600, promised=900), "Repair", 60, 0, [45])
        self.assertEqual(p["back"], [50])
        self.assertLess(p["chances"][0], 1.0)

    def test_open_outages_are_not_counted_as_repaired(self):
        p = model.predict(rows(25, 30) + rows(25, 31, ended=0), "Repair", 60, 0, [45])
        self.assertEqual(p["back"], [25])
        self.assertAlmostEqual(p["chances"][0], 0.5)

    def test_chance_never_falls_with_more_time(self):
        p = model.predict(model.load_baseline(), "Repair", 480, 30, list(range(0, 1440, 20)))
        self.assertTrue(all(a <= b for a, b in zip(p["chances"], p["chances"][1:])))

    def test_time_for_matches_predict(self):
        base = model.load_baseline()
        t = model.time_for(base, "Repair", 480, 30, 0.5)
        before, at = model.predict(base, "Repair", 480, 30, [t - 1, t])["chances"]
        self.assertLess(before, 0.5)
        self.assertGreaterEqual(at, 0.5)

    def test_source_switches_to_our_recording_when_it_has_enough(self):
        base = rows(60, 90)
        self.assertEqual(model.pick_source(rows(49, 90), base, "Repair", 0)[0], "baseline_2018")
        self.assertEqual(model.pick_source(rows(50, 90), base, "Repair", 0)[0], "recording")
        self.assertEqual(model.pick_source(rows(50, 90), base, "Repair", 100)[0], "baseline_2018")

    def test_shared_cases_are_up_to_date(self):
        """The browser is tested against this file, so it must be what the Python model says today."""
        saved = json.loads((ROOT / "tests" / "fixtures" / "model_cases.json").read_text(encoding="utf-8"))
        self.assertEqual(saved, build_model_cases.cases())


class BaselineTests(unittest.TestCase):
    def raw(self, lift, out, back, eta="Thu Mar 01 2018 18:00:00 GMT-0500 (EST)", reason="Repair"):
        return {"elevator": lift, "reason": reason, "out_of_service": out, "first_missed": back, "estimated_return": eta}

    def test_every_dropped_row_is_counted(self):
        s = "{} 2018 {} GMT-0500 (EST)".format
        keep = [self.raw("EL1", s("Thu Mar 01", "12:00:00"), s("Thu Mar 01", "14:30:00"))]
        drop = [
            self.raw("EL1", s("Thu Mar 01", "01:00:00"), s("Thu Mar 01", "02:00:00")),             # before recording proper
            self.raw("EL1", s("Thu Mar 01", "03:00:00"), s("Thu Mar 01", "11:00:00")),             # ends the first silence
            self.raw("EL2", s("Thu Mar 01", "12:00:00"), s("Thu Mar 01", "14:00:00")),             # not step-free
            self.raw("EL1", s("Thu Mar 01", "12:10:00"), s("Thu Mar 01", "14:10:00"), reason="Cleaning"),
            self.raw("EL1", s("Thu Mar 01", "12:20:00"), "Invalid Date"),
            self.raw("EL1", s("Thu Mar 01", "15:00:00"), s("Sat Mar 10", "12:00:00")),             # noticed after a long silence
        ]
        out, report = build_baseline.clean(keep + drop, {"EL1"})
        self.assertEqual(out, [["Repair", 360, 150, 1, "EL1@20180301T1700Z"]])
        self.assertEqual(report["read"], report["kept"] + sum(report["dropped"].values()))

    def test_committed_baseline_is_sane(self):
        doc = json.loads((ROOT / "jobs" / "baseline_2018.json").read_text(encoding="utf-8"))
        self.assertEqual(doc["read"], doc["kept"] + sum(doc["dropped"].values()))
        self.assertEqual(doc["kept"], len(doc["rows"]))
        self.assertIn("CC BY 4.0", doc["licence"])
        self.assertTrue(all(r[2] > 0 and r[1] >= 0 and r[3] == 1 for r in doc["rows"]))
        app = json.loads((ROOT / "app" / "public" / "data" / "baseline.json").read_text(encoding="utf-8"))
        self.assertEqual(app["rows"], doc["rows"])  # the browser and the job learn from the same outages


class BacktestTests(unittest.TestCase):
    def test_decide_matches_the_plans_worked_examples(self):
        def back_evenly(p, k):
            return [1 - p * min(m, k) / k for m in range(61)]
        self.assertEqual(backtest.decide(back_evenly(0.2, 25), 25), ("GO", 0))
        self.assertEqual(backtest.decide(back_evenly(0.7, 10), 25), ("WAIT", 10))
        self.assertEqual(backtest.decide(back_evenly(0.65, 20), 25), ("CLOSE CALL", 20))

    def test_minutes_lost(self):
        self.assertEqual(backtest.lost(10, 25, 7), 7)     # back in time
        self.assertEqual(backtest.lost(10, 25, 11), 35)   # just missed it: waited, then left
        self.assertEqual(backtest.lost(0, 25, 500), 25)   # left at once

    def test_training_rows_hold_nothing_from_after_the_split(self):
        base = model.load_baseline()
        train = backtest.known_at(base, backtest.TEST_SPLIT)
        self.assertGreater(len(train), 1000)
        for r in train:
            age = (backtest.TEST_SPLIT - backtest.start_of(r)).total_seconds() / 60
            self.assertGreater(age, 0)
            self.assertLessEqual(r[2], age + 0.5)  # lasted no longer than we could have watched
        self.assertTrue(any(r[3] == 0 for r in train))  # some were still out at that moment


if __name__ == "__main__":
    unittest.main()
