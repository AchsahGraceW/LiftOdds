# Submission checklist

Deadline: 15 January 2027, 11:59 PM PST (16 January, 1:29 PM IST). Submit during the day of 15 January in India, not at the cutoff.

Check every item against the [official rules](https://builder.aws.com/build/hackathons/f6996585-e410-3e91-911c-cffaf779e7ae/amplify-your-ideas) on the day you submit.

## Do these first (nothing is judged until the site is live)

- [ ] Sign in to AWS and deploy the recorder: every hour it is not running is lost. Steps in `docs/RUNBOOK.md`.
- [ ] Copy the local recording into the bucket (RUNBOOK, "Move the local recording to S3").
- [ ] Deploy the app to Amplify with `VITE_DATA_URL` set.
- [ ] Write to riders this week. Replies take time.

## Required

- [ ] Live URL opens in a private window on mobile data.
- [ ] GitHub repo is public, with README and MIT licence (done: https://github.com/AchsahGraceW/LiftOdds).
- [ ] `proof/` shows the Amplify skill installed and used (install done: `proof/01-toolkit/`; add session logs).
- [ ] Video is public, under 3 minutes, captioned, names the AWS Amplify Your Ideas Competition aloud.
- [ ] Video description starts with `#AWSAmplifyCompetition`.
- [ ] Article (500+ words, all six required sections) published on AWS Builder Center.
- [ ] Article links to the app, repo and video.
- [ ] Exactly one category tag: `#daily-life-enhancement`.
- [ ] The app was not published anywhere before this competition.
- [ ] One entry per person or team, at most five members. Everyone is 18 or over, and nobody (or their close family or household) works for Amazon.
- [ ] The article names the category, the running cost, and links the app, repo and video (all three are in the official terms).
- [ ] Submission confirmed by opening the project page while signed out.

## Before submitting

- [ ] Recorder has run 48 hours untouched; `scripts/recorder_stats.py` shows 99% or more.
- [ ] Every `[[FILL]]` in the article is replaced with a real number or removed.
- [ ] `aws amplifygen3 app get`: under half of each monthly limit used.
- [ ] Production frozen: after submitting, deploy only fixes, through preview first.
- [ ] Uptime workflow has `SITE_URL` and `DATA_URL` set and is green.

## After submitting

- [ ] Keep the recorder running. More data makes the scorecard stronger.
- [ ] Check the live URL and usage page daily until winners are announced (week of 22 February).
- [ ] Keep a list of improvements ready for the finalist revision week.
