"""The odds: how likely a broken lift is back within a given time.

In one breath: find the 50 most similar past outages that had ALSO lasted this long (same reason,
closest promised length), and see how many of them were back within the next N minutes.

Three details keep that honest:
  - Only outages that lasted at least as long as this one count. A lift out for 5 hours is not
    compared with ones fixed in 20 minutes, and the count on screen is the count really used.
  - Outages still open are kept as "still out so far" (Kaplan-Meier), not thrown away.
  - The result is pulled slightly towards all outages (weight 10), so 3 of 3 never reads as 100%.

Every number is chosen in scripts/backtest.py on real outages and confirmed on later months it
never saw. app/src/lib/model.ts is the same method in the browser; tests/fixtures/model_cases.json
checks that both give the same answer.

A row is [reason, promised_minutes or None, minutes_lasted, ended 1/0, id], oldest outage first.
"""
import json
import pathlib

from odds import kaplan_meier, survival_at

MODEL_VERSION = "similar50-v2"
SIMILAR = 50          # how many past outages one answer is based on
MIN_SIMILAR = 10      # below this, give no odds at all
SHRINK_WEIGHT = 10    # pull towards all outages, worth this many outages
OWN_MIN = 50          # use our own recording once it holds this many similar outages

# Scheduled jobs follow a timetable, not a repair, so they never enter the odds.
PLANNED_REASONS = frozenset({"Planned Work", "Capital Replacement"})


def _ratio(a, b):
    """How different two promised lengths are: 1 = the same, 2 = twice as long or half as long."""
    a, b = max(a, 1), max(b, 1)
    return a / b if a > b else b / a


def similar(rows, reason, promised, elapsed):
    """The past outages to learn from, or None if there are too few.
    Returns {"members": rows, "pool": every row that lasted this long, "widened": bool}."""
    pool = [r for r in rows if r[2] > elapsed]
    same = [r for r in pool if r[0] == reason]
    widened = len(same) < MIN_SIMILAR
    chosen = pool if widened else same
    if len(chosen) < MIN_SIMILAR:
        return None
    if promised is not None:
        # Closest promised length first; among equals, the most recent. sort() is stable.
        chosen = [r for r in reversed(chosen) if r[1] is not None] or chosen
        chosen.sort(key=lambda r: _ratio(r[1], promised))
        chosen = chosen[:SIMILAR]
        if len(chosen) < MIN_SIMILAR:
            return None
    else:
        chosen = chosen[-SIMILAR:]
    return {"members": chosen, "pool": pool, "widened": widened}


def _km(rows, elapsed):
    return kaplan_meier([r[2] - elapsed for r in rows], [bool(r[3]) for r in rows])


def _still(n, near, everyone, h):
    """Chance still out h minutes from now, pulled slightly towards all outages."""
    return (n * survival_at(near, h) + SHRINK_WEIGHT * survival_at(everyone, h)) / (n + SHRINK_WEIGHT)


def time_for(rows, reason, promised, elapsed, chance):
    """Minutes from now until the lift is back with this chance. None if the odds never get there."""
    s = similar(rows, reason, promised, elapsed)
    if s is None:
        return None
    n, near, everyone = len(s["members"]), _km(s["members"], elapsed), _km(s["pool"], elapsed)
    for t in sorted({*near[0], *everyone[0]}):
        if 1 - _still(n, near, everyone, t) >= chance - 1e-9:
            return t
    return None


def predict(rows, reason, promised, elapsed, horizons):
    """Chance the lift is back within each horizon (minutes from now). None if too few outages."""
    s = similar(rows, reason, promised, elapsed)
    if s is None:
        return None
    n = len(s["members"])
    near, everyone = _km(s["members"], elapsed), _km(s["pool"], elapsed)
    chances = [round(1 - _still(n, near, everyone, h), 4) for h in horizons]
    return {
        "chances": chances,
        "overall": [round(1 - survival_at(everyone, h), 4) for h in horizons],
        "back": [sum(1 for r in s["members"] if r[3] and r[2] - elapsed <= h) for h in horizons],
        "n": n,
        "widened": s["widened"],
    }


def load_baseline():
    """The cleaned 2018 recording (scripts/build_baseline.py), packaged beside this file."""
    return json.loads((pathlib.Path(__file__).parent / "baseline_2018.json").read_text(encoding="utf-8"))["rows"]


def pick_source(own, baseline, reason, elapsed):
    """Our own recording once it has enough outages like this one, the 2018 recording until then."""
    enough = sum(1 for r in own if r[0] == reason and r[2] > elapsed) >= OWN_MIN
    return ("recording", own) if enough else ("baseline_2018", baseline)
