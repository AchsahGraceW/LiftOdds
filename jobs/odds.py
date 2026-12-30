"""Odds a lift is back within a given time, from how similar outages really went.

Pure Python (no numpy) so it runs in a small Lambda. Checked against lifelines in tests.

Kaplan-Meier handles outages that are still open ("censored"): they count as "still out"
for as long as we have watched them, and then drop out of the risk set. Ignoring them would
make repairs look faster than they are.
"""
import math

GROUP_MIN = 10       # below this, use the bigger group and say so
SHRINK_WEIGHT = 10   # pull small groups toward the overall rate
PROMISE_BUCKETS = [(0, 2, "under 2 h"), (2, 8, "2 to 8 h"), (8, 24, "8 to 24 h"), (24, None, "over 24 h")]


def kaplan_meier(durations, ended):
    """durations: minutes each outage lasted (or has lasted so far). ended: True if repaired.
    Returns a step function as two lists: times (ascending) and S(t) just after each time.
    S(t) = chance an outage is STILL OUT after t minutes."""
    pairs = sorted(zip(durations, ended))
    at_risk = len(pairs)
    times, surv, s, i = [], [], 1.0, 0
    while i < len(pairs):
        t = pairs[i][0]
        events = removed = 0
        while i < len(pairs) and pairs[i][0] == t:
            events += 1 if pairs[i][1] else 0
            removed += 1
            i += 1
        if events:
            s *= 1 - events / at_risk
            times.append(t)
            surv.append(s)
        at_risk -= removed
    return times, surv


def survival_at(km, t):
    """S(t) from a kaplan_meier() result: chance still out after t minutes."""
    times, surv = km
    s = 1.0
    for ti, si in zip(times, surv):
        if ti <= t:
            s = si
        else:
            break
    return s


def chance_back_within(km, elapsed, more):
    """Already out `elapsed` minutes: chance it is back within `more` minutes.
    = 1 - S(elapsed + more) / S(elapsed). None if S(elapsed) is 0 (nothing that long in the data)."""
    s_e = survival_at(km, elapsed)
    if s_e <= 0:
        return None
    return 1 - survival_at(km, elapsed + more) / s_e


def still_out_curve(km, elapsed, minutes=60):
    """curve[m] = chance still out m minutes from now, m = 0..minutes, with curve[0] = 1.
    This is the input the browser's decide() function expects."""
    s_e = survival_at(km, elapsed)
    if s_e <= 0:
        return None
    return [round(survival_at(km, elapsed + m) / s_e, 4) for m in range(minutes + 1)]


def shrink(hits, n, overall, weight=SHRINK_WEIGHT):
    """(hits + weight*overall) / (n + weight). 31 of 40 with overall 0.70 -> 0.76."""
    return (hits + weight * overall) / (n + weight)


def wilson(hits, n, z=1.96):
    """95% range for a proportion. 31 of 40 -> about 0.62 to 0.88."""
    if n == 0:
        return (0.0, 1.0)
    p = hits / n
    d = 1 + z * z / n
    centre = (p + z * z / (2 * n)) / d
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
    return (max(0.0, centre - half), min(1.0, centre + half))


def promise_bucket(promised_hours):
    if promised_hours is None:
        return None
    for lo, hi, label in PROMISE_BUCKETS:
        if promised_hours >= lo and (hi is None or promised_hours < hi):
            return label
    return None


def pick_group(outages, reason, bucket):
    """Narrowest group with at least GROUP_MIN outages: reason+bucket, then reason, then all.
    Returns (label, members, note). members is [] if even 'all' is too small: give no odds."""
    tries = [
        (f"{reason}, promised {bucket}", lambda o: o["reason"] == reason and o["bucket"] == bucket),
        (reason, lambda o: o["reason"] == reason),
        ("all unplanned outages", lambda o: True),
    ]
    for i, (label, pred) in enumerate(tries):
        members = [o for o in outages if pred(o)]
        if len(members) >= GROUP_MIN:
            note = None if i == 0 else f"Fewer than {GROUP_MIN} similar outages, so this uses the bigger group: {label}."
            return label, members, note
    return None, [], f"Fewer than {GROUP_MIN} outages recorded, so no odds. Showing the MTA promise only."
