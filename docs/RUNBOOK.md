# Runbook

## Prerequisites (once per machine)

- AWS CLI v2 (latest; includes `aws amplifygen3` and `aws agent-toolkit`)
- AWS SAM CLI
- Docker Desktop (for the local Amplify backend in Phase 6)
- Python 3.12, Node 24 or later
- Sign in: `aws login` (or `aws sso login`), then check with `aws sts get-caller-identity`

Use one region for everything: **us-east-1** (set in `infra/samconfig.toml`).

## Phase 1: deploy the recorder

```bash
cd infra
sam validate --lint
sam build
sam deploy --guided --parameter-overrides AlarmEmail=you@example.com
```

Then:

1. Confirm the SNS subscription email, or alarms go nowhere.
2. Note the outputs: `DataBucketName`, `PublicDataUrl`, `RecorderFunctionName`.
3. Check the first run:
   ```bash
   aws logs tail /aws/lambda/lift-odds-recorder --since 10m
   curl -s <PublicDataUrl>/status.json
   curl -s <PublicDataUrl>/live.json | head -c 400
   ```
4. Save the deploy output to `proof/02-recorder/deploy-<date>.txt` (mask the account ID).

### Make the alarm fire once on purpose

Point the recorder at a bad URL for about 6 minutes, then restore it. The handler raises on a failed check, so the Errors alarm fires.

```bash
aws lambda update-function-configuration --function-name lift-odds-recorder \
  --environment "Variables={BUCKET=<DataBucketName>,FEED_URL=https://api-endpoint.mta.info/does-not-exist}"
# wait for the alarm email, then restore:
aws lambda update-function-configuration --function-name lift-odds-recorder \
  --environment "Variables={BUCKET=<DataBucketName>}"
```

Screenshot the alarm email into `proof/02-recorder/`.

### Check the 24-hour target (at least 99% of checks saved)

```bash
python scripts/recorder_stats.py <DataBucketName> 24
```

## Stop or restart the recorder

```bash
# stop (keeps all data)
aws scheduler update-schedule ...   # or disable the schedule in the EventBridge Scheduler console
# restart
sam deploy
```

## Costs to watch

- Lambda: about 43,200 runs a month at 128 MB.
- S3: about 4 PUTs per run, so about 173,000 PUTs a month. Check current S3 request pricing before quoting a figure.
- CloudFront: small JSON files, cached for 30 seconds.
- Set an AWS Budgets alert at $5 before deploying.
