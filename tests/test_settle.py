"""End-to-end test of the settle job on a fake recording, with no AWS."""
import gzip
import json
import pathlib
import sys
import unittest
from datetime import datetime, timedelta, timezone

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "jobs"))
import settle  # noqa: E402
from model import load_baseline  # noqa: E402
from scorecard import score, summarise  # noqa: E402

T0 = datetime(2027, 1, 2, 12, 0, tzinfo=timezone.utc)
FMT = "%m/%d/%Y %I:%M:%S %p"


class MemStore:
    def __init__(self):
        self.o = {}

        self.reads = []
        self.new_writes = 0

    def list(self, prefix, after=""):
        return sorted(k for k in self.o if k.startswith(prefix) and k > after)

    def get(self, key):
        self.reads.append(key)
        return self.o[key]

    def put(self, key, body, cache_seconds=60):
        self.o[key] = body.encode() if isinstance(body, str) else body

    def put_new(self, key, body):
        self.new_writes += 1
        self.o.setdefault(key, body.encode())


def ny(t):
    from zoneinfo import ZoneInfo
    return t.astimezone(ZoneInfo("America/New_York")).strftime(FMT)


def fake_row(lift, start, eta, reason="Repair"):
    return {"equipment": lift, "equipmenttype": "EL", "ADA": "Y", "outagedate": ny(start),
            "estimatedreturntoservice": ny(eta), "reason": reason, "isupcomingoutage": "N",
            "ismaintenanceoutage": "N", "station": "S", "serving": "", "trainno": "1", "borough": ""}


ANCHOR = fake_row("EL999", T0 - timedelta(days=30), T0 + timedelta(days=60), "Capital Replacement")


def record(store, minutes, outages, fail_at=()):
    """Write one beat per minute. outages: list of (lift, start_min, end_min, promised_min)."""
    for m in range(minutes):
        at = T0 + timedelta(minutes=m)
        stamp = at.strftime("%Y-%m-%dT%H-%M-%SZ")
        if m in fail_at:
            store.put(f"beats/{stamp}.json", json.dumps({"at": stamp, "ok": False, "error_kind": "HTTP_ERROR"}))
            continue
        rows = [ANCHOR]
        for lift, s, e, p in outages:
            if s <= m < e:
                start = T0 + timedelta(minutes=s)
                rows.append(fake_row(lift, start, start + timedelta(minutes=p)))
        key = f"raw/{stamp}.json.gz"
        store.put(key, gzip.compress(json.dumps(rows).encode()))
        store.put(f"beats/{stamp}.json", json.dumps({"at": stamp, "ok": True, "key": key}))


class FailingDB:
    def write(self, *a):
        raise ConnectionError("backend paused")


