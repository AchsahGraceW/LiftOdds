# Lift Odds

A New York subway lift is out and the sign gives a return time. Should you wait, or go another way?

Lift Odds answers with one of three words, **WAIT**, **GO** or **CLOSE CALL**, plus the reason and the number of past outages behind it. The odds come from our own minute-by-minute recording of the MTA outage feed, so we can see what was promised and when each lift really came back.

Built for the AWS Amplify Your Ideas Competition. Category: `#daily-life-enhancement`.

> Not affiliated with the MTA. Data obtained from MTA servers and stored on our own. No location, account or tracking data is collected.

## Status

| Phase | What | State |
|---|---|---|
| 0 | Repo, app scaffold, Amplify setup and proof | In progress: needs AWS account steps |
| 1 | Recorder (MTA feed every minute to S3) | Code and tests done, not yet deployed |
| 2 | Lift and station map | Not started |
| 3 | Outage history and odds | Not started |
| 4 | Step-free route engine | Not started |
| 5 | Wait-or-go decision | Not started |
| 6 | Database and API | Not started |
| 7 | Screens | Not started |
| 8 | Public scorecard | Not started |
| 9 | Real users | Not started |
| 10 | Testing and hardening | Not started |
| 11 | Submission | Not started |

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

## Data sources

See [data/SOURCES.md](data/SOURCES.md).

## Licence

MIT. See [LICENSE](LICENSE).
