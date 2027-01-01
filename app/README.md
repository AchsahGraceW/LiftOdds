# Lift Odds app

Static React + TypeScript + Vite site. Every answer is worked out in the browser from JSON files, so it needs no server or database.

```bash
npm install
npm run dev                # http://localhost:5173
npm run build              # type-check and build to dist/
npm test                   # unit tests
npx playwright test        # browser tests: Edge locally, Chromium in CI (run npm run build first)
```

Set `VITE_DATA_URL` to the CloudFront address of the recorder's `public/` folder to read live data. Without it the app reads `public/data/`.

| File | What it does |
|---|---|
| `src/lib/model.ts` | The odds. Same method as `jobs/model.py`; a shared fixture keeps them equal |
| `src/lib/verdict.ts` | Joins the outage, the odds and the rider's question into one answer |
| `src/lib/decide.ts` | Wait-or-go rule and the safety rules that override it |
| `src/lib/routes.ts` | Step-free route engine (built and tested, not yet on a screen) |
| `src/App.tsx` | Home, lift, replay and about screens |
| `src/Evidence.tsx` | The test on real outages, shown on the scorecard |
| `src/Scorecard.tsx` | Live forecasts and each lift's history |

| Data file | Made by |
|---|---|
| `stations.json`, `alternatives.json` | `scripts/build_liftmap.py` |
| `baseline.json` | `scripts/build_baseline.py` |
| `backtest.json` | `scripts/backtest.py` |
| `impact.json` | `scripts/then_and_now.py` |
| `routes.json` | `scripts/build_routes.py` |
| `live.json`, `odds.json`, `history.json`, `scorecard.json` | The Lambda jobs, through CloudFront |
