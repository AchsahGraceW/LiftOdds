import pathlib
import sys
import unittest
from datetime import datetime, timedelta, timezone

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "jobs"))

import cities  # noqa: E402
import world  # noqa: E402

T0 = datetime(2027, 1, 2, 12, 0, tzinfo=timezone.utc)
at = lambda n: T0 + timedelta(minutes=15 * n)
lift = lambda name="A", **kw: {**cities.outage(name, "Station"), **kw}


def watch(*checks, start=0):
    """Run follow() once per check, 15 minutes apart. None = that check never happened."""
    city = {}
    for n, outages in enumerate(checks, start):
        if outages is not None:
            world.follow(city, outages, at(n))
    return city


class Following(unittest.TestCase):
    def test_a_lift_is_back_after_two_checks_without_it_counted_from_the_first(self):
        city = watch([], [lift()], [lift()], [], [])
        self.assertEqual(city["done"], [[world.text(at(1)), world.text(at(3)), 1]])
        self.assertEqual(city["open"], {})

    def test_one_missing_check_is_not_a_return(self):
        city = watch([], [lift()], [], [lift()])
        self.assertNotIn("done", city)
        self.assertEqual(city["open"]["A"]["start"], world.text(at(1)))

    def test_a_lift_already_out_when_we_began_is_never_learned_from(self):
        self.assertNotIn("done", watch([lift()], [lift()], [], []))
        old = lift(since=world.text(T0 - timedelta(days=9)))
        self.assertNotIn("done", watch([old], [old], [], []))

    def test_the_operators_own_start_time_is_used_when_it_gives_one(self):
        o = lift(since=world.text(at(1) - timedelta(minutes=6)))
        self.assertEqual(watch([], [o], [], [])["done"][0][0], o["since"])

    def test_planned_work_is_never_learned_from(self):
        self.assertNotIn("done", watch([], [lift(planned=True)], [], []))

    def test_an_end_we_did_not_see_counts_only_as_still_out_until_our_last_look(self):
        city = watch([], [lift()], None, None, None, None, None, [], [])
        self.assertEqual(city["done"], [[world.text(at(1)), world.text(at(1)), 0]])


class Odds(unittest.TestCase):
    DAY = [[9.0, 60, 1]] * 50   # broke at 9 in the morning, back in an hour
    NIGHT = [[1.0, 400, 1]] * 50  # broke at 1 at night, back after the morning shift began

    def test_the_time_of_day_it_broke_changes_the_answer(self):
        rows = self.DAY + self.NIGHT
        morning, night = world.odds(rows, 9.5, 5), world.odds(rows, 0.5, 5)
        self.assertGreater(morning["back"][0], 0.85)
        self.assertLess(night["back"][0], 0.15)
        self.assertEqual((morning["half"], night["half"], morning["n"]), (55, 395, 50))

    def test_midnight_is_next_to_eleven_at_night(self):
        self.assertEqual(world.odds([[23.5, 100, 1]] * 20 + [[12, 30, 1]] * 20, 0.5, 5)["n"], 20)

    def test_only_outages_that_also_lasted_this_long_count(self):
        self.assertIsNone(world.odds(self.DAY, 9, 61))
        self.assertEqual(world.odds(self.DAY + self.NIGHT, 9, 61)["n"], 50)  # no morning ones left: widened

    def test_no_odds_beyond_the_two_weeks_we_tested(self):
        rows = [[9, 60 * 24 * 60, 1]] * 50
        self.assertIsNotNone(world.odds(rows, 9, 14 * 1440))
        self.assertIsNone(world.odds(rows, 9, 14 * 1440 + 1))

    def test_lifts_still_out_make_repairs_look_slower_not_faster(self):
        done = [[9, 60, 1]] * 30
        self.assertLess(world.odds(done + [[9, 90, 0]] * 30, 9, 5)["back"][0], world.odds(done, 9, 5)["back"][0])


