# Runbook

## Prerequisites (once per machine)

- AWS CLI v2, latest (includes `aws amplifygen3` and `aws agent-toolkit`)
- AWS SAM CLI (`pip install aws-sam-cli` works if the installer fails)
- Docker Desktop, for the local Amplify backend
- Python 3.12 and Node 24 or later
- Sign in: `aws login` (or `aws sso login`), then check with `aws amplifygen3 app list`

Use one region for everything: **us-east-1** (set in `infra/samconfig.toml`).

## Deploy the recorder and settle job (Phase 1 and 6)

```bash
cd infra
sam validate --lint
sam build
sam deploy --guided --parameter-overrides AlarmEmail=you@example.com
```

1. Confirm the SNS subscription email, or alarms go nowhere.
2. Note the outputs: `DataBucketName`, `PublicDataUrl`, `RecorderFunctionName`.
3. Check the first run:
   ```bash
   aws logs tail /aws/lambda/lift-odds-recorder --since 10m
   curl -s <PublicDataUrl>/status.json
   ```
4. Save the deploy output to `proof/02-recorder/deploy-<date>.txt` (mask the account ID).

After the Amplify backend exists, redeploy with its URL and branch ARN so the settle job can write to Postgres:

```bash
aws amplifygen3 backend info -e production --output json    # BackendUrl, BranchArn
sam deploy --parameter-overrides AlarmEmail=... BackendUrl=<BackendUrl> BackendBranchArn=<BranchArn>
```

### Move the local recording to S3

`scripts/record_local.py` saves the same files as the Lambda, so nothing recorded before the deploy is lost:

```bash
aws s3 sync data/recording s3://<DataBucketName> --exclude "public/*"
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

```bash
cd app
npm run build                       # check it builds locally first
aws amplifygen3 deploy              # preview
# open the Visit: URL, check it, then with a yes from the team:
aws amplifygen3 deploy -e production
```

After each deploy, open `<site>/lift/EL144` directly and refresh it. If it is a 404, check `spa_fallback` in `app/amplify.jsonc`.

Set `VITE_DATA_URL` to the `PublicDataUrl` so the site reads live files from CloudFront:

```bash
aws amplifygen3 var set VITE_DATA_URL <PublicDataUrl> -e production
```

## Restart the recorder

The recorder runs on an EventBridge Scheduler schedule created by the stack.

```bash
aws scheduler list-schedules --name-prefix lift-odds
aws scheduler get-schedule --name <name>          # check State is ENABLED
sam deploy                                        # recreates it if it was changed or deleted
```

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

Still to check by hand on a real phone: the main task with slow 3G simulated, with TalkBack or VoiceOver on, and with your eyes closed.

## Costs to watch

- Recorder Lambda: about 43,200 runs a month at 128 MB. Settle Lambda: about 240 runs a month.
- S3: about 4 PUTs per recorder run, so about 173,000 PUTs a month. Check current S3 request pricing before quoting a figure.
- CloudFront: small JSON files, cached for 30 seconds.
- Amplify Basic plan: 5 vCPU-hours of build and server time and 100 BCU-hours of database per month. Check `aws amplifygen3 app get` before submitting and keep at least half of each for the judging period.
- Set an AWS Budgets alert at $5 before deploying.
