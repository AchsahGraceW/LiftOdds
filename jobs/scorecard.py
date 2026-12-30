"""Forecasts made before the result, and their scores (build plan Phase 8).

When an outage first appears, we save the chance it is back within 1 hour, 3 hours and by the
promised time, using only outages that finished BEFORE that moment. When the result is known,
we score it with the Brier score: (chance - result)^2, lower is better.

Three methods are scored side by side:
  sign     "Trust the sign": 100% back by the promised time; 0% or 100% for 1h/3h by comparing
           the promise with the horizon
  overall  the same chance for every outage (overall rate, from earlier outages)
  liftodds our grouped Kaplan-Meier odds (from earlier outages)
"""
from datetime import timedelta

from odds import GROUP_MIN, chance_back_within, kaplan_meier, pick_group, promise_bucket

HORIZONS = [("1h", 60), ("3h", 180), ("promised", None)]
METHODS = ("sign", "overall", "liftodds")


def _minutes(o, now):
    end = o.get("returned_at") or now
    start = o["start"] or o["first_seen"]
    return (end - start).total_seconds() / 60


def _promised_minutes(o):
    first = o["promises"][0][1]
    start = o["start"] or o["first_seen"]
    return (first - start).total_seconds() / 60 if first and start else None


def history_before(outages, t):
    """What we knew at time t: outages that started before t, censored at t if still open then."""
    out = []
    for o in outages:
        start = o["start"] or o["first_seen"]
        if start >= t:
            continue
        ended = o.get("returned_at") is not None and o["returned_at"] <= t
        end = o["returned_at"] if ended else t
        out.append({
            "minutes": (end - start).total_seconds() / 60,
            "ended": ended,
            "reason": o["reason"],
            "bucket": promise_bucket((_promised_minutes(o) or 0) / 60 if _promised_minutes(o) is not None else None),
        })
    return out


def make_forecasts(o, all_outages, model_version):
    """Forecasts for outage o, made at the moment we first saw it."""
    made_at = o["first_seen"]
    hist = [h for h in history_before([x for x in all_outages if x is not o], made_at) if h["reason"] != "Planned Work"]
    start = o["start"] or o["first_seen"]
    elapsed = max(0.0, (made_at - start).total_seconds() / 60)
    promised = _promised_minutes(o)
    bucket = promise_bucket(promised / 60) if promised is not None else None
    label, members, note = pick_group(hist, o["reason"], bucket)
    overall_km = kaplan_meier([h["minutes"] for h in hist], [h["ended"] for h in hist]) if len(hist) >= GROUP_MIN else None
    group_km = kaplan_meier([m["minutes"] for m in members], [m["ended"] for m in members]) if members else None
    out = []
    for name, horizon in HORIZONS:
        more = horizon if horizon is not None else (promised - elapsed if promised is not None else None)
        if more is None or more <= 0:
            continue
        row = {"outage": o, "made_at": made_at, "horizon_label": name, "horizon_min": round(more),
               "sample_size": len(members), "group": label, "model_version": model_version, "chances": {}}
        # Trust the sign: back by the promise for sure; back within h minutes only if the promise is within h.
        if promised is not None:
            row["chances"]["sign"] = 1.0 if (name == "promised" or promised - elapsed <= more) else 0.0
        if overall_km:
            c = chance_back_within(overall_km, elapsed, more)
            if c is not None:
                row["chances"]["overall"] = round(c, 4)
        if group_km:
            c = chance_back_within(group_km, elapsed, more)
            if c is not None:
                row["chances"]["liftodds"] = round(c, 4)
        if row["chances"]:
            out.append(row)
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
