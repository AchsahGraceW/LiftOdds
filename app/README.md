# Lift Odds app

Static React + TypeScript + Vite site. Every answer is worked out in the browser from JSON files, so it needs no server or database.

```bash
npm install
npm run dev                # http://localhost:5173, with today's outages if scripts/record_local.py is running
npm run build              # type-check and build to dist/
npm test                   # unit tests
npx playwright test        # browser tests: Edge locally, Chromium in CI (run npm run build first)
```

Two settings, both read when the site is **built**, so a change needs a new build:

- `VITE_DATA_URL`: the CloudFront address of the recorder's `public/` folder. Without it the built app has no live data. It is also the only other address the page's security policy allows.
- `VITE_SITE_URL`: the site's own address, for example `https://lift-odds.amplify.app`. It turns on the picture in link previews.

| File | What it does |
|---|---|
| `src/lib/model.ts` | The odds. Same method as `jobs/model.py`; a shared fixture keeps them equal |
| `src/lib/verdict.ts` | Joins the outage, the odds and the rider's question into one answer |
| `src/lib/forecast.ts` | The whole city at one moment: every lift out or booked, grouped by station |
| `src/lib/trip.ts` | Every lift at the rider's stations, there and back |
| `src/lib/ics.ts` | The calendar reminder, made on the device |
| `src/lib/decide.ts` | Wait-or-go rule and the safety rules that override it |
| `src/lib/routes.ts` | Step-free route engine (built and tested, not yet on a screen) |
| `src/App.tsx` | Home, lift, replay and about screens |
| `src/Forecast.tsx` | The lift forecast: time slider, map and list |
| `src/Tools.tsx` | Exact-time bar, reminder and the card for station staff |
| `src/Trip.tsx`, `src/Station.tsx` | Check my trip; station records |
| `src/Broken.tsx` | What a rider sees if a page crashes |
| `migrations/` | The Amplify Postgres schema, run for real by `src/lib/migrations.test.ts` |
| `e2e/shots.mjs` | Makes the screenshots, icons and share picture from real data |
| `src/Evidence.tsx` | The test on real outages, shown on the scorecard |
| `src/Scorecard.tsx` | Live forecasts and each lift's history |

| Data file | Made by |
|---|---|
| `stations.json`, `alternatives.json` | `scripts/build_liftmap.py` |
| `baseline.json` | `scripts/build_baseline.py` |
| `backtest.json` | `scripts/backtest.py` |
| `impact.json` | `scripts/then_and_now.py` |
| `routes.json` | `scripts/build_routes.py` |
| `places.json` | `scripts/build_places.py` |
| `network.json` | `scripts/build_network.py` |
| `live.json`, `odds.json`, `history.json`, `scorecard.json` | The Lambda jobs, through CloudFront |
