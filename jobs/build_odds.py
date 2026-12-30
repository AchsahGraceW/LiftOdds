"""Turn stitched outages into public/odds.json: one survival curve per group, traceable to outages.

Each group lists the outage IDs behind it, so any percentage on screen can be traced back.
"""
from datetime import datetime, timezone

from odds import GROUP_MIN, PROMISE_BUCKETS, kaplan_meier, promise_bucket, survival_at, wilson
from stitch import promise_errors

MODEL_VERSION = "km-v1"
CURVE_MINUTES = [0, 5, 10, 15, 20, 30, 45, 60, 90, 120, 180, 240, 360, 480, 720, 1440, 2880, 4320, 10080]


def outage_id(o):
    return f"{o['lift']}@{o['start'].astimezone(timezone.utc):%Y%m%dT%H%MZ}" if o["start"] else f"{o['lift']}@unknown"


def to_record(o, now):
    """Flatten a stitched outage into what the odds and the history page need."""
    end = o.get("returned_at")
    start = o["start"] or o["first_seen"]
    dur = ((end or now) - start).total_seconds() / 60
    first_promise = o["promises"][0][1]
    promised_h = (first_promise - start).total_seconds() / 3600 if first_promise and start else None
    rec = {
        "id": outage_id(o),
        "lift": o["lift"],
        "reason": o["reason"],
        "start": start.isoformat(),
        "returned_at": end.isoformat() if end else None,
        "minutes": round(dur, 1),
        "ended": end is not None,
        "end_certain": o.get("end_certain", True),
        "seen_from_start": o["seen_from_start"],
        "bucket": promise_bucket(promised_h),
        "promises": [[at.isoformat(), p.isoformat() if p else None] for at, p in o["promises"]],
    }
    errs = promise_errors(o)
    if errs:
        rec.update(errs)
    return rec


def group_curve(members):
    km = kaplan_meier([m["minutes"] for m in members], [m["ended"] for m in members])
    return [[t, round(survival_at(km, t), 4)] for t in CURVE_MINUTES]


def build(finished, still_open, now=None, excluded_planned=True):
    now = now or datetime.now(timezone.utc)
    recs = [to_record(o, now) for o in finished + still_open]
    # Planned work has a schedule, not a repair: keep it out of repair odds.
    usable = [r for r in recs if r["end_certain"] and not (excluded_planned and r["reason"] == "Planned Work")]
    excluded = {
        "planned_work": sum(r["reason"] == "Planned Work" for r in recs),
        "end_uncertain": sum(not r["end_certain"] for r in recs),
    }
    groups = {"all": {"label": "all unplanned outages", "n": len(usable), "ids": [r["id"] for r in usable]}}
    if len(usable) >= GROUP_MIN:
        groups["all"]["curve"] = group_curve(usable)
    for reason in sorted({r["reason"] for r in usable}):
        ms = [r for r in usable if r["reason"] == reason]
        g = {"label": reason, "n": len(ms), "ids": [m["id"] for m in ms]}
        if len(ms) >= GROUP_MIN:
            g["curve"] = group_curve(ms)
        groups[reason] = g
        for _, _, b in PROMISE_BUCKETS:
            mb = [m for m in ms if m["bucket"] == b]
            key = f"{reason}|{b}"
            gb = {"label": f"{reason}, promised {b}", "n": len(mb), "ids": [m["id"] for m in mb]}
            if len(mb) >= GROUP_MIN:
                gb["curve"] = group_curve(mb)
            groups[key] = gb

    on_time = [r for r in usable if r["ended"] and "first_error_min" in r]
    hits = sum(r["first_error_min"] <= 0 for r in on_time)
    promise_stats = {
        "n": len(on_time),
        "back_by_first_promise": hits,
        "share": round(hits / len(on_time), 3) if on_time else None,
        "range95": [round(x, 3) for x in wilson(hits, len(on_time))] if on_time else None,
        "median_first_error_min": _median([r["first_error_min"] for r in on_time]),
    }
    return {
        "model_version": MODEL_VERSION,
        "built_at": now.isoformat(),
        "group_min": GROUP_MIN,
        "curve_minutes": CURVE_MINUTES,
        "counts": {"outages": len(recs), "usable": len(usable), "finished": sum(r["ended"] for r in usable),
                   "still_open": sum(not r["ended"] for r in usable), "excluded": excluded},
        "promises": promise_stats,
        "groups": groups,
    }, recs


def _median(xs):
    xs = sorted(xs)
    if not xs:
        return None
    m = len(xs) // 2
    return xs[m] if len(xs) % 2 else round((xs[m - 1] + xs[m]) / 2, 1)