class SettleTests(unittest.TestCase):
    def setUp(self):
        self.store = MemStore()
        # 30 short repairs (20-40 min, promised 60) spread over 12 hours, then one more late outage.
        outs = [(f"EL{100 + i}", 5 + i * 20, 5 + i * 20 + 20 + i % 21, 60) for i in range(30)]
        outs.append(("EL500", 650, 720, 30))  # promised 30, takes 70: late
        record(self.store, 720, outs, fail_at={100, 101})
        self.now = T0 + timedelta(minutes=720)

    def test_publishes_three_files_even_when_db_fails(self):
        logs = []
        out = settle.run(self.store, db=FailingDB(), now=self.now, log=logs.append)
        self.assertFalse(out["db_ok"])
        for f in ("odds.json", "history.json", "scorecard.json"):
            self.assertIn("public/" + f, self.store.o)
        odds = json.loads(self.store.o["public/odds.json"])
        self.assertEqual(odds["recording"]["failed"], 2)
        self.assertGreaterEqual(odds["counts"]["finished"], 30)
        self.assertEqual(sum(r[0] == "Repair" for r in odds["rows"]), 31)
        self.assertFalse(any(r[0] == "Capital Replacement" for r in odds["rows"]))

    def test_forecasts_written_once_and_never_overwritten(self):
        settle.run(self.store, now=self.now, log=lambda *_: None)
        keys = [k for k in self.store.o if k.startswith("forecasts/")]
        self.assertTrue(keys)
        self.assertEqual(self.store.new_writes, len(keys))
        before = {k: self.store.o[k] for k in keys}
        settle.run(self.store, now=self.now + timedelta(hours=3), log=lambda *_: None)
        for k, v in before.items():
            self.assertEqual(self.store.o[k], v)  # same bytes: not rewritten
        self.assertEqual(self.store.new_writes, sum(k.startswith("forecasts/") for k in self.store.o))  # nor even tried

    def test_forecasts_use_only_earlier_outages(self):
        settle.run(self.store, now=self.now, log=lambda *_: None)
        first = [json.loads(self.store.o[k]) for k in sorted(self.store.o) if k.startswith("forecasts/")]
        # The earliest outages had no history, so they got no Lift Odds chance (too few earlier outages).
        self.assertTrue(all("liftodds" not in f["chances"] for f in first[:3]))

    def test_baseline_gives_forecasts_from_the_first_outage(self):
        settle.run(self.store, now=self.now, log=lambda *_: None, baseline=load_baseline())
        first = [json.loads(self.store.o[k]) for k in sorted(self.store.o) if k.startswith("forecasts/")]
        self.assertTrue(all("liftodds" in f["chances"] and f["group"] == "baseline_2018" for f in first))
        self.assertEqual({f["horizon"] for f in first}, {"1h", "3h", "6h", "promised"})

    def test_running_twice_gives_same_odds(self):
        settle.run(self.store, now=self.now, log=lambda *_: None)
        a = json.loads(self.store.o["public/odds.json"])["rows"]
        settle.run(self.store, now=self.now, log=lambda *_: None)
        b = json.loads(self.store.o["public/odds.json"])["rows"]
        self.assertEqual(a, b)


    def test_each_check_is_read_once_and_the_answer_is_the_same(self):
        quiet = dict(log=lambda *_: None)
        late = {k: self.store.o.pop(k) for k in list(self.store.o) if k.startswith("beats/") and k > "beats/2027-01-02T20"}
        settle.run(self.store, now=self.now, **quiet)
        self.store.o.update(late)
        self.store.reads.clear()
        settle.run(self.store, now=self.now, **quiet)
        beats = [k for k in self.store.reads if k.startswith("beats/")]
        self.assertEqual(sorted(beats), sorted(late))  # only the new ones
        in_steps = json.loads(self.store.o["public/odds.json"])

        del self.store.o[settle.STATE]  # rebuilt from the raw files, in one go
        settle.run(self.store, now=self.now, **quiet)
        self.assertEqual(json.loads(self.store.o["public/odds.json"]), in_steps)

    def test_a_damaged_state_file_is_rebuilt(self):
        settle.run(self.store, now=self.now, log=lambda *_: None)
        good = self.store.o["public/odds.json"]
        self.store.o[settle.STATE] = b"not gzip"
        settle.run(self.store, now=self.now, log=lambda *_: None)
        self.assertEqual(self.store.o["public/odds.json"], good)


class ScoreTests(unittest.TestCase):
    def test_brier_examples_from_plan(self):
        o = {"returned_at": T0 + timedelta(minutes=30), "end_certain": True}
        f = {"made_at": T0, "horizon_min": 60, "chances": {"liftodds": 0.8}}
        self.assertEqual(score(f, o, T0 + timedelta(hours=2))["liftodds"], (True, 0.04))
        o2 = {"returned_at": T0 + timedelta(minutes=90), "end_certain": True}
        self.assertEqual(score(f, o2, T0 + timedelta(hours=2))["liftodds"], (False, 0.64))

    def test_not_scored_before_deadline(self):
        f = {"made_at": T0, "horizon_min": 60, "chances": {"liftodds": 0.5}}
        self.assertIsNone(score(f, {"returned_at": None}, T0 + timedelta(minutes=30)))

    def test_summary_compares_methods(self):
        f1 = {"chances": {"liftodds": 0.8, "sign": 1.0, "overall": 0.5}}
        s = summarise([(f1, {"liftodds": (True, 0.04), "sign": (True, 0.0), "overall": (True, 0.25)})])
        self.assertEqual(s["methods"]["liftodds"]["brier"], 0.04)
        self.assertFalse(s["beats_baselines"])  # the sign was perfect here


if __name__ == "__main__":
    unittest.main()
