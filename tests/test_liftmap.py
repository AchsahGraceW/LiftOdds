import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "jobs"))
from liftmap import clean_text, parse_levels, split_alternative_route  # noqa: E402


class LevelTests(unittest.TestCase):
    def check(self, text, a, b, serving=""):
        got = parse_levels(text, serving)
        self.assertEqual(got[:2], (a, b), text)

    def test_common_descriptions(self):
        self.check("Street to mezzanine", "street", "mezzanine")
        self.check("Street to mezzanine.", "street", "mezzanine")
        self.check("Mezzanine to Manhattan-bound platform", "mezzanine", "platform:manhattan-bound")
        self.check("Mezzanine to platform", "mezzanine", "platform")
        self.check("Street to downtown platform", "street", "platform:downtown")
        self.check("Mezzanine to Uptown platform", "mezzanine", "platform:uptown")
        self.check("Street to 8 Av-bound platform", "street", "platform:8 av-bound")
        self.check("Mezzanine to southbound platform.", "mezzanine", "platform:southbound")

    def test_routes_after_direction_mean_platform(self):
        self.check("Mezzanine to uptown 1", "mezzanine", "platform:uptown")
        self.check("Mezzanine to downtown 4/5/6", "mezzanine", "platform:downtown")
        self.check("Street to uptown 6", "street", "platform:uptown")

    def test_both_directions(self):
        self.check("Mezzanine to platforms", "mezzanine", "platform:both")
        self.check("Mezzanine to platforms for E/J/Z in both directions.", "mezzanine", "platform:both")
        self.check("63 St & 3 Av mezzanine to platforms for service in both directions.",
                   "mezzanine", "platform:both")

    def test_direction_beats_plural_platforms(self):
        # EL622, found in the Phase 2 hand check
        self.check("Mezzanine to downtown A/B/C/D & 1 platforms", "mezzanine", "platform:downtown")

    def test_address_is_street_but_named_mezzanine_is_mezzanine(self):
        self.check("21 St & 41 Av (NE corner) to mezzanine for service in both directions.", "street", "mezzanine")

    def test_concourse_is_a_mezzanine_level(self):
        self.check("street to concourse", "street", "mezzanine")

    def test_unreadable_is_unparsed_not_guessed(self):
        self.assertEqual(parse_levels("Bus terminal to subway")[2], "unparsed")
        self.assertEqual(parse_levels("Upper to lower mezzanine")[2], "unparsed")
        self.assertEqual(parse_levels("")[2], "unparsed")

    def test_serving_fallback(self):
        self.check("Elevator 3", "street", "mezzanine",
                   serving="149 St & Grand Concourse (SW corner) to mezzanine for 2, 4, and 5 service in all directions.")


class TextTests(unittest.TestCase):
    def test_mojibake_cleaned(self):
        self.assertEqual(clean_text("Fulton St \u00e2\u20ac\u201c Broadway"), "Fulton St \u2013 Broadway")

    def test_split_alternative_route(self):
        text = ("If you are on the street: Take a westbound M14A SBS to 4 Av. Then use elevators. "
                "If you are on the platform: Take a Canarsie-bound L to Bedford Av.")
        got = split_alternative_route(text)
        self.assertEqual(set(got), {"street", "platform"})
        self.assertTrue(got["platform"].startswith("Take a Canarsie-bound L"))

    def test_no_markers_kept_whole(self):
        self.assertEqual(split_alternative_route("Use the elevator at 59 St."), {"any": "Use the elevator at 59 St."})


if __name__ == "__main__":
    unittest.main()
