# Runbook

## Prerequisites (once per machine)

- AWS CLI v2, latest (includes `aws amplifygen3` and `aws agent-toolkit`)
- AWS SAM CLI (`uv tool install aws-sam-cli`, or `pip install aws-sam-cli`). `sam build` needs Python 3.12 on the PATH.
- To stop the AWS tools reporting usage: set `SAM_CLI_TELEMETRY=0` and `AWS_CLI_SESSION_ID_DISABLED=true`, and run `aws amplifygen3 telemetry disable`
- Docker Desktop, for the local Amplify backend
- Python 3.12 and Node 24 or later
- Sign in: `aws login` (or `aws sso login`), then check with `aws amplifygen3 app list`

Use one region for everything: **us-east-1** (set in `infra/samconfig.toml`).

## Deploy the recorder and settle job (Phase 1 and 6)

```bash
cd infra
sam validate --lint
sam build
sam deploy --disable-rollback
```

`--disable-rollback` keeps what worked if one part fails, so you can fix that part and run `sam deploy` again. Without it, one refused setting deletes everything.

In Git Bash on Windows, put `MSYS_NO_PATHCONV=1` before commands that take a name like `/aws/lambda/...`, or Git Bash turns it into a Windows path.

1. Alarm emails are off until you give an address: add `--parameter-overrides AlarmEmail=you@example.com`, then confirm the email AWS sends, or alarms go nowhere.
2. Note the outputs: `DataBucketName`, `PublicDataUrl`, `RecorderFunctionName`.
3. Check the first run:
   ```bash
   aws logs tail /aws/lambda/lift-odds-recorder --since 10m
   curl -s <PublicDataUrl>/status.json
   # What a browser asks for. The reply must have Access-Control-Allow-Origin, or the site shows no live data:
   curl -sI -H "Origin: https://x.example" -H "Cache-Control: max-age=0" <PublicDataUrl>/live.json
   ```
4. Save the deploy output to `proof/02-recorder/deploy-<date>.txt` (mask the account ID).

After the Amplify backend exists, redeploy with its URL and branch ARN so the settle job can write to Postgres:

```bash
aws amplifygen3 backend info -e production --output json    # BackendUrl, BranchArn
sam deploy --parameter-overrides BackendUrl=<BackendUrl> BackendBranchArn=<BranchArn>
```

### Move the local recording to S3

`scripts/record_local.py` saves the same files as the Lambda, so nothing recorded before the deploy is lost:

```bash
aws s3 sync data/recording s3://<DataBucketName> --exclude "public/*"
```

Then delete the settle job's running summary and run the job once. It reads only checks newer than its summary, so without this it would skip the older ones you just added:

```bash
aws s3 rm s3://<DataBucketName>/state/polls.json.gz
aws lambda invoke --function-name lift-odds-settle --cli-read-timeout 310 out.json
```

Stop the local recorder once the Lambda has run for a few minutes.

### Make the alarm fire once on purpose

```bash
aws lambda update-function-configuration --function-name lift-odds-recorder \
  --environment "Variables={BUCKET=<DataBucketName>,FEED_URL=https://api-endpoint.mta.info/does-not-exist}"
# wait for the alarm email (5 failures in 10 minutes), then restore:
aws lambda update-function-configuration --function-name lift-odds-recorder \
  --environment "Variables={BUCKET=<DataBucketName>}"
```

### Check the 24-hour target (at least 99% of checks saved)

```bash
python scripts/recorder_stats.py <DataBucketName> 24
```

## Deploy the app (Amplify Gen 3)

Deploy the recorder first: the app needs its `PublicDataUrl`. The order below matters. The first deploy creates the app, and a variable only reaches the site on the **next** deploy, because Vite writes it into the page when it builds.

