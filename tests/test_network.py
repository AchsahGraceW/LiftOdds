import pathlib
import sys
import unittest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "scripts"))
from build_network import build, simplify, tracks  # noqa: E402


def station(cid, lat, lon, stops, ada="1", borough="M"):
    return {"complex_id": cid, "latitude": str(lat), "longitude": str(lon), "gtfs_stop_ids": stops, "ada": ada, "borough": borough, "stop_name": "S" + cid}


def box(west, south, east, north):
    return [[west, south], [east, south], [east, north], [west, north], [west, south]]


class Network(unittest.TestCase):
    def test_simplify_keeps_corners_and_drops_wobble(self):
        line = [(0, 0), (5, 0.1), (10, 0), (10, 10)]
        self.assertEqual(simplify(line, 1), [(0, 0), (10, 0), (10, 10)])

    def test_simplify_handles_a_closed_ring(self):
        ring = [(0, 0), (10, 0), (10, 10), (0, 10), (0, 0)]
        self.assertEqual(simplify(ring, 1), ring)

    def test_an_express_hop_beside_the_local_line_is_drawn_once(self):
        at = {"a": (0, 0), "b": (10, 1), "c": (20, 0), "d": (10, 30)}
        self.assertEqual(sorted(tracks({("a", "b"), ("b", "c"), ("a", "c")}, at)), [("a", "b"), ("b", "c")])
        # A real shortcut is not dropped: the way round by d is much longer.
        self.assertIn(("a", "c"), tracks({("a", "d"), ("c", "d"), ("a", "c")}, at))

    def test_build_places_stations_north_up_and_marks_lifts(self):
        complexes = [station("1", 40.9, -73.9, "101; A01"), station("2", 40.6, -74.0, "102", ada="0"), station("9", 40.5, -74.1, "S01", borough="SI")]
        land = [{"the_geom": {"coordinates": [[box(-74.002, 40.598, -73.898, 40.902)], [box(-70, 40, -69, 41)]]}}]
        net = build(complexes, land, [["101N", "102N", 120], ["101S", "S01S", 60]], {"1"})
        north, south = net["stations"]
        self.assertEqual((north[0], north[4], north[-1], len(south)), ("1", 1, 1, 6))
        self.assertLess(north[3], south[3])  # further north is higher up
        self.assertGreater(north[2], south[2])  # further east is further right
        self.assertEqual(net["tracks"].count("M"), 1)  # the join to Staten Island is not drawn
        self.assertEqual(net["land"].count("z"), 1)  # land far off the map is left out


if __name__ == "__main__":
    unittest.main()
