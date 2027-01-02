# Submission checklist

Deadline: 15 January 2027, 11:59 PM PST (16 January, 1:29 PM IST). Submit during the day of 15 January in India, not at the cutoff.

Check every item against the [official rules](https://builder.aws.com/build/hackathons/f6996585-e410-3e91-911c-cffaf779e7ae/amplify-your-ideas-competition) on the day you submit.

## Do these first (nothing is judged until the site is live)

- [x] Recorder and settle job running on AWS (2 January 2027).
- [x] Local recording copied into the bucket.
- [x] App and database on the Amplify **preview**, checked in a browser.
- [x] **Production** is live at https://lift-odds.amplify.app (2 January 2027), and the settle job writes to its database.
- [ ] Set the GitHub repository variables `SITE_URL` (https://lift-odds.amplify.app) and `DATA_URL` (the `PublicDataUrl` output), so the uptime check starts.
- [ ] Write to riders this week. Replies take time.
- [x] Cities job running on AWS, so each city's own record starts to grow (2 January 2027). `<site>/cities` should say "checked ... minutes ago" with a number under 20.
- [ ] Cities job updated, so Boston's odds are saved and marked. The sooner it runs, the more marks there are on 15 January. `<site>/cities/boston` should show "We mark them live".
- [ ] A French speaker and a German speaker have read the staff card (`/cities/france`, `/cities/vienna`).

## Required

- [ ] Live URL opens in a private window on mobile data, and shows lift data that is seconds old. A live site is pass or fail: without it nothing else is judged.
- [ ] `/forecast`, `/cities/boston` and `/lift/EL144` open directly and after a refresh.
- [ ] GitHub repo is public, with README and MIT licence (done: https://github.com/AchsahGraceW/LiftOdds).
- [ ] `proof/` shows the Amplify skill installed and used (install and deploy output done; add session logs to `proof/03-sessions/`).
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
- [ ] Paste the live URL in a chat app and check the picture appears (`VITE_SITE_URL`).
- [ ] Take fresh screenshots from real data: `node e2e/shots.mjs` (see the top of that file), then compare the words it prints with the alt text in `app/src/Showcase.tsx`.
- [ ] Uptime workflow has `SITE_URL` and `DATA_URL` set and is green.

## After submitting

- [ ] Keep the recorder running. More data makes the scorecard stronger.
- [ ] Check the live URL and usage page daily until winners are announced (week of 22 February).
- [ ] Keep a list of improvements ready for the finalist revision week.
