"""Would Lift Odds have helped? Replay real 2018 outages it had never seen and keep score.

    python scripts/backtest.py --tune     # choose the model's two numbers, on the early weeks only
    python scripts/backtest.py            # the real test, on the later weeks; writes the results

The split is by time, like real life: the model knows only outages that began before the split,
each as it stood at that moment (still open = still open). It then answers riders who turn up
during later outages, one every 30 minutes for as long as the lift stays out (first 12 hours).

Two questions:
  1. Are the chances honest? Brier score and calibration, against two simpler methods.
  2. Do the verdicts save time? Each rider follows the advice and we count the minutes really lost,
     using when the lift really came back.

Uses jobs/model.py, the code that runs in production. Writes app/public/data/backtest.json.
"""
import argparse
import json
import pathlib
import random
import sys
from datetime import datetime, timedelta, timezone
from multiprocessing import Pool

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "jobs"))
import model  # noqa: E402

TUNE_SPLIT = datetime(2018, 3, 25, tzinfo=timezone.utc)   # tuning: learn before this...
TEST_SPLIT = datetime(2018, 4, 16, tzinfo=timezone.utc)   # ...check up to this. Final test: after it.
ARRIVE_EVERY, ARRIVE_UNTIL = 30, 12 * 60
HORIZONS = [30, 60, 180, 360]
REROUTES = [10, 20, 30, 45, 60]
CLOSE_CALL, MAX_WAIT = 5, 60
WORKERS = 6


def decide(still, reroute):
    """Same rule as app/src/lib/decide.ts. still[m] = chance it is still out m minutes from now."""
    best_wait, best_cost, waited = 0, reroute, 0.0
    for w in range(1, min(len(still) - 1, MAX_WAIT) + 1):
        waited += (still[w - 1] + still[w]) / 2
        cost = waited + still[w] * reroute
        if cost < best_cost - 1e-9:
            best_wait, best_cost = w, cost
    saved = reroute - best_cost
    say = "GO" if best_wait == 0 else "WAIT" if saved >= CLOSE_CALL else "CLOSE CALL"
    return say, best_wait


def lost(wait, reroute, left):
    """Minutes really lost by waiting up to `wait`, then leaving, when the lift took `left` more."""
    return left if left <= wait else wait + reroute


def start_of(row):
    return datetime.strptime(row[4].split("@")[1], "%Y%m%dT%H%MZ").replace(tzinfo=timezone.utc)


def known_at(rows, t):
    """The outages that had begun by t, exactly as they looked at t."""
    out = []
    for r in rows:
        begun = start_of(r)
        if begun >= t:
            break
        age = (t - begun).total_seconds() / 60
        out.append(r if r[2] <= age else [r[0], r[1], round(age), 0, r[4]])
    return out


_train = None


def _init(train, settings):
    global _train
    _train = train
    for k, v in settings.items():
        setattr(model, k, v)


def replay(row):
    """Every rider who turns up during one outage: what we said, and what happened."""
    reason, promised, lasted, _, oid = row
    riders = []
    for elapsed in range(5, min(lasted, ARRIVE_UNTIL), ARRIVE_EVERY):
        left, sign_left = lasted - elapsed, promised - elapsed
        horizons = HORIZONS + ([sign_left] if sign_left > 0 else [])
        p = model.predict(_train, reason, promised, elapsed, list(range(MAX_WAIT + 1)) + horizons)
        if p is None:
            riders.append({"answered": False})
            continue
        still = [1 - c for c in p["chances"][:MAX_WAIT + 1]]
        names = [str(h) for h in HORIZONS] + (["sign"] if sign_left > 0 else [])
        checks = [(name, p["chances"][MAX_WAIT + 1 + i], p["overall"][MAX_WAIT + 1 + i],
                   1.0 if 0 < sign_left <= h else 0.0, int(left <= h)) for i, (name, h) in enumerate(zip(names, horizons))]
        trips = {}
        for r in REROUTES:
            say, wait = decide(still, r)
            trips[r] = {"say": say, "liftodds": lost(wait, r, left), "leave": r, "stay": left,
                        # Trusting the sign: wait if it promises less than the other way costs, and
                        # leave when the promised time passes. If it has already passed, leave.
                        "sign": lost(sign_left, r, left) if 0 < sign_left <= r else r,
                        "perfect": min(left, r)}
        riders.append({"answered": True, "n": p["n"], "checks": checks, "trips": trips})
    # One clock time to plan around, for the first rider: the sign's, or our "50% chance by".
    half = model.time_for(_train, reason, promised, 5, 0.5)
    guess = None if half is None or lasted <= 5 else {"liftodds": abs(half - (lasted - 5)), "sign": abs(promised - lasted)}
    return {"id": oid, "reason": reason, "riders": riders, "guess": guess}