```bash
cd app
npm ci && npm test && npm run build && npx playwright test   # all green before you deploy

# 1. Creates the app, its database and the preview site. It has no live data yet.
aws amplifygen3 deploy

# 2. Each environment has its own variables, so set the data address in both.
aws amplifygen3 var set VITE_DATA_URL <PublicDataUrl>
aws amplifygen3 var set VITE_DATA_URL <PublicDataUrl> --env production

# 3. Deploy preview again. Open the preview URL and check it (list below).
aws amplifygen3 deploy

# 4. With a yes from the team:
aws amplifygen3 deploy --env production

# 5. Now you know the public address. Set it so link previews show a picture, and deploy once more.
aws amplifygen3 var set VITE_SITE_URL https://<the production address> --env production
aws amplifygen3 deploy --env production
```

Check after every deploy:

- The home page says "MTA lift data checked ... seconds ago". "No lift data yet" means `VITE_DATA_URL` was not set before that deploy.
- Open `<site>/lift/EL144` directly and refresh it. If it is a 404, check `spa_fallback` in `app/amplify.jsonc`.
- `<site>/forecast` shows the map, and the time slider changes it.
- The browser console shows no "Content Security Policy" message. The policy allows this site and the `VITE_DATA_URL` address only.

No visitor tracking (already set for this app; do it again if you ever recreate it). Amplify's defaults set a cookie that holds people on an old version for a day, and log 5% of production visits. Both need a deploy to take effect:

```bash
for e in preview production; do aws amplifygen3 env edit --skew-protection disable --env $e; done
aws amplifygen3 logs-config edit --access-log-cwl-sampling-rate 0 -e production
```

Things that catch people out:

- **Do not run `aws amplifygen3 local init` or `local backend add` without checking `git diff` after.** They rewrite `amplify.jsonc` and silently drop `spa_fallback` and the comments. Without `spa_fallback`, every link except the home page is a 404.
- Migrations are read only from `app/migrations/`, next to `amplify.jsonc`. A `migrations/` folder anywhere else is ignored with no warning.
- If a migration fails, the deploy stops with `MIGRATION_FAILED` and the old site stays up. `npm test` runs the same SQL first, so this should not happen.
- A deploy from a Git push does not create the database. Do the first deploy from the command line.
- After connecting the settle job to a database, run it once and check for `"db_ok": true`. It publishes its files even when the database write fails, so the site looks fine either way.
- The database that matters is production's. Use its URL and branch ARN when you redeploy the settle job.

## Restart the recorder

The recorder runs on an EventBridge Scheduler schedule created by the stack.

```bash
aws scheduler get-schedule --name RecorderFunctionEveryMinute --query State   # should be ENABLED
aws scheduler get-schedule --name SettleFunctionEvery3Hours --query State
aws scheduler get-schedule --name CitiesFunctionEvery15Minutes --query State
sam deploy                                        # recreates it if it was changed or deleted
```

## The other cities

One Lambda (`jobs/world.py`) reads eight public lists every 15 minutes, writes `public/cities.json`, and keeps its own record in `cities/recording.json`.

- **One feed fails:** that city keeps its last good list, shown with its age. Its odds disappear after an hour. The job prints the error for each feed in its log.
- **Most feeds fail, or the job does, for an hour:** the `CitiesErrorsAlarm` goes off.
- **A city gets odds by itself** after 50 finished outages in our recording. They are labelled as early and untested. Test them the way `scripts/build_cities.py` tests Boston before saying more.
- **`cities/recording.json` cannot be rebuilt.** Versions from the last 7 days are kept in the bucket. Do not delete it to "reset" a city; remove that city's key instead.
- **Our odds are marked live.** The first odds of each outage wait in `forecasts` in the recording and are added to `score` a day later. If the job stops for over 45 minutes, the waiting ones are dropped and counted in `lost`. Nothing to repair: new ones start with the next outage.
- **Refresh Boston's year** about once a month: run `scripts/build_cities.py --download`, then the same script with no options, run the tests, commit, and redeploy the stack and the site.

## Roll back the site

```bash
aws amplifygen3 deployment list -e production
aws amplifygen3 rollback -e production            # needs a yes: it changes the live site
```

A rollback does not undo database changes. Migrations stay applied; write a new migration to reverse one.

## Resume a paused backend

The free plan pauses the backend after 7 unused days or when its 100 BCU-hours run out. A request does not wake it.

```bash
aws amplifygen3 app get --app lift-odds          # Backend status and BCU-hours this month
aws amplifygen3 backend resume --app lift-odds   # takes a few minutes
```

