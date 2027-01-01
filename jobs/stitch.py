"""Stitch minute snapshots of the MTA outage feed into outages.

One outage = one lift ID plus one start time, followed from snapshot to snapshot until it
has been missing from two good checks in a row.

Rules (from the build plan, Phase 3 step 1):
- A failed check proves nothing: it neither continues nor ends an outage.
- Gone for one good check is a flicker, not a repair.
- Every version of the promised return time is kept.
- Outages already open at the first good check, or first seen after a gap, are marked
  seen_from_start=False and are left out of promise statistics, because their first promise
  may never have been seen.
- If the recording has a gap longer than GAP_MINUTES, an outage that ended inside it is
  marked end_certain=False.
- If a lift's start time is edited while it is out, the two records are joined.
"""
from datetime import timedelta

from feed import is_current, is_step_free_lift, parse_time

GAP_MINUTES = 10
MISSES_TO_CLOSE = 2


def _new(lift, start, row, at, seen_from_start):
    return {
        "lift": lift,
        "start": start,
        "reason": row["reason"],
        "first_seen": at,
        "last_seen": at,
        "seen_from_start": seen_from_start,
        "promises": [(at, parse_time(row["estimatedreturntoservice"]))],
        "start_edits": [],
        "misses": 0,
        "first_miss": None,
        "end_certain": True,
    }


def stitch(polls):
    """polls: list of (at, rows or None), oldest first. at is an aware datetime.
    rows=None means the check failed (network, empty, schema drift).

    Returns (finished, still_open). Each outage dict has 'returned_at': the first good
    check where it was missing (the repair happened between last_seen and returned_at).
    """
    live, done = {}, []
    prev_ok = None  # time of the previous good check
    for at, rows in polls:
        if rows is None:
            continue
        gap = prev_ok is not None and (at - prev_ok) > timedelta(minutes=GAP_MINUTES)
        now = {}
        for r in rows:
            if is_step_free_lift(r) and is_current(r):
                now.setdefault(r["equipment"], {})[r["outagedate"]] = r

        for lift, by_start in now.items():
            for start_s, r in by_start.items():
                start = parse_time(start_s)
                key = (lift, start)
                o = live.get(key)
                if o is None:
                    # Start time edited while out: same lift, open outage, not seen in this check.
                    other = [k for k in live if k[0] == lift and k[1] not in {parse_time(s) for s in by_start}]
                    if other:
                        o = live.pop(other[0])
                        o["start_edits"].append((at, o["start"], start))
                        o["start"] = start
                        live[key] = o
                    else:
                        o = live[key] = _new(lift, start, r, at, seen_from_start=prev_ok is not None and not gap)
                eta = parse_time(r["estimatedreturntoservice"])
                if eta != o["promises"][-1][1]:
                    o["promises"].append((at, eta))
                o["reason"] = r["reason"]
                o["last_seen"], o["misses"], o["first_miss"] = at, 0, None

        seen = {(lift, parse_time(s)) for lift, by_start in now.items() for s in by_start}
        for key in [k for k in live if k not in seen]:
            o = live[key]
            o["misses"] += 1
            if o["misses"] == 1:
                o["first_miss"] = at
                o["end_certain"] = not gap
            if o["misses"] >= MISSES_TO_CLOSE:
                o["returned_at"] = o["first_miss"]
                done.append(live.pop(key))
        prev_ok = at
    return done, list(live.values())


def promise_errors(o):
    """Minutes late (+) or early (-) against the first and last promise, for a finished outage."""
    if "returned_at" not in o or not o["seen_from_start"]:
        return None
    first, last = o["promises"][0][1], o["promises"][-1][1]
    if first is None or last is None:
        return None
    back = o["returned_at"]
    return {
        "first_error_min": round((back - first).total_seconds() / 60, 1),
        "last_error_min": round((back - last).total_seconds() / 60, 1),
        "changes": len(o["promises"]) - 1,
        "promised_hours": round((first - o["start"]).total_seconds() / 3600, 2) if o["start"] else None,
    }