def run(train, test, settings=None, pool=None):
    args = dict(initializer=_init, initargs=(train, settings or {}))
    with Pool(WORKERS, **args) as p:
        return p.map(replay, test, chunksize=16)


def brier(results, which):
    """Average squared error of one method over every check. which: 1 = Lift Odds, 2 = overall, 3 = sign."""
    errs = [(c[which] - c[4]) ** 2 for o in results for r in o["riders"] if r["answered"] for c in r["checks"]]
    return sum(errs) / len(errs)


def ranges(results, stats, rounds=400, seed=7):
    """95% ranges by resampling whole outages: riders in the same outage are not independent."""
    rng, draws = random.Random(seed), {k: [] for k in stats}
    for _ in range(rounds):
        sample = rng.choices(results, k=len(results))
        for k, f in stats.items():
            draws[k].append(f(sample))
    return {k: [sorted(v)[int(rounds * 0.025)], sorted(v)[int(rounds * 0.975)]] for k, v in draws.items()}


def sums(results):
    """Per-outage totals, so that resampling 400 times stays quick."""
    out = []
    for o in results:
        t = {"n": 0, "trips": 0, "lo": 0.0, "ov": 0.0, "si": 0.0}
        t.update({f"{m}|{r}": 0 for m in ("liftodds", "leave", "stay", "sign", "perfect") for r in REROUTES})
        for rider in o["riders"]:
            if not rider["answered"]:
                continue
            t["trips"] += 1
            for _, lo, ov, si, y in rider["checks"]:
                t["n"] += 1
                t["lo"] += (lo - y) ** 2
                t["ov"] += (ov - y) ** 2
                t["si"] += (si - y) ** 2
            for r in REROUTES:
                for m in ("liftodds", "leave", "stay", "sign", "perfect"):
                    t[f"{m}|{r}"] += rider["trips"][r][m]
        out.append(t)
    return out


def ratio(a, b):
    return lambda s: sum(x[a] for x in s) / max(1, sum(x[b] for x in s))


def tune(rows):
    train = known_at(rows, TUNE_SPLIT)
    test = [r for r in rows if TUNE_SPLIT <= start_of(r) < TEST_SPLIT]
    test = test[::3]  # every third outage: enough to rank settings, and quick
    print(f"tuning on {len(train)} outages, checking on {len(test)} (none from the final test)")
    for similar in (30, 50, 100, 200):
        for weight in (0, 10, 30):
            res = run(train, test, {"SIMILAR": similar, "SHRINK_WEIGHT": weight})
            s = sums(res)
            mins = {r: round(ratio(f"liftodds|{r}", "trips")(s), 2) for r in REROUTES}
            print(f"  similar={similar:3d} shrink={weight:2d}  Brier {brier(res, 1):.4f} (overall {brier(res, 2):.4f}, sign {brier(res, 3):.4f})  minutes lost {mins}", flush=True)


