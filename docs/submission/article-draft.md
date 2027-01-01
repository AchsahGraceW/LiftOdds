# The sign says 9 PM. The lift was back at 3:27.

> Draft for AWS Builder Center. Every `[[FILL: ...]]` must come from our real deployment, bill or users before publishing. Never replace one with a guess. Delete this note before publishing.
> Category tag: #daily-life-enhancement. Built for the AWS Amplify Your Ideas Competition.

## The moment at the broken lift

You use a wheelchair. You reach a New York subway station and the lift is out. A sign says it will be back at 9 PM. You planned to come home through here at 6. Do you trust the sign and plan a long way round?

On 16 April 2018 that happened at 47-50 Sts-Rockefeller Center. The sign said 9:00 PM. The lift was back at 3:27 PM.

That is normal. In the 12 months to November 2026, 369 New York City Transit lifts broke down 7,772 times and trapped people 1,542 times ([NY Open Data rc78-7x78](https://data.ny.gov/d/rc78-7x78)). Each time, the only thing a rider gets is one promised time, and nobody tells them how often it is right.

## What Lift Odds does

[[FILL: live URL]] · https://github.com/AchsahGraceW/LiftOdds · [[FILL: video URL]]

[[FILL: screenshot. Use one from docs/screenshots: all show real data. Home, trip and verdict used the MTA feed recorded on 1 January 2027. Or take one from the live site]]

You pick your station and the lift by where it goes ("Mezzanine to Uptown platform"). Beside the sign's time, Lift Odds shows two of its own: when there is a 50-50 chance the lift is back, and when there is a 9 in 10 chance. Then it asks one question: **when do you need this lift?**

- **Now:** it compares waiting with your other way and says WAIT, GO or CLOSE CALL, with a "leave by" time.
- **Later today or tomorrow:** it says PROBABLY BACK, MAYBE, or PLAN ANOTHER WAY, with the count behind it ("35 of 50 similar lifts were").

A trip uses more than one lift, and you also have to get home. **Check my trip** looks at every lift at your stations, for the way there and the way back, and lists the closures the MTA has already booked. It does not plan a route: our lift map cannot always tell which platform a lift serves in a big station, and a wrong step-free route can strand someone.

A **station page** asks which train you need, then lists its lifts from the street to the platform, with the sign's time and our 50-50 time beside any that is out.

**Find a reliable station** uses the MTA's own monthly figures. At Flushing Av the three lifts broke down 155 times in the 12 months to November 2026, up from 86 the year before, and people were trapped 84 times. A rider can see that before choosing where to get off, next to the closest other stations with lifts.

When it does not know enough, it says so and shows only the MTA's promise.

## Does it work? We tested it on outages it had never seen

In 2018 Jeremia Kimelman [recorded the MTA's outage page every minute](https://www.jeremiak.com/blog/mta-elevator-estimated-return/) and shared the result (CC BY 4.0). After cleaning, that is 3,333 real outages of today's step-free lifts, each with its promise and the time it really came back.

We let the model learn only from outages before 16 April 2018. Then we asked it about the next 1,169.

| | The sign | Lift Odds |
|---|---|---|
| Typical miss, when a lift goes out | 3 h 57 min | **1 h 20 min** |
| "Will it be back in 6 hours?" answered wrong | 39% | **19%** |
| Right when it says the lift will be back in 6 hours | 85% | **96%** |
| Brier score over 49,433 forecasts (lower is better) | 0.279 | **0.142** |

885 of the 1,169 lifts came back more than an hour *before* the sign said. And the odds mean what they say: when Lift Odds said 25%, it happened 24% of the time. When it said 75%, it happened 76%.

Does 2018 still apply? The MTA's own figures suggest so: 4.9 hours out per outage in spring 2018, 4.7 hours in the last 12 months. The app switches to our own recording once that holds 50 outages like yours.

## The aha moment

We set out to build "wait or go". The test told us we had the question wrong.

Following our WAIT or GO advice lost 30.0 minutes on average when the other way cost 30. Always leaving lost 30.0 too. Lifts almost never come back while you stand there. But they come back *hours* before the sign says, so the person we can really help is the one who needs that lift later today. We added "When do you need this lift?" because of that result, and we kept the failed result on the scorecard page.

A second one, from the recorder: a failed check looks exactly like every lift being fixed. If the feed returns nothing, every outage seems to end at once. So the recorder saves a heartbeat every minute, and a lift must be missing from two good checks in a row before we count it as back.

## How it works

[[FILL: diagram from the build plan]]

- **Recorder:** a Python Lambda on an EventBridge Scheduler rule saves the full MTA feed to a private S3 bucket every minute, plus a heartbeat, and publishes a small `live.json` through CloudFront.
- **Settle job:** every 3 hours it stitches the snapshots into outages, saves forecasts before the result is known, scores old ones, writes to Amplify Postgres and publishes `odds.json`, `history.json` and `scorecard.json`.
- **App:** a static React site on AWS Amplify Gen 3. The odds are worked out in the browser from static files, so it keeps answering even if the database is paused.
- **Database:** Amplify Gen 3 Postgres with row level security: the public can only read. Only the settle job writes, as `service_role` with a SigV4 signature. A database trigger refuses any edit to a saved forecast.
- **The odds, in one breath:** find the 50 most similar past outages that had *also* lasted this long (same reason, closest promised length) and count how many were back in time. Outages still open are kept as "still out so far" (Kaplan-Meier), because dropping them makes repairs look faster than they are.

## A tip for builders

The new Amplify has no cron jobs. We ran the two jobs as Lambda functions on EventBridge Scheduler beside the app, and kept the main answer static so it never needs the database. On the free plan the backend pauses after 7 unused days or when its 100 BCU-hours run out, and a paused app is not judged. A job every 3 hours keeps the database used without keeping it awake. [[FILL: the Amplify skill tip that helped most, from proof/README.md]]

## What did not work

- Wait-or-go, as above. It is right, but it nearly always says GO.
- Most of the gain comes from knowing how long repairs really take. A plain average of every past outage is also wrong 19% of the time at 6 hours. Matching similar outages adds a smaller gain (Brier 0.142 against 0.158).
- At even odds our "yes" at 6 hours was wrong too often for someone who would be stranded. So "probably back" needs 90%.
- Our first lift-level parser read "downtown A/B/C/D & 1 platforms" as both directions because of the plural. A hand check of 20 random lifts caught it.
- "Grand Concourse" is a street, but our first rules read "concourse" as a mezzanine.
- [[FILL: our own wrong live forecasts, from the scorecard]]

## What we learned and would do differently

Test the idea on real outcomes before building screens. Two weeks of our own recording would have said little, and one evening with a public dataset changed the product. We would look for that dataset on day one.

The limits: the 2018 file keeps one promise per outage, and we cannot tell if it is the first or the last version. The riders in the test are simulated (one every 30 minutes while a lift was out), though the outages are real. [[FILL: what changed because of a real rider, or say plainly that nobody replied]]

## What it costs to run

[[FILL: from the real AWS bill and `aws amplifygen3 app get`. Do not estimate here.]]

## Related work

- Jeremia Kimelman, 2018, whose recording we test on and start from. His finding was that lifts came back about 3 hours before the estimate on average.
- Other New York lift tools: out-of-service (routing scored on outage history), BetaNYC's mta-mcp, uplift-transit (failure prediction). Lift Odds differs by checking the promises, answering "can I rely on it by then?" and publishing its own misses.

## How AI tools helped

We installed the `aws-amplify` skill with the AWS Agent Toolkit (`aws agent-toolkit add-skill --skill-name aws-amplify`) and used it in Kiro to [[FILL: what it did, from proof/README.md]]. [[FILL: honest account of what the AI wrote and what we checked by hand.]]

Not affiliated with the MTA. Lift data obtained from MTA servers.
