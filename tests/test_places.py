import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "scripts"))
from build_places import build, months_back  # noqa: E402


def row(lift, month, broke, total=720, available=700, trapped=0):
    return {"equipment_code": lift, "month": month + "-01T00:00:00.000", "unscheduled_outages": str(broke), "entrapments": str(trapped),
            "_24_hour_total_hours": str(total), "_24_hour_hours_available": str(available)}


class Places(unittest.TestCase):
    months = months_back("2026-01", 24)
    lifts = [{"id": "EL1", "c": "5"}, {"id": "EL2", "c": "5"}, {"id": "EL3X", "c": "7", "x": 1}]
    complexes = [{"complex_id": "5", "latitude": "40.1", "longitude": "-73.9", "ada": "1"},
                 {"complex_id": "7", "latitude": "40.2", "longitude": "-73.8", "ada": "2"}]

    def test_months_cross_the_year(self):
        self.assertEqual((self.months[0], self.months[-1], len(self.months)), ("2024-02", "2026-01", 24))

    def test_adds_up_lifts_and_keeps_trapped_to_12_months(self):
        rows = [row("EL1", "2026-01", 3, trapped=1), row("EL2", "2026-01", 2), row("EL1", "2024-02", 9, trapped=8), row("EL9", "2026-01", 50)]
        s = build(self.lifts, rows, self.complexes, self.months)["5"]
        self.assertEqual((s["b"][-1], s["b"][0], s["o"][-1], s["t"], s["n"]), (5, 9, 40, 1, 2))

    def test_lifts_run_by_others_are_missing_not_perfect(self):
        s = build(self.lifts, [row("EL3X", "2026-01", 0)], self.complexes, self.months)["7"]
        self.assertNotIn("b", s)


if __name__ == "__main__":
    unittest.main()