def final(rows):
    train = known_at(rows, TEST_SPLIT)
    test = [r for r in rows if start_of(r) >= TEST_SPLIT]
    res = run(train, test)
    s = sums(res)
    riders = [r for o in res for r in o["riders"]]
    answered = [r for r in riders if r["answered"]]
    checks = [c for r in answered for c in r["checks"]]
    stats = {"liftodds": ratio("lo", "n"), "overall": ratio("ov", "n"), "sign": ratio("si", "n"),
             "beats_overall_by": lambda x: ratio("ov", "n")(x) - ratio("lo", "n")(x)}
    for r in REROUTES:
        for m in ("sign", "leave", "stay"):
            stats[f"saved_vs_{m}|{r}"] = lambda x, r=r, m=m: ratio(f"{m}|{r}", "trips")(x) - ratio(f"liftodds|{r}", "trips")(x)
    ci = ranges(s, stats)
    bins = {}
    for c in checks:
        bins.setdefault(min(9, int(c[1] * 10)), []).append(c)
    by_horizon = {}
    for name in [str(h) for h in HORIZONS] + ["sign"]:
        cs = [c for c in checks if c[0] == name]
        by_horizon[name] = {
            "n": len(cs), "back": sum(c[4] for c in cs),
            **{m: round(sum((c[i] - c[4]) ** 2 for c in cs) / len(cs), 4) for m, i in (("liftodds", 1), ("overall", 2), ("sign", 3))},
            # "Can I plan on this lift by then?" Yes at 50% or more. How often was that plan wrong?
            "wrong": {m: sum((c[i] >= 0.5) != bool(c[4]) for c in cs) for m, i in (("liftodds", 1), ("overall", 2), ("sign", 3))},
            # The costly mistakes: a needless detour (said no, it was back) and a wasted trip (said yes, still out).
            "needless_detour": {m: sum(c[i] < 0.5 and c[4] == 1 for c in cs) for m, i in (("liftodds", 1), ("sign", 3))},
            "stranded": {m: sum(c[i] >= 0.5 and c[4] == 0 for c in cs) for m, i in (("liftodds", 1), ("sign", 3))},
            # "You can rely on it": we only say so at 90% or more. The sign says so whenever its time has come.
            "rely": {m: {"said": sum(c[i] >= 0.9 for c in cs), "right": sum(c[i] >= 0.9 and c[4] == 1 for c in cs)}
                     for m, i in (("liftodds", 1), ("sign", 3))},
        }
    trips = []
    for r in REROUTES:
        says = [a["trips"][r]["say"] for a in answered]
        row = {"reroute": r, **{m: round(ratio(f"{m}|{r}", "trips")(s), 1) for m in ("liftodds", "sign", "leave", "stay", "perfect")},
               "said": {w: says.count(w) for w in ("GO", "WAIT", "CLOSE CALL")}}
        waits = [a["trips"][r] for a in answered if a["trips"][r]["say"] == "WAIT"]
        row["wait_right"] = sum(w["liftodds"] < r for w in waits)
        row["saved_range95"] = {m: [round(x, 1) for x in ci[f"saved_vs_{m}|{r}"]] for m in ("sign", "leave", "stay")}
        trips.append(row)
    guesses = [o["guess"] for o in res if o["guess"]]
    err = sorted(r[2] - r[1] for r in test)
    promise = {"n": len(test), "back_by_promise": sum(e <= 0 for e in err),
               "median_error_min": err[len(err) // 2], "off_by_over_1h": sum(abs(e) > 60 for e in err),
               "over_1h_early": sum(e < -60 for e in err), "over_1h_late": sum(e > 60 for e in err)}
    doc = {
        "model_version": model.MODEL_VERSION, "settings": {"similar": model.SIMILAR, "shrink": model.SHRINK_WEIGHT},
        "learned_from": {"outages": len(train), "until": TEST_SPLIT.date().isoformat()},
        "tested_on": {"outages": len(test), "from": TEST_SPLIT.date().isoformat(), "to": start_of(test[-1]).date().isoformat(),
                      "riders": len(riders), "answered": len(answered), "checks": len(checks)},
        "brier": {k: {"score": round(f(s), 4), "range95": [round(x, 4) for x in ci[k]]} for k, f in list(stats.items())[:4]},
        "by_horizon": by_horizon,
        "calibration": [{"bin": f"{k * 10}-{k * 10 + 10}%", "n": len(v), "said": round(sum(c[1] for c in v) / len(v), 3),
                         "happened": round(sum(c[4] for c in v) / len(v), 3)} for k, v in sorted(bins.items())],
        "trips": trips, "promise": promise,
        "typical_miss_min": {m: sorted(g[m] for g in guesses)[len(guesses) // 2] for m in ("liftodds", "sign")},
        "source": "https://www.jeremiak.com/blog/mta-elevator-estimated-return/",
    }
    out = ROOT / "app" / "public" / "data" / "backtest.json"
    out.write_text(json.dumps(doc, indent=1) + "\n", encoding="utf-8", newline="\n")
    print(json.dumps({k: v for k, v in doc.items() if k != "calibration"}, indent=1))
    for c in doc["calibration"]:
        print(f"  said {c['said']:.0%}  happened {c['happened']:.0%}  (n={c['n']})")


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--tune", action="store_true")
    a = ap.parse_args()
    data = model.load_baseline()
    (tune if a.tune else final)(data)
