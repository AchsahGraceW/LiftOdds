# Lift Odds

A New York subway lift is out and the sign gives a return time. Can you rely on it?

For a wheelchair user that sign decides the whole trip, and it is typically off by almost 4 hours. Lift Odds puts the real odds beside it, from how similar repairs really went:

- **Need it later?** PROBABLY BACK, MAYBE or PLAN ANOTHER WAY, by the time you need it.
- **Need it now?** WAIT, GO or CLOSE CALL, with a "leave by" time.
- **Going somewhere?** Check every lift at your stations, there and back, including work the MTA has booked but not started.
- **At a station?** Pick your train and see its lifts from street to platform, which are out, and when each will probably be back. Save the stations you use.
- **Choosing a station?** See how often its lifts break, month by month for two years, and which stations with lifts are close by.

Every answer shows the number of past outages behind it.

![The Lift Odds home page](docs/screenshots/home.png)

## Does it work?

Tested on 1,169 real outages from April and May 2018, after learning only from earlier ones (`python scripts/backtest.py`):

| | The sign | Lift Odds |
|---|---|---|
| Typical miss, when a lift goes out | 3 h 57 min | **1 h 20 min** |
| "Will it be back in 6 hours?" answered wrong | 39% | **19%** |
| Right when it says the lift will be back in 6 hours | 85% | **96%** |
| Brier score, 49,433 forecasts (lower is better) | 0.279 | **0.142** |

What it does not do: save time on the platform. Lifts rarely return within the hour, so "now" is nearly always GO. A plain average of all past outages is also wrong 19% of the time at 6 hours; matching similar outages improves the Brier score from 0.158 to 0.142. The app's scorecard page shows all of this.

The outages, promises and return times are real. The riders are simulated: one every 30 minutes while each lift was out.

Built for the AWS Amplify Your Ideas Competition. Category: `#daily-life-enhancement`.

> Not affiliated with the MTA. Data obtained from MTA servers and stored on our own. No location, account or tracking data is collected.

## Status

| Phase | What | State |
|---|---|---|
| 0 | Repo, app scaffold, Amplify setup and proof | Skill installed and proof saved; Amplify deploy needs AWS sign-in |
| 1 | Recorder (MTA feed every minute to S3) | Code and tests done, not yet deployed |
| 2 | Lift and station map | Done: 398 lifts, 366 by rule, 32 hand-drafted, 20-row check passed |
| 3 | Outage history and odds | Done: 3,333 real 2018 outages as the starting point, `similar50-v2` model, tested on 1,169 unseen outages. Switches to our own recording once it holds 50 similar outages |
| 4 | Step-free route engine | Level B engine and tests done; 383 of 398 lifts matched to a platform side. Level A (rider picks extra minutes) ships with the screens. The 20-route MTA planner check is in `data/route_check.md` and needs filling in by hand |
| 5 | Wait-or-go decision | Done: `decide()`, safety rules and hand-written wording, all in the browser; the plan's three worked examples and every required property have tests |
| 6 | Database and API | Migration, settle job and service_role writer done with tests (publishing survives a database failure). Applying the migration needs Docker (`aws amplifygen3 local run`) or a deploy |
| 7 | Screens | Done: home, check my trip (there and back, plus booked work), lift (now and later), replay of 1,114 real outages with the real result, about. Screen reader and slow-3G checks on a real phone still to do |
| 8 | Public scorecard | Done: the test on real outages, then live forecasts written once before the result and scored against "trust the sign" and "overall average" |
| 9 | Real users | Kit ready in `docs/user-research/` (who to ask, message, questions, session and consent templates). Outreach is a person-to-person task for Afreen; no sessions yet |
| 10 | Testing and hardening | Done locally: 72 Python tests, 81 unit tests, 34 browser tests (every "break it" row, offline, axe with no serious issues, 200% zoom, first load under 200 KB), uptime workflow, runbook. The 48-hour hands-off run starts after deploy |
| 11 | Submission | Article, video script and checklist in `docs/submission/`. `[[FILL]]` marks what still needs the live site, the bill or a real rider |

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
npm test
npx playwright test
```

## Rebuild the evidence

```bash
python scripts/download_data.py --only outages_2018   # the 2018 recording (CC BY 4.0)
python scripts/build_baseline.py                      # clean it; every dropped row is counted
python scripts/backtest.py                            # about 30 seconds on 6 cores; add --tune to see how the settings were chosen
python scripts/then_and_now.py                        # MTA yearly totals: is 2018 still a fair guide?
python scripts/build_places.py                        # each station's breakdowns, hours out and location
python scripts/build_model_cases.py                   # after changing jobs/model.py, so the browser version is checked against it
```

## Record without AWS

```bash
python scripts/record_local.py     # saves the live MTA feed every minute until you stop it
python scripts/settle_local.py     # turns the recording into odds, history and scored forecasts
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

MIT. See [LICENSE](LICENSE). The Geist font is under the SIL Open Font License 1.1. The icons and the lift drawing are our own.
