# Lift Odds: should you wait for the lift?

> Draft for AWS Builder Center. Every `[[FILL: ...]]` must come from our real recording, bill or users before publishing. Never replace one with a guess. Delete this note before publishing.
> Category tag: #daily-life-enhancement. Built for the AWS Amplify Your Ideas Competition.

## The moment at the broken lift

You use a wheelchair. You reach the platform at a New York subway station and the lift is out. A sign says it will be back at 2 PM. Do you wait, or go another way?

The other way might be another 30 minutes: ride one stop past, cross the platform and come back, or find a bus. Waiting might take two minutes or two hours. The sign is the only information you get, and nobody tells you how often it is right.

## What Lift Odds does

[[FILL: live URL]] · [[FILL: GitHub URL]] · [[FILL: video URL]]

[[FILL: one screenshot of a real verdict, from docs/screenshots]]

You pick the station and the lift by where it goes ("Mezzanine to uptown platform"), say where you are and how much longer your other way is. Lift Odds answers with one of three words, **WAIT**, **GO** or **CLOSE CALL**, plus a "leave by" time and the number of past outages behind it. When it does not know enough, it says so and shows the MTA's promise only.

## What we found in the recording

The MTA's live lift feed only shows the present. When a lift is fixed, its row disappears, along with the promise that was made. So we recorded the whole feed every minute, from [[FILL: first check date]].

- [[FILL: hours of recording]] hours, [[FILL: good checks]] good checks, [[FILL: missed checks]] missed.
- [[FILL: N]] finished unplanned outages of step-free lifts.
- [[FILL: X]] of [[FILL: N]] were back by the first promised time.
- [[FILL: the Phase 3 checkpoint finding, e.g. "the median lift came back N minutes later/earlier than first promised"]]

From the MTA's own monthly history (NY Open Data `rc78-7x78`, last 12 months to Nov 2026): lift EL393 at Flushing Av broke down 112 times and trapped people 70 times while still reporting 92.1% availability. A percentage hides the breakdowns.

## The aha moment

[[FILL: the one that really happened. Candidate: a failed check looks exactly like every lift being fixed. If the feed returns nothing, every outage seems to end at once. The recorder saves a heartbeat every minute so a failure is recorded as a failure, and the stitcher needs a lift to be missing from two good checks in a row before it counts as back.]]

## How it works

[[FILL: diagram from the build plan]]

- **Recorder:** a Python Lambda on an EventBridge Scheduler rule saves the full MTA feed to a private S3 bucket every minute, plus a heartbeat, and publishes a small `live.json` through CloudFront.
- **Settle job:** every 3 hours it stitches the snapshots into outages, builds Kaplan-Meier survival curves (checked against the `lifelines` library), saves forecasts before the result is known, scores old ones, writes to Amplify Postgres and publishes `odds.json`, `history.json` and `scorecard.json`.
- **App:** a static React site on AWS Amplify Gen 3. The verdict is computed in the browser from static files, so it keeps answering even if the database is paused.
- **Database:** Amplify Gen 3 Postgres with row level security: the public can only read; only the settle job writes, as `service_role` with a SigV4 signature. A database trigger refuses any edit to a saved forecast.
- **The decision:** for each possible wait, average minutes spent waiting plus the chance it is still broken times the extra minutes of the other way. Pick the smallest. If waiting saves under 5 minutes, say CLOSE CALL.

## A tip for builders

The new Amplify has no cron jobs. We ran the two jobs as Lambda functions on EventBridge Scheduler beside the app, and kept the main answer static so it never needs the database. On the free plan the backend pauses after 7 unused days or when its 100 BCU-hours run out, and a paused app is not judged. A job every 3 hours keeps the database used without keeping it awake. [[FILL: the Amplify skill tip that helped most, from proof/README.md]]

## What did not work

[[FILL: real items. Known so far:]]
- Our first lift-level parser read "downtown A/B/C/D & 1 platforms" as both directions because of the plural. A hand check of 20 random lifts caught it.
- "Grand Concourse" is a street, but our first rules read "concourse" as a mezzanine.
- The plan assumed the `redundant` field was always 0. It is 1 on 114 lifts.
- [[FILL: our own wrong forecasts, from the scorecard]]

## What we learned and would do differently

[[FILL]]

## What it costs to run

[[FILL: from the real AWS bill and `aws amplifygen3 app get`. Do not estimate here.]]

## Related work

- The 2018 analysis of MTA return times: [[FILL: link and its finding, credited]].
- Other New York lift tools: out-of-service (routing scored on outage history), BetaNYC's mta-mcp, uplift-transit (failure prediction). Lift Odds differs by recording the promises, giving a wait-or-go verdict and publishing a scorecard of its own misses.

## How AI tools helped

We installed the `aws-amplify` skill with the AWS Agent Toolkit (`aws agent-toolkit add-skill --skill-name aws-amplify`) and used it in Kiro to [[FILL: what it did, from proof/README.md]]. [[FILL: honest account of what the AI wrote and what we checked by hand.]]

Not affiliated with the MTA. Lift data obtained from MTA servers.
