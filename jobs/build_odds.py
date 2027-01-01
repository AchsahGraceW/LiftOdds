"""Turn stitched outages into public/odds.json: the rows the model learns from, one per outage.

The app works out the odds itself from these rows (app/src/lib/model.ts), and every row carries
its outage ID, so any percentage on screen can be traced back to the exact outages behind it.
"""
from datetime import datetime, timezone

from model import MIN_SIMILAR, MODEL_VERSION, PLANNED_REASONS
from odds import wilson
from stitch import promise_errors


def outage_id(o):
    return f"{o['lift']}@{o['start'].astimezone(timezone.utc):%Y%m%dT%H%MZ}" if o["start"] else f"{o['lift']}@unknown"


def to_record(o, now):
    """Flatten a stitched outage into what the odds and the history page need."""
    end = o.get("returned_at")
    start = o["start"] or o["first_seen"]
    dur = ((end or now) - start).total_seconds() / 60
    first_promise = o["promises"][0][1]
    promised = round((first_promise - start).total_seconds() / 60) if first_promise else None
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
        "promised_min": promised,
        "promises": [[at.isoformat(), p.isoformat() if p else None] for at, p in o["promises"]],
    }
    errs = promise_errors(o)
    if errs:
        rec.update(errs)
    return rec


def build(finished, still_open, now=None):
    now = now or datetime.now(timezone.utc)
    recs = [to_record(o, now) for o in finished + still_open]
    # Planned work has a schedule, not a repair: keep it out of repair odds.
    usable = [r for r in recs if r["end_certain"] and r["reason"] not in PLANNED_REASONS]
    excluded = {
        "planned_work": sum(r["reason"] in PLANNED_REASONS for r in recs),
        "end_uncertain": sum(not r["end_certain"] for r in recs),
    }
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
        "min_similar": MIN_SIMILAR,
        "counts": {"outages": len(recs), "usable": len(usable), "finished": sum(r["ended"] for r in usable),
                   "still_open": sum(not r["ended"] for r in usable), "excluded": excluded},
        "promises": promise_stats,
        "rows": [[r["reason"], r["promised_min"], round(r["minutes"]), int(r["ended"]), r["id"]]
                 for r in sorted(usable, key=lambda r: (r["start"], r["id"]))],
    }, recs


def _median(xs):
    xs = sorted(xs)
    if not xs:
        return None
    m = len(xs) // 2
    return xs[m] if len(xs) % 2 else round((xs[m - 1] + xs[m]) / 2, 1)
