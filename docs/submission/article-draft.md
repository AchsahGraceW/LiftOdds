# The sign says 9 PM. The lift was back at 3:27.

> Draft for AWS Builder Center. Every `[[FILL: ...]]` must come from our real deployment, bill or users before publishing. Never replace one with a guess. Delete this note before publishing.
> Category tag: #daily-life-enhancement. Built for the AWS Amplify Your Ideas Competition.

## The moment at the broken lift

You use a wheelchair. You reach a New York subway station and the lift is out. A sign says it will be back at 9 PM. You planned to come home through here at 6. Do you trust the sign and plan a long way round?

On 16 April 2018 that happened at 47-50 Sts-Rockefeller Center. The sign said 9:00 PM. The lift was back at 3:27 PM.

That is normal. In the 12 months to November 2026, 369 New York City Transit lifts broke down 7,772 times and trapped people 1,542 times ([NY Open Data rc78-7x78](https://data.ny.gov/d/rc78-7x78)). Each time, the only thing a rider gets is one promised time, and nobody tells them how often it is right.

## What Lift Odds does

https://lift-odds.amplify.app · https://github.com/AchsahGraceW/LiftOdds · [[FILL: video URL]]

[[FILL: upload docs/screenshots/forecast.png here, or the same screen from the live site. Caption: "The lift forecast for 7:30 PM, from the MTA feed on 1 January 2027."]]

You pick your station and the lift by where it goes ("Mezzanine to Uptown platform"). Beside the sign's time, Lift Odds shows two of its own: when there is a 50-50 chance the lift is back, and when there is a 9 in 10 chance. Then it asks one question: **when do you need this lift?**

- **Now:** it compares waiting with your other way and says WAIT, GO or CLOSE CALL, with a "leave by" time.
- **Later today or tomorrow:** it says PROBABLY BACK, MAYBE, or PLAN ANOTHER WAY, with the count behind it ("35 of 50 similar lifts were"). You can drag along a bar of the next 24 hours and see where red turns to yellow, and yellow to green.

**The lift forecast** asks that question for the whole city at once. It works like a weather map: drag the time, or press play, and watch which stations turn from "probably out" to "probably back" over the next 24 hours. Booked work appears when it starts. Switch from "All 424 stations" to "134 step-free" and you see the smaller city that a wheelchair user travels in.

A trip uses more than one lift, and you also have to get home. **Check my trip** looks at every lift at your stations, for the way there and the way back, and lists the closures the MTA has already booked. It does not plan a route: our lift map cannot always tell which platform a lift serves in a big station, and a wrong step-free route can strand someone.

A **station page** asks which train you need, then lists its lifts from the street to the platform, with the sign's time and our 50-50 time beside any that is out.

**Find a reliable station** uses the MTA's own monthly figures. At Flushing Av the three lifts broke down 155 times in the 12 months to November 2026, up from 86 the year before, and people were trapped 84 times. A rider can see that before choosing where to get off, next to the closest other stations with lifts.

An answer is only useful if you can act on it. So you can save a **reminder**: a calendar alarm for up to an hour before you travel, with a link back to the answer. The file is made on your phone, so we never learn where you are going. And at a broken lift, one tap fills the screen with **a card for station staff**: "I cannot use the stairs. This lift is not working. Please help me find a step-free way." It is for a noisy platform, or for a rider who cannot easily speak.

When it does not know enough, it says so and shows only the MTA's promise. On 1 January, five of the eight stations on the forecast were in that group: their lifts had been out so long that too few past outages compare. We tell the rider to plan as if they are out.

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

[[FILL: upload docs/architecture.png here]]

- **Recorder:** a Python Lambda on an EventBridge Scheduler rule saves the full MTA feed to a private S3 bucket every minute, plus a heartbeat, and publishes a small `live.json` through CloudFront.
- **Settle job:** every 3 hours it stitches the snapshots into outages, saves a forecast for each new outage using only what was known when the lift broke, scores old ones, writes to Amplify Postgres and publishes `odds.json`, `history.json` and `scorecard.json`.
- **App:** a static React site on AWS Amplify Gen 3. The odds are worked out in the browser from static files, so it keeps answering even if the database is paused. The map, the lift page and the trip check call the same function, so two screens can never disagree.
- **Privacy, enforced:** "no tracking" is easy to write. We made the browser check it: the page carries a Content Security Policy that allows requests to our own site and data files only, and a test fails if anything else gets through.
- **Database:** Amplify Gen 3 Postgres with row level security: the public can only read. Only the settle job writes, as `service_role` with a SigV4 signature. A database trigger refuses any edit to a saved forecast.
- **The odds, in one breath:** find the 50 most similar past outages that had *also* lasted this long (same reason, closest promised length) and count how many were back in time. Outages still open are kept as "still out so far" (Kaplan-Meier), because dropping them makes repairs look faster than they are.

## Tips for builders

**Keep `amplify.jsonc` in Git and read the diff after every CLI command.** `aws amplifygen3 local init` rewrites the file and drops keys it does not manage, including `spa_fallback`. The home page still works, so you may not notice that every other link is now a 404. Migrations are just as quiet: Amplify reads them only from the `migrations/` folder next to that file, and ours first sat one level too high.

**Test your migrations without a database server.** We run the real SQL in PGlite, a Postgres that runs inside Node, in every test run. It proves that the public role cannot write and that a saved forecast cannot be changed, in a few seconds and without Docker.

**Test the real site in a real browser, even for one JSON file.** `curl` said our live data was fine, and Chrome refused it. CloudFront's ready-made SimpleCORS policy left out `Access-Control-Allow-Origin` on requests carrying `Cache-Control: max-age=0`, which is what `fetch(url, { cache: 'no-cache' })` sends. A four-line CloudFront Function that always adds the header fixed it.

**A job that survives failure can hide one.** Our settle job publishes its files even when the database write fails. So a signing bug stayed invisible until we ran it against the preview database: a plain comma in `on_conflict=outage_id,seen_at` makes the SigV4 signature invalid. Write it as `%2C`.

**Put the spending limit in the service, not in an email.** An AWS Budget only tells you. CloudFront's flat-rate Free plan has no overage charges, but it refuses a distribution with a cheaper price class or a firewall rule that looks at the address, and the error does not say why.

**Jobs on a schedule.** The new Amplify has no cron jobs. We run two jobs as Lambda functions on EventBridge Scheduler beside the app, and kept the main answer static so it never needs the database. On the free plan the backend pauses after 7 unused days or when its 100 BCU-hours run out, and a paused app is not judged. A job every 3 hours keeps the database used without keeping it awake. [[FILL: the Amplify skill tip that helped most, from proof/README.md]]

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

The site, its builds and its database run on Amplify's Basic plan, and the data files go out through CloudFront's flat-rate Free plan. Neither has overage charges. What we pay for is saving the feed to S3 every minute. We stopped saving bodies that had not changed, which skips most of those writes.

[[FILL: the month's figure from the real AWS bill and `aws amplifygen3 app get`. Do not estimate here.]]

## Related work

- Jeremia Kimelman, 2018, whose recording we test on and start from. His finding was that lifts came back about 3 hours before the estimate on average.
- Other New York lift tools: out-of-service (routing scored on outage history), BetaNYC's mta-mcp, uplift-transit (failure prediction). Lift Odds differs by checking the promises, answering "can I rely on it by then?" and publishing its own misses.

## How AI tools helped

We installed the `aws-amplify` skill with the AWS Agent Toolkit (`aws agent-toolkit add-skill --skill-name aws-amplify`) and used it in Kiro to [[FILL: what it did, from proof/README.md]]. [[FILL: honest account of what the AI wrote and what we checked by hand.]]

Not affiliated with the MTA. Lift data obtained from MTA servers.
