import pathlib
import random
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "jobs"))
from odds import (chance_back_within, kaplan_meier, pick_group, promise_bucket, shrink,  # noqa: E402
                  still_out_curve, survival_at, wilson)


class KaplanMeierTests(unittest.TestCase):
    def test_censoring_example_from_plan(self):
        # 10 lifts break. 8 back within 2 h, 2 still out after 9 h.
        d = [30, 45, 60, 60, 75, 90, 100, 120, 540, 540]
        e = [True] * 8 + [False, False]
        km = kaplan_meier(d, e)
        self.assertAlmostEqual(survival_at(km, 120), 0.2)
        self.assertAlmostEqual(survival_at(km, 600), 0.2)  # open ones never counted as repaired
        naive = kaplan_meier(d[:8], e[:8])  # what you get if you drop the open ones
        self.assertEqual(survival_at(naive, 120), 0.0)

    def test_conditional_example_from_plan(self):
        # 40% last beyond 2 h, 30% beyond 3 h. Out 2 h already: 25% chance back in 1 more hour.
        d = [60] * 60 + [150] * 10 + [400] * 30
        km = kaplan_meier(d, [True] * 100)
        self.assertAlmostEqual(survival_at(km, 120), 0.4)
        self.assertAlmostEqual(survival_at(km, 180), 0.3)
        self.assertAlmostEqual(chance_back_within(km, 120, 60), 0.25)

    def test_curve_starts_at_one_and_never_rises(self):
        km = kaplan_meier([5, 10, 15, 20, 40], [True] * 5)
        c = still_out_curve(km, 0, 60)
        self.assertEqual(c[0], 1.0)
        self.assertTrue(all(a >= b for a, b in zip(c, c[1:])))
        self.assertEqual(len(c), 61)

    def test_matches_lifelines(self):
        try:
            from lifelines import KaplanMeierFitter
        except ImportError:
            self.skipTest("lifelines not installed")
        rng = random.Random(7)
        d = [round(rng.expovariate(1 / 180)) + 1 for _ in range(300)]
        e = [rng.random() < 0.8 for _ in d]
        km = kaplan_meier(d, e)
        kmf = KaplanMeierFitter().fit(d, event_observed=e)
        for t in (10, 60, 120, 240, 600):
            self.assertAlmostEqual(survival_at(km, t), float(kmf.survival_function_at_times(t).iloc[0]), places=9)


class SmallNumberTests(unittest.TestCase):
    def test_shrink_example_from_plan(self):
        self.assertAlmostEqual(shrink(31, 40, 0.70), 0.76)

    def test_three_of_three_is_not_100_percent(self):
        self.assertLess(shrink(3, 3, 0.5), 0.7)

    def test_wilson_example_from_plan(self):
        lo, hi = wilson(31, 40)
        self.assertAlmostEqual(lo, 0.62, places=2)
        self.assertAlmostEqual(hi, 0.88, places=2)

    def test_buckets(self):
        self.assertEqual(promise_bucket(1.5), "under 2 h")
        self.assertEqual(promise_bucket(2), "2 to 8 h")
        self.assertEqual(promise_bucket(30), "over 24 h")
        self.assertIsNone(promise_bucket(None))

    def test_group_fallbacks(self):
        outs = [{"reason": "Repair", "bucket": "under 2 h"}] * 4 + [{"reason": "Repair", "bucket": "2 to 8 h"}] * 8
        label, members, note = pick_group(outs, "Repair", "under 2 h")
        self.assertEqual(label, "Repair")
        self.assertEqual(len(members), 12)
        self.assertIn("bigger group", note)
        label, members, note = pick_group(outs[:5], "Repair", "under 2 h")
        self.assertIsNone(label)
        self.assertEqual(members, [])
        self.assertIn("MTA promise only", note)


if __name__ == "__main__":
    unittest.main()
