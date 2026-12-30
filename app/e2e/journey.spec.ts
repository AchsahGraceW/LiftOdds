import { expect, test } from '@playwright/test'

// The live feed is replaced with fixtures so the journey is the same every run.
const NOW = Date.now()
const live = {
  checked_at: new Date(NOW - 40_000).toISOString(),
  out_now: [
    {
      lift: 'EL144', station: '125 St', lines: 'A/C/B/D', serving: '', reason: 'Repair',
      since: new Date(NOW - 30 * 60_000).toISOString(), promised: new Date(NOW + 30 * 60_000).toISOString(),
    },
  ],
  planned: [],
}
// 40 similar repairs, 70% back within 10 minutes of the 30 already elapsed.
const odds = {
  model_version: 'km-v1', built_at: new Date(NOW).toISOString(), group_min: 10,
  counts: { outages: 40, usable: 40, finished: 40, still_open: 0 },
  promises: { n: 40, back_by_first_promise: 20, share: 0.5, median_first_error_min: 0 },
  groups: { 'Repair|under 2 h': { label: 'Repair, promised under 2 h', n: 40, curve: [[0, 1], [30, 1], [40, 0.3], [600, 0]] } },
}

test.beforeEach(async ({ page }) => {
  await page.route('**/data/live.json', (r) => r.fulfill({ json: live }))
  await page.route('**/data/odds.json', (r) => r.fulfill({ json: odds }))
})

test('pick a station, get a verdict, open the reason', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'My lift is out' })).toBeVisible()
  await expect(page.getByText('1 step-free lift is out right now')).toBeVisible()
  await page.getByRole('searchbox').fill('125 St')
  await page.getByRole('button', { name: /Mezzanine to Uptown platform.*Out now/ }).first().click()
  await expect(page.getByRole('heading', { name: /125 St: Mezzanine to Uptown platform/ })).toBeVisible()
  await page.getByRole('button', { name: 'Platform' }).click()
  // +30: waiting 10 min costs 9.65 + 0.3 x 30 = 18.65 vs 30, saving 11.35 -> WAIT. (+20 saves 4.35 -> CLOSE CALL.)
  await page.getByRole('button', { name: '+30 min' }).click()
  await expect(page.locator('#verdict-head')).toContainText('WAIT, but only until')
  await expect(page.getByText(/28 of 40 similar repairs/)).toBeVisible()
  await page.getByRole('button', { name: 'How we worked this out' }).click()
  await expect(page.getByText(/Average time lost/)).toBeVisible()
  await page.screenshot({ path: 'e2e/screenshots/verdict.png', fullPage: true })
})

test('+20 min is a close call: waiting saves under 5 minutes', async ({ page }) => {
  await page.goto('/#/lift/EL144')
  await page.getByRole('button', { name: '+20 min' }).click()
  await expect(page.locator('#verdict-head')).toContainText('CLOSE CALL')
})

test('stale data gives no verdict', async ({ page }) => {
  await page.route('**/data/live.json', (r) => r.fulfill({ json: { ...live, checked_at: new Date(NOW - 12 * 60_000).toISOString() } }))
  await page.goto('/#/lift/EL144')
  await page.getByRole('button', { name: '+20 min' }).click()
  await expect(page.locator('#verdict-head')).toContainText('No verdict')
})

test('missing odds shows the MTA promise only', async ({ page }) => {
  await page.route('**/data/odds.json', (r) => r.fulfill({ status: 404, body: '' }))
  await page.goto('/#/lift/EL144')
  await page.getByRole('button', { name: '+20 min' }).click()
  await expect(page.getByText(/MTA promise only/)).toBeVisible()
})

test('empty feed is never read as "all lifts working"', async ({ page }) => {
  await page.route('**/data/live.json', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html>' }))
  await page.goto('/')
  await expect(page.getByText(/No lift data yet/)).toBeVisible()
  await expect(page.getByText(/lifts? (is|are) out right now/)).toHaveCount(0)
})

test('replay is labelled as not live', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Replay a real outage' }).click()
  await expect(page.getByText(/Replay, not live/)).toBeVisible()
  await page.screenshot({ path: 'e2e/screenshots/replay.png', fullPage: true })
})

test('works by keyboard alone', async ({ page }) => {
  await page.goto('/#/lift/EL144')
  const platform = page.getByRole('button', { name: 'Platform' })
  await platform.focus()
  await page.keyboard.press('Enter')
  await expect(platform).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: '+30 min' }).focus()
  await page.keyboard.press('Space')
  await expect(page.locator('#verdict-head')).toContainText('WAIT')
})

test('scorecard with no checked forecasts says so instead of inventing numbers', async ({ page }) => {
  await page.route('**/data/scorecard.json', (r) => r.fulfill({ status: 404, body: '' }))
  await page.goto('/#/scorecard')
  await expect(page.getByText('No forecasts have been checked yet.')).toBeVisible()
})

test('scorecard shows misses and the honest comparison', async ({ page }) => {
  await page.route('**/data/scorecard.json', (r) =>
    r.fulfill({
      json: {
        model_version: 'km-v1', built_at: new Date().toISOString(), n: 50,
        methods: { liftodds: { n: 50, brier: 0.21 }, sign: { n: 50, brier: 0.18 }, overall: { n: 50, brier: 0.24 } },
        calibration: [{ bin: '70-80%', n: 20, said: 0.72, happened: 0.66 }],
        beats_baselines: false, recording: { hours: 120, good: 7190, failed: 10 }, excluded: { planned_work: 4, end_uncertain: 1 },
        last20: [{ id: 'EL143@20270105T1830Z|1h|km-v1', made_at: new Date().toISOString(), horizon: '1h', said: 0.7, sign: 1, happened: false }],
      },
    }),
  )
  await page.goto('/#/scorecard')
  await expect(page.getByText(/When we said about 72%, it happened 66% of the time \(20 forecasts\)/)).toBeVisible()
  await expect(page.getByText(/does not beat both simpler methods yet/)).toBeVisible()
  await expect(page.getByText(/It was not\./)).toBeVisible()
})
