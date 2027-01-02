"""The eight city readers, on replies saved from the real feeds on 2 January 2027."""
import json
import pathlib
import sys
import unittest
from datetime import datetime, timezone

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "jobs"))

import cities  # noqa: E402

NOW = datetime(2027, 1, 2, 14, 30, tzinfo=timezone.utc)
READ = {c[0]: c[4] for c in cities.CITIES}


def read(city, change=lambda raw: raw):
    path = next((ROOT / "tests/fixtures/cities").glob(f"{city}.*"))
    return READ[city](change(path.read_bytes()), NOW)


def by_station(found):
    return {o["station"]: o for o in found[0]}


class Readers(unittest.TestCase):
    def test_every_city_has_a_saved_reply_and_every_outage_the_same_shape(self):
        for city in READ:
            found, _ = read(city)
            self.assertTrue(found, city)
            self.assertEqual(len({o["lift"] for o in found}), len(found), f"{city}: one row per lift")
            for o in found:
                self.assertEqual(set(o), {"lift", "station", "where", "since", "promised", "about", "planned", "way", "via"})
                self.assertTrue(o["station"])

    def test_boston_reads_the_lift_station_and_start_and_ignores_other_alerts(self):
        found, _ = read("boston")
        self.assertEqual(len(found), 3)
        o = by_station((found, None))["Jackson Square"]
        self.assertEqual((o["lift"], o["where"], o["since"], o["promised"]), ("846", "Platform to paid lobby", "2026-12-17T23:01:00Z", None))

    def test_boston_counts_a_return_day_written_in_the_message(self):
        say = lambda raw: raw.replace(b"Please use nearby", b"It is scheduled to return to service on January 20. Please use nearby")
        self.assertEqual(by_station(read("boston", say))["Jackson Square"]["promised"], "2027-01-20")

    def test_boston_keeps_the_way_round_and_the_lifts_it_needs(self):
        found = by_station(read("boston"))
        self.assertEqual(found["Jackson Square"]["way"], "Please use nearby Jackson Square Elevator 790.")
        self.assertEqual(found["Kenmore"]["via"], [["972"]])  # named twice, needed once
        self.assertEqual(found["Framingham"]["via"], [])
        self.assertIn("Concord street", found["Framingham"]["way"])
        silent = lambda raw: raw.replace(b"Please use nearby Jackson Square Elevator 790.", b"Repairs are under way.")
        self.assertIsNone(by_station(read("boston", silent))["Jackson Square"]["way"])
        self.assertEqual(cities.boston_way("To exit: Go left.\r\n\r\nTo board:  Go right."), "To exit: Go left.\nTo board: Go right.")

    def test_or_means_any_one_of_them_and_and_means_all_of_them(self):
        named = cities.lifts_named
        self.assertEqual(named("use Wonderland Garage Elevators 701, 702 or 703"), [["701", "702", "703"]])
        self.assertEqual(named("take elevator 998 or 999 to the passage, then Elevator 892"), [["998", "999"], ["892"]])
        self.assertEqual(named("Use Elevators 904 and 905."), [["904"], ["905"]])
        self.assertEqual(named("Elevator 905 is closed. Use Elevator 904.", but="905"), [["904"]])
        self.assertEqual(named("the 101 Arch St Elevator"), [])
        self.assertEqual(named(None), [])

    def test_london_and_philadelphia_keep_only_the_part_that_helps(self):
        london = by_station(read("london"))
        self.assertTrue(london["Canada Water Station"]["way"].startswith("For step-free access to the Jubilee line, take bus 47 or 188"))
        self.assertIsNone(london["Camden Road"]["way"])  # "Call us" is not a way round
        phl = by_station(read("philadelphia"))
        self.assertEqual(phl["Frankford Transit Center"]["way"], "Use Bridge Street for access to/from station")
        self.assertIsNone(phl["Tioga"]["way"])

    def test_chicago_finds_the_return_day_inside_the_long_message(self):
        found = by_station(read("chicago"))
        self.assertEqual(set(found), {"Berwyn", "18th"})
        self.assertEqual(found["Berwyn"]["promised"], "2027-01-08")
        self.assertIsNone(found["18th"]["promised"])
        self.assertEqual(found["Berwyn"]["since"], "2026-12-18T23:03:00Z")  # 17:03 in Chicago

    def test_toronto_keeps_lifts_and_drops_escalators(self):
        found, _ = read("toronto")
        self.assertEqual([(o["station"], o["lift"]) for o in found], [("Cedarvale", "Cedarvale|ELV02-B")])
        later = lambda raw: raw.replace(b"perform maintenance.", b"perform maintenance. Elevator is expected to be back in service January 6, 2027.")
        self.assertEqual(read("toronto", later)[0][0]["promised"], "2027-01-06")

    def test_london_shows_one_row_per_lift_and_keeps_its_rough_period(self):
        found = by_station(read("london"))
        self.assertEqual(found["Canada Water Station"]["about"], "Spring 2027")  # listed twice, once without a date
        self.assertTrue(found["Canada Water Station"]["planned"])
        self.assertIsNone(found["Camden Road"]["about"])
        self.assertFalse(found["Camden Road"]["planned"])

    def test_london_counts_an_exact_day_as_a_day(self):
        day = lambda raw: raw.replace(b"due to a faulty lift", b"until Friday 8 January")
        self.assertEqual(by_station(read("london", day))["Camden Road"]["promised"], "2027-01-08")
        self.assertEqual(cities.until_day("until 3 January 2028", NOW), "2028-01-03")
        self.assertEqual(cities.until_day("until 1 January", NOW), "2028-01-01")  # already past this year

    def test_france_counts_broken_lifts_only_and_names_their_station(self):
        found, lifts = read("france")
        self.assertEqual(len(found), 2)  # not the two broken escalators
        self.assertEqual(lifts, 6)       # however the lift is written
        names = json.loads((ROOT / "jobs/french_stations.json").read_text(encoding="utf-8"))
        rows = json.loads((ROOT / "tests/fixtures/cities/france.json").read_text(encoding="utf-8"))
        self.assertTrue(all(r["gareid"] in names for r in rows))

    def test_vienna_leaves_out_work_that_has_not_begun(self):
        found = by_station(read("vienna"))
        self.assertNotIn("Bahnhof Meidling", found)  # starts on 17 January
        self.assertEqual(found["Simmering"]["promised"], "2027-01-11")
        self.assertEqual(found["Rathaus"]["about"], "2030")
        self.assertIsNone(found["Schottentor"]["promised"])

    def test_an_answer_we_cannot_read_is_an_error_and_never_an_empty_list(self):
        for city, reader in READ.items():
            if city != "toronto":
                with self.assertRaises(Exception, msg=city):
                    reader(b"<html>Sorry</html>", NOW)
        with self.assertRaises(ValueError):
            READ["toronto"](b"<html>Sorry</html>", NOW)


if __name__ == "__main__":
    unittest.main()