class Round(unittest.TestCase):
    def setUp(self):
        self.list = cities.CITIES
        cities.CITIES = [("one", "One", "Here", "Europe/London", lambda raw, now: (raw, None), "one"),
                         ("two", "Two", "There", "Europe/Vienna", lambda raw, now: (raw, 7), "two")]

    def tearDown(self):
        cities.CITIES = self.list

    def go(self, state, n, feeds, histories={}):
        def fetcher(url):
            if feeds[url] is None:
                raise TimeoutError("no answer")
            return feeds[url]
        return {c["id"]: c for c in world.run(state, fetcher, at(n), histories)["cities"]}

    def test_a_feed_that_fails_keeps_its_last_good_answer_and_its_age(self):
        state = {}
        self.go(state, 0, {"one": [lift()], "two": []})
        got = self.go(state, 1, {"one": None, "two": [lift("B")]})
        self.assertEqual((got["one"]["ok"], got["one"]["checked_at"], len(got["one"]["outages"])), (False, world.text(T0), 1))
        self.assertEqual((got["two"]["ok"], got["two"]["checked_at"], got["two"]["lifts"]), (True, world.text(at(1)), 7))
        self.assertTrue(self.go(state, 2, {"one": [], "two": []})["one"]["ok"])

    def test_a_city_that_never_answered_is_left_out_not_shown_as_all_working(self):
        self.assertEqual(set(self.go({}, 0, {"one": None, "two": []})), {"two"})

    def test_a_city_gets_odds_by_itself_once_it_has_enough_outages_of_its_own(self):
        state = {}
        self.go(state, 0, {"one": [], "two": []})
        one = [[world.text(at(0)), world.text(at(4)), 1]]
        state["one"]["done"] = one * (world.OWN_MIN - 1)
        early = self.go(state, 1, {"one": [lift()], "two": []})["one"]
        self.assertIsNone(early["basis"])
        self.assertNotIn("odds", early["outages"][0])
        state["one"]["done"] = one * world.OWN_MIN
        ready = self.go(state, 2, {"one": [lift()], "two": []})["one"]
        self.assertEqual((ready["basis"], ready["recorded"]), ("recording", world.OWN_MIN))
        self.assertGreater(ready["outages"][0]["odds"]["back"][0], 0.8)

    def test_no_odds_for_planned_work_or_a_lift_that_was_out_before_we_looked(self):
        history = {"one": [[12, 60, 1]] * 60}
        got = self.go({}, 0, {"one": [lift("A"), lift("B", since=world.text(T0), planned=True), lift("C", since=world.text(T0))], "two": []}, history)
        self.assertEqual([("odds" in o) for o in got["one"]["outages"]], [False, False, True])
        self.assertEqual(got["one"]["outages"][0]["seen"], world.text(T0))  # "out since at least"

    HOUR = {"one": [[12, 60, 1]] * 60}

    def day(self, *steps):
        """One city for a little over a day. steps: check number -> what is out from then on."""
        state, out, steps = {}, [], dict(steps)
        for n in range(99):
            out = steps.get(n, out)
            if out is not None:
                got = self.go(state, n, {"one": out, "two": []}, self.HOUR)
        return got["one"], state["one"]

    def test_odds_are_saved_before_the_ending_and_marked_only_after_a_day(self):
        got, _ = self.day((0, []), (2, [lift()]), (7, []))
        self.assertEqual((got["score"]["outages"], got["score"]["waiting"]), (1, 0))
        first = got["score"]["latest"][0]
        self.assertEqual((first["at"], first["lasted"]), (world.text(at(2)), 75))  # back at the first check without it
        self.assertEqual(got["score"]["happened"], [0, 1, 1, 1])  # 75 minutes: not within the hour
        state = {}
        for n, out in enumerate([[], [lift()], [], [], []]):
            early = self.go(state, n, {"one": out, "two": []}, self.HOUR)["one"]["score"]
        self.assertEqual((early["outages"], early["waiting"]), (0, 1))  # already back, but not marked yet

    def test_a_lift_still_out_a_day_later_counts_against_us(self):
        score = self.day((0, []), (1, [lift()]))[0]["score"]
        self.assertEqual((score["outages"], score["happened"], score["latest"][0]["lasted"]), (1, [0, 0, 0, 0], None))
        self.assertEqual(score["sure"], {"said": 4, "right": 0})

    def test_only_the_first_odds_of_an_outage_are_marked(self):
        _, city = self.day((0, []), (1, [lift()]), (40, []), (60, [lift()]))
        self.assertEqual((city["score"]["outages"], len(city["forecasts"])), (1, 1))  # the second outage is still waiting

    def test_forecasts_are_dropped_when_we_stopped_watching(self):
        got, _ = self.day((0, []), (1, [lift()]), (3, None), (10, [lift()]))
        self.assertEqual((got["score"]["outages"], got["score"]["lost"], got["score"]["waiting"]), (0, 1, 0))

    def test_a_recording_from_before_scoring_still_works(self):
        state = {}
        self.go(state, 0, {"one": [lift()], "two": []}, self.HOUR)
        del state["one"]["forecasts"], state["one"]["score"], state["two"]["score"]
        self.assertEqual(self.go(state, 1, {"one": [lift()], "two": []}, self.HOUR)["one"]["score"]["outages"], 0)
        self.assertNotIn("score", self.go(state, 2, {"one": [], "two": []})["two"])  # no odds, nothing to mark


if __name__ == "__main__":
    unittest.main()
