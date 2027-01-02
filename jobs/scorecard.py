"""Forecasts that use only what was known when the lift broke, and their scores (build plan Phase 8).

When an outage first appears, we save the chance it is back within 1, 3 and 6 hours and by the
promised time, using only outages that finished BEFORE that moment. When the result is known,
we score it with the Brier score: (chance - result)^2, lower is better.

Three methods are scored side by side:
  sign     "Trust the sign": 100% back by the promised time; 0% or 100% for the other times by
           comparing the promise with the horizon
  overall  every earlier outage that lasted this long, with no regard to reason or promise
  liftodds the 50 most similar earlier outages (jobs/model.py)

Until our own recording holds enough outages, "earlier outages" is the 2018 recording, which ended
years before any outage we forecast.
"""
from datetime import timedelta

from build_odds import outage_id
from model import PLANNED_REASONS, pick_source, predict

HORIZONS = [("1h", 60), ("3h", 180), ("6h", 360), ("promised", None)]
METHODS = ("sign", "overall", "liftodds")


def _promised_minutes(o):
    first = o["promises"][0][1]
    start = o["start"] or o["first_seen"]
    return (first - start).total_seconds() / 60 if first and start else None


def history_before(outages, t):
    """What we knew at time t, as model rows: outages that started before t, still open if they
    were still open then. Planned work is left out: it follows a schedule, not a repair."""
    rows = []
    for o in outages:
        start = o["start"] or o["first_seen"]
        if start >= t or o["reason"] in PLANNED_REASONS or not o.get("end_certain", True):
            continue
        ended = o.get("returned_at") is not None and o["returned_at"] <= t
        end = o["returned_at"] if ended else t
        rows.append((start, [o["reason"], _promised_minutes(o), (end - start).total_seconds() / 60, int(ended), outage_id(o)]))
    rows.sort(key=lambda r: r[0])
    return [r for _, r in rows]


def make_forecasts(o, all_outages, model_version, baseline=()):
    """Forecasts for outage o, made at the moment we first saw it."""
    made_at = o["first_seen"]
    elapsed = max(0.0, (made_at - (o["start"] or made_at)).total_seconds() / 60)
    promised = _promised_minutes(o)
    own = history_before([x for x in all_outages if x is not o], made_at)
    source, rows = pick_source(own, baseline, o["reason"], elapsed)
    asked = [(name, h if h is not None else (promised - elapsed if promised is not None else 0)) for name, h in HORIZONS]
    asked = [(name, more) for name, more in asked if more > 0]
    p = predict(rows, o["reason"], promised, elapsed, [more for _, more in asked])
    out = []
    for i, (name, more) in enumerate(asked):
        chances = {}
        # Trust the sign: back by the promise for sure; back within h minutes only if the promise is within h.
        if promised is not None:
            chances["sign"] = 1.0 if (name == "promised" or promised - elapsed <= more) else 0.0
        if p:
            chances["overall"], chances["liftodds"] = p["overall"][i], p["chances"][i]
        if chances:
            out.append({"outage": o, "made_at": made_at, "horizon_label": name, "horizon_min": round(more),
                        "sample_size": p["n"] if p else 0, "group": source, "model_version": model_version, "chances": chances})
    return out


def score(forecast, o, now):
    """Return {method: (came_true, brier)} once the result is known, else None."""
    deadline = forecast["made_at"] + timedelta(minutes=forecast["horizon_min"])
    back = o.get("returned_at")
    if back is not None and back <= deadline:
        result = 1
    elif now >= deadline and (back is None or back > deadline):
        if not o.get("end_certain", True) and back is not None:
            return None  # the end fell in a recording gap: we cannot tell
        result = 0
    else:
        return None
    return {m: (bool(result), round((c - result) ** 2, 5)) for m, c in forecast["chances"].items()}


def summarise(scored):
    """scored: list of (forecast, {method: (came_true, brier)}). Returns the scorecard numbers."""
    out = {"n": len(scored), "methods": {}, "calibration": []}
    for m in METHODS:
        rows = [(f["chances"][m], r[m]) for f, r in scored if m in r]
        if rows:
            out["methods"][m] = {"n": len(rows), "brier": round(sum(b for _, (_, b) in rows) / len(rows), 4)}
    # Calibration for Lift Odds: bins of 10 percentage points.
    bins = {}
    for f, r in scored:
        if "liftodds" not in r:
            continue
        c = f["chances"]["liftodds"]
        k = min(9, int(c * 10))
        b = bins.setdefault(k, [0, 0, 0.0])
        b[0] += 1
        b[1] += 1 if r["liftodds"][0] else 0
        b[2] += c
    for k in sorted(bins):
        n, hits, sum_c = bins[k]
        out["calibration"].append({"bin": f"{k * 10}-{k * 10 + 10}%", "n": n,
                                    "said": round(sum_c / n, 3), "happened": round(hits / n, 3)})
    lo = out["methods"].get("liftodds", {}).get("brier")
    others = [out["methods"][m]["brier"] for m in ("sign", "overall") if m in out["methods"]]
    out["beats_baselines"] = (lo is not None and others and all(lo < x for x in others)) or False
    return out
