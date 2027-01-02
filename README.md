# Lift Odds

**Try it: https://lift-odds.amplify.app**

[![The home page: My lift is out, a box to search for a station, and a drawing of a wheelchair user inside a broken lift](docs/screenshots/web/home.jpg)](https://lift-odds.amplify.app)

A New York subway lift is out and the sign gives a return time. Can you rely on it?

For a wheelchair user that sign decides the whole trip, and it is typically off by almost 4 hours. Lift Odds puts the real odds beside it, from how similar repairs really went:

- **Need it later?** PROBABLY BACK, MAYBE or PLAN ANOTHER WAY, by the time you need it.
- **Need it now?** WAIT, GO or CLOSE CALL, with a "leave by" time.
- **Travelling later today?** The lift forecast shows the whole city on one map, for any time in the next 24 hours. Drag the time and watch which lifts come back.
- **Going somewhere?** Check every lift at your stations, there and back, including work the MTA has booked but not started.
- **At a station?** Pick your train and see its lifts from street to platform, which are out, and when each will probably be back. Save the stations you use.
- **Choosing a station?** See how often its lifts break, month by month for two years, and which stations with lifts are close by.

Then it helps you act on the answer: drag to the time you need the lift, save a calendar reminder to check again, or hold up a card in large words that asks station staff for a step-free way.

Every answer shows the number of past outages behind it. When there are too few, it says so and gives no odds.

**Contents:** [Take a look](#take-a-look) · [Does it work?](#does-it-work) · [Not only New York](#it-is-not-only-new-york) · [How it works](#how-it-works) · [Running on AWS](#running-on-aws) · [Status](#status) · [Run the tests](#run-the-tests)

## Take a look

Every picture below is the live site on 2 January 2027, not a mock-up.

**The whole city, for any time in the next 24 hours.** This is 9:30 PM that evening: one lift probably still out, and six where there are too few similar outages, so the app gives no odds.

![The lift forecast for 9:30 PM: a slider, a map of the subway with one station marked probably out, and the counts 1 probably out, 0 may be back, 0 probably back, 6 we cannot say](docs/screenshots/forecast.png)

| Start here | One lift | How it ended |
|---|---|---|
| ![The home page on a phone](docs/screenshots/home.png) | ![A time slider with the sign's time marked on it, and the answer Plan another way: 41% chance it is back by 4:20 PM](docs/screenshots/verdict.png) | ![What really happened: it came back at 3:27 PM, 5.6 hours before the sign said](docs/screenshots/replay.png) |
| Search for your station | The odds for the time you need, with the sign's time marked. This one is a replay of a real outage | The same lift: back 5.6 hours before the sign said |

| A trip | A station | The scorecard |
|---|---|---|
| ![A trip page: no lift reported out, and the work already booked at these stations](docs/screenshots/trip.png) | ![The page for Flushing Av with its trains, and no lift reported out](docs/screenshots/station.png) | ![The scorecard: the sign is typically 4 hours out, Lift Odds 1.3 hours](docs/screenshots/scorecard.png) |
| Every lift you need, there and back | Its lifts, its record, and the trains they serve | How often we were right, in public |

<details>
<summary>On a computer, in dark mode</summary>

<br/>

| The forecast, that morning in New York | A lift in Boston |
|---|---|
| ![The forecast at 10:03 AM: 7 probably out, with a map of the 134 step-free stations](docs/screenshots/web/forecast.jpg) | ![Boston odds in dark mode: 27% within 1 hour, 54% within 3, 67% within 6, 91% within a day](docs/screenshots/web/boston.jpg) |

![Broken lifts in every city we can check: 137 lifts out, 121 where riders are not told when, 6 countries](docs/screenshots/web/cities.jpg)

</details>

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

## It is not only New York

Lift Odds also reads the public broken-lift lists of eight more rail systems: Boston, Philadelphia, Chicago, Toronto, London, France's railway stations, Vienna and Cologne. On 2 January 2027, nine systems in six countries listed **142 lifts out. For 126 of them, riders were not told when they would be back**: no time, no day, not even a season.

![Broken lifts in nine rail systems, one square each. Nearly all are black: riders are not told when](docs/screenshots/cities.png)

The list changes all day. This picture was taken later the same day: 138 out, 122 with no word on when.

Where there is no sign to check, the odds can be the only answer a rider has. So we tested them in a second city. Boston publishes every alert since 2019, and in 2026 it gave riders a return time for 65 of 2,230 sudden lift outages (3%).

| Boston, all of 2026 (`python scripts/build_cities.py`) | |
|---|---|
| Outages replayed, each knowing only the year before it | 2,228 |
| Simulated riders who got an answer | 18,027 of 18,027 |
| Largest gap between what we said and what happened, over 10 groups and 72,108 forecasts | 5 points |
| Brier score, against giving every rider the same average answer | **0.162** against 0.193 |

The best clue is the clock: a lift that broke after midnight was typically out 5.2 hours, one that broke at 9 AM 2 hours. The other seven cities have no past outages we could learn from, so we record them. A city gets odds by itself after 50 recorded outages. Until then the app says it does not know.

**The way round can be broken too.** When a lift is out, Boston tells riders another step-free way, and that way often needs another lift. In 2026 it did so 1,820 times, and **124 times that other lift was on the broken list as well**, about once every three days. So the app reads each way round, checks every lift it needs, and warns the rider before they set off.

The odds outside New York are marked in the open as well. The job saves the first odds for each outage before anyone knows how it ends, and marks them a day later, good or bad.

| Odds where there is no sign | The way round, checked | Marked in public |
|---|---|---|
| ![A lift at World Trade Center in Boston: the operator does not say when it will be back; our odds are 27% within 1 hour, 54% within 3, 67% within 6 and 91% within a day](docs/screenshots/boston.png) | ![The operator's step-free way round in full, and under it: we checked, lift 935, which it needs, is not on the broken list](docs/screenshots/way-round.png) | ![Are these odds right? We mark them live: 9 forecasts are saved and waiting](docs/screenshots/live-marks.png) |
| Boston gives no time, so the odds are the only answer | We read the directions and check each lift they need | The first 9 forecasts, saved before the result was known |

| The weakest lifts | A card for station staff |
|---|---|
| ![Plan around these lifts: one in ten of Boston's lifts caused 32% of its sudden outages, led by lift 901 at South Station with 68](docs/screenshots/weakest.png) | ![A card in large German words that says: I cannot use the stairs, this lift is not working, please help me find a step-free way](docs/screenshots/staff-card.png) |
| One in ten of Boston's lifts caused 32% of its sudden outages | In the language of the city: here Vienna, with English below |

Built for the AWS Amplify Your Ideas Competition. Category: `#daily-life-enhancement`.

> Not affiliated with the MTA. Data obtained from MTA servers and stored on our own. No location, account or tracking data is collected.

## How it works

![Architecture: a Lambda records the MTA feed every minute, another reads eight more rail systems every 15 minutes, a third turns New York into odds every 3 hours, and the site on AWS Amplify answers in the browser from static files](docs/architecture.svg)

- **The odds:** the 50 most similar past outages that had *also* lasted this long (same reason, closest promised length), counted with Kaplan-Meier so that outages still open are not dropped. All other outages count a little too. The same method runs in Python and in the browser, and a shared fixture keeps the two equal.
- **Other cities:** one small Lambda reads eight lists in five formats every 15 minutes. It learns from lifts that broke at about the same time of day, because there is no promised time to compare. One broken feed never affects the others, and never reads as "all lifts working".
- **One rule everywhere:** the map, the lift page and the trip check call the same function, so they cannot disagree.
- **No tracking, enforced:** the built page carries a Content Security Policy that lets the browser talk to this site and its own data files only. A browser test checks that a request to any other site is blocked.
- **Safe when things fail:** no verdict from data over 10 minutes old, the MTA's promise when there are no odds, a list when the map is missing, and a plain message if a page crashes.

## Running on AWS

The real console on 2 January 2027. The account number and name are covered.

```mermaid
flowchart LR
  MTA[MTA lift feed] --> R
  W[Eight more<br/>rail systems] --> C
  subgraph AWS
    E[EventBridge<br/>Scheduler] --> R[Lambda<br/>recorder]
    E --> C[Lambda<br/>cities]
    E --> S[Lambda<br/>settle]
    R --> B[(S3)]
    C --> B
    B --> S
    S --> B
    S --> P[(Amplify<br/>Postgres)]
    B --> F[CloudFront]
    A[Amplify<br/>hosting]
    M[CloudWatch<br/>alarms] -. watch .-> R & C & S
  end
  A --> U((Rider's<br/>browser))
  F --> U
```

**Amplify Gen 3 serves the site and holds the database.** New versions are tried on a preview address first, then go live.

![Amplify overview for lift-odds: app status Live, the address, and a day of traffic](docs/screenshots/aws/overview.jpg)

| Every deploy | The database |
|---|---|
| ![The list of deployments, preview then production, each one Succeeded in under 30 seconds](docs/screenshots/aws/deployments.jpg) | ![The production Postgres database: Ready, migration applied, continuous backup](docs/screenshots/aws/database.jpg) |
| Preview first, then production, in under 30 seconds each | Postgres, built by [the migration in this repository](app/migrations) |

**Outsiders can read the database but never change it.** We tried it ourselves from the public side, and Postgres refused each time. Those refusals are the only errors in the log, which is why the overview above shows a database error rate of 10.7%.

![The database log: permission denied for table forecasts, permission denied for table outages](docs/screenshots/aws/database-logs.jpg)

**Three small Lambdas do the work, each on its own clock:** New York every minute, eight more rail systems every 15 minutes, and the odds every 3 hours.

| The functions | Their clocks |
|---|---|
| ![Three Lambda functions: lift-odds-recorder, lift-odds-cities and lift-odds-settle, all Python 3.12](docs/screenshots/aws/lambda.jpg) | ![Three EventBridge schedules, all enabled: every 15 minutes, every minute, every 3 hours](docs/screenshots/aws/schedules.jpg) |

**The recorder runs every minute.** These are six hours of its first day: 5 runs in every 5 minutes (the blue line at the top) and no errors (the orange line at 0).

![CloudWatch graph of the recorder from 9:00 to 14:50 UTC: a flat line at 5 runs per 5 minutes and a flat line at 0 errors](docs/screenshots/aws/recorder-graph.jpg)

<details>
<summary>Four alarms watch the three jobs</summary>

<br/>

![Four CloudWatch alarms, all OK: cities errors, recorder silent, recorder errors, settle errors](docs/screenshots/aws/alarms.jpg)

One of them goes off when the recorder falls silent, because a job that never runs reports no errors. They do not send email yet: that needs an address (`AlarmEmail`) when the stack is deployed.

</details>

**It costs about $0.73 a month.** Nearly all of that is the recorder saving one file a minute to S3. Each job runs one copy at a time and a failed run is not repeated over and over, so a fault cannot run up the bill. Every limit is listed in the [runbook](docs/RUNBOOK.md).

## Status

| Phase | What | State |
|---|---|---|
| 0 | Repo, app scaffold, Amplify setup and proof | Done: skill installed and proof saved; the site and its Postgres are live on Amplify Gen 3 at https://lift-odds.amplify.app |
| 1 | Recorder (MTA feed every minute to S3) | Running on AWS since 2 January 2027 |
| 2 | Lift and station map | Done: 398 lifts, 366 by rule, 32 hand-drafted, 20-row check passed |
| 3 | Outage history and odds | Done: 3,333 real 2018 outages as the starting point, `similar50-v2` model, tested on 1,169 unseen outages. Switches to our own recording once it holds 50 similar outages |
| 4 | Step-free route engine | Level B engine and tests done; 383 of 398 lifts matched to a platform side. Level A (rider picks extra minutes) ships with the screens. The 20-route MTA planner check is in `data/route_check.md` and needs filling in by hand |
| 5 | Wait-or-go decision | Done: `decide()`, safety rules and hand-written wording, all in the browser; the plan's three worked examples and every required property have tests |
| 6 | Database and API | Migration, settle job and service_role writer done with tests (publishing survives a database failure). The migration is run for real in every test run, in Postgres built for Node (PGlite): the public can only read, and a saved forecast cannot be changed. Live on Amplify, where the settle job fills every table |
| 7 | Screens | Done: home, lift forecast for the whole city, check my trip (there and back, plus booked work), lift (now, later, exact time), reminder, card for station staff (in the language of the city), station records, replay of 1,114 real outages with the real result, about. Screen reader and slow-3G checks on a real phone still to do |
| 8 | Public scorecard | Done: the test on real outages, then live forecasts that use only what was known when the lift broke, saved once and scored against "trust the sign" and "overall average" |
| 9 | Real users | Kit ready in `docs/user-research/` (who to ask, message, questions, session and consent templates). Outreach is a person-to-person task for Afreen; no sessions yet |
| 10 | Testing and hardening | Done: 121 Python tests, 120 unit tests, 73 browser tests (every "break it" row, offline, crash, security policy, axe with no serious issues, 200% zoom, first load under 200 KB), uptime workflow, runbook. The recorder's 48-hour hands-off run started on 2 January 2027 |
| + | Other cities | Done: eight readers, a job that records and learns, Boston tested on all of 2026, pages for every city. The job has run on AWS every 15 minutes since 2 January 2027 |
| + | Ways round, live marks, weakest lifts, staff card in French and German | Done and live since 2 January 2027. Boston's first 9 forecasts were saved that day; each is marked a day later on [its page](https://lift-odds.amplify.app/cities/boston) |
| 11 | Submission | Article, video script and checklist in `docs/submission/`. `[[FILL]]` marks what still needs the video, the bill or a real rider |

## Layout

```
app/             React + TypeScript + Vite site (static, deployed on Amplify)
app/migrations/  Amplify Postgres migrations (SQL). Amplify reads them only from here
jobs/            Python Lambda jobs: recorder, stitch, odds, score, other cities
infra/           AWS SAM template for the recorder, settle and cities jobs
data/            Lift map, route files, SOURCES.md
docs/            Runbook, architecture, screenshots and submission text
scripts/         One-off data tools (feed sampling, downloads)
tests/           Saved feed samples and tests
proof/           Amplify skill install and session logs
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
python scripts/build_network.py                       # the map: stations, tracks and shoreline
python scripts/build_model_cases.py                   # after changing jobs/model.py, so the browser version is checked against it
```

The Boston test needs two more packages and takes about a minute:

```bash
pip install pyarrow fsspec aiohttp requests
python scripts/build_cities.py --download             # lift closures since 2019, from a 137 MB public file
python scripts/build_cities.py                        # test on 2026; add --tune to see how the settings were chosen
python scripts/build_cities.py --snapshot             # read all eight cities once, no AWS needed
```

## Record without AWS

```bash
python scripts/record_local.py     # saves the live MTA feed every minute until you stop it
python scripts/settle_local.py     # turns the recording into odds, history and scored forecasts
```

Leave the recorder running and start the app with `npm run dev` in `app/`. It reads the recording, so you get today's real outages with no AWS account.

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
