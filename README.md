# Lift Odds

A New York subway lift is out and the sign gives a return time. Should you wait, or go another way?

Lift Odds answers with one of three words, **WAIT**, **GO** or **CLOSE CALL**, plus the reason and the number of past outages behind it. The odds come from our own minute-by-minute recording of the MTA outage feed, so we can see what was promised and when each lift really came back.

Built for the AWS Amplify Your Ideas Competition. Category: `#daily-life-enhancement`.

> Not affiliated with the MTA. Data obtained from MTA servers and stored on our own. No location, account or tracking data is collected.

## Status

| Phase | What | State |
|---|---|---|
| 0 | Repo, app scaffold, Amplify setup and proof | Skill installed and proof saved; Amplify deploy needs AWS sign-in |
| 1 | Recorder (MTA feed every minute to S3) | Code and tests done, not yet deployed |
| 2 | Lift and station map | Done: 398 lifts, 366 by rule, 32 hand-drafted, 20-row check passed |
| 3 | Outage history and odds | Code and tests done (stitch, promise errors, Kaplan-Meier checked against lifelines, shrinkage, 95% ranges). Real odds need recorded outages; the story checkpoint runs at about 50 finished outages |
| 4 | Step-free route engine | Level B engine and tests done; 383 of 398 lifts matched to a platform side. Level A (rider picks extra minutes) ships with the screens. The 20-route MTA planner check is in `data/route_check.md` and needs filling in by hand |
| 5 | Wait-or-go decision | Done: `decide()`, safety rules and hand-written wording, all in the browser; the plan's three worked examples and every required property have tests |
| 6 | Database and API | Migration, settle job and service_role writer done with tests (publishing survives a database failure). Applying the migration needs Docker (`aws amplifygen3 local run`) or a deploy |
| 7 | Screens | Done: home ("My lift is out"), answer screen, replay of a real outage, about. 7 browser journeys pass in Edge (verdict, close call, stale data, missing odds, empty feed, replay label, keyboard only). Screen reader and slow-3G checks on a real phone still to do |
| 8 | Public scorecard | Done: forecasts written once to S3 before the result, Brier scores against "trust the sign" and "overall average", calibration table, last 20 forecasts with misses, exclusions. Shows "no forecasts checked yet" until real data exists |
| 9 | Real users | Kit ready in `docs/user-research/` (who to ask, message, questions, session and consent templates). Outreach is a person-to-person task for Afreen; no sessions yet |
| 10 | Testing and hardening | Done locally: 54 Python tests, 39 unit tests, 18 browser tests (every "break it" row, offline, axe with no serious issues, 200% zoom, first load under 200 KB), time zones, secret scan clean, uptime workflow, runbook. The 48-hour hands-off run starts after deploy |
| 11 | Submission | Article draft, video script and checklist ready in `docs/submission/`. Numbers marked `[[FILL]]` come from the real recording |

## Layout

```
app/          React + TypeScript + Vite site (static, deployed on Amplify)
jobs/         Python Lambda jobs: recorder, stitch, odds, score
infra/        AWS SAM template for the recorder and settle jobs
data/         Lift map, route files, SOURCES.md
migrations/   Amplify Postgres migrations (SQL)
scripts/      One-off data tools (feed sampling, downloads)
tests/        Saved feed samples and tests
proof/        Amplify skill install and session logs
```

## Run the tests

Python 3.12 or later:

```bash
python -m venv .venv
.venv/Scripts/python -m pip install -r requirements-dev.txt   # Windows
# .venv/bin/python -m pip install -r requirements-dev.txt     # macOS / Linux
.venv/Scripts/python -m unittest discover -s tests -v
```

App:

```bash
cd app
npm install
npm run build
```

## Rebuild the data

```bash
python scripts/download_data.py      # fetches every source into data/raw/<date>/, updates data/manifest.json
python scripts/build_liftmap.py      # writes data/lifts.json and app/public/data/stations.json
python scripts/sample_check.py 20    # 20 random lifts beside their MTA text, for a hand check
```

## Data sources

See [data/SOURCES.md](data/SOURCES.md).

## Licence

MIT. See [LICENSE](LICENSE).