While it is paused, the main answer still works: it reads only static files. Only the history and scorecard pages fall back to their last published copies on S3.

## "Break it on purpose" results (build plan Phase 10)

| What we break | What the rider should see | How it is checked |
|---|---|---|
| Stop the recorder | "Our data is 12 minutes old", and no verdict | `e2e/hardening.spec.ts` stopped recorder; `e2e/journey.spec.ts` stale data |
| Pause the database | The verdict still works; history shows a saved copy | Verdict uses only static files (no database call anywhere in `app/src`); `tests/test_settle.py` publishes when the database write fails |
| Delete odds.json | Odds from the 2018 recording, labelled as such. With that gone too, the MTA promise only | `e2e/journey.spec.ts` without our own odds; missing odds and history |
| Feed sends an empty list | Last good data with its age, not "all lifts working" | `tests/test_recorder.py` empty feed; `e2e/journey.spec.ts` empty feed |
| Feed adds an unknown lift | Listed with its MTA text, marked unverified | `e2e/hardening.spec.ts` unknown lift |
| Flight mode | The last answer with its age | `e2e/hardening.spec.ts` offline |
| A page crashes | "This page broke", and what to do at the station. Other pages still work | `e2e/hardening.spec.ts` crash; broken feed row |
| The map file is missing | The forecast list still gives every answer | `e2e/forecast.spec.ts` lost map |
| One city's feed stops or sends a web page | Its last good list with its age, and no odds after an hour. Never "all lifts working" | `tests/test_world.py` failing feed; `tests/test_cities.py` unreadable answer; `e2e/cities.spec.ts` old list |
| The way round needs a lift that is out too | A warning above it that names the lift | `app/src/lib/cities.test.ts` the way round; `e2e/cities.spec.ts` the way round |
| The list of other cities is missing | The tested evidence stays, and the home page has no gap | `e2e/cities.spec.ts` no list |
| Code tries to contact another site | The browser refuses | `e2e/hardening.spec.ts` only talk to us |

Still to check by hand on a real phone: the main task with slow 3G simulated, with TalkBack or VoiceOver on, and with your eyes closed.

## Costs, and what limits them

An AWS Budget only sends an email. It does not stop spending, so the limits are in the services themselves. Prices are for us-east-1, read from the AWS price list on 2 January 2027. Everything together is about **$0.73 a month**.

| Part | Use in a month | Cost | What stops it growing |
|---|---|---|---|
| Amplify Basic plan | Site, builds, Postgres | $0 | The plan has no overage: it pauses at 5 vCPU-hours, 100 GB, 1M requests or 100 BCU-hours |
| CloudFront flat-rate **Free** plan | `live.json` and the other public files | $0 | No overage charges, whatever the traffic |
| S3 writes | About 136,500 | $0.68 | One run a minute, one run at a time (`ReservedConcurrentExecutions: 1`), no retries |
| S3 writes, other cities | About 5,800 | $0.03 | One run every 15 minutes, one at a time, no retries |
| S3 reads | The settle job reads each file once | $0.02 | The summary in `state/polls.json.gz` |
| S3 storage | Well under 1 GB | $0 | The plan's 5 GB of S3 credit |
| Lambda, Scheduler, logs, alarms | About 46,300 runs | $0 | Inside the always-free amounts; logs are kept 14 days |

- **Use only the Free CloudFront plan.** The paid ones cannot be cancelled inside the month. An account can have 3 Free plans.
- The Free plan refuses a distribution that has a cheaper `PriceClass`, a custom cache policy, a custom headers policy, or a firewall rule that looks at the address. The error only says "not eligible for this subscription tier".
- The plan needs the firewall (`PublicFirewall`) and pays for it. Without the plan, the firewall alone costs about $5 a month, so delete both or neither.
- A small CloudFront function (`PublicFilesOnly`) lets through our six public files and answers 404 for every other address, so nobody can run up S3 reads by asking for made-up names.
- Before submitting, check `aws amplifygen3 app get --app lift-odds` and keep at least half of each allowance for the judging period.
