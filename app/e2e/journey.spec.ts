import { expect, test } from '@playwright/test'

// The live feed is replaced with fixtures so the journey is the same every run.
const NOW = Date.now()
// A repair from the unseen weeks of 2018, promised in 8.2 hours and back in 2.6.
const REPLAY = 'EL235@20180416T1650Z'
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
// 50 similar repairs in our own recording: 35 (70%) back 10 minutes from now, the rest after 10 hours.
const odds = {
  model_version: 'similar50-v2', built_at: new Date(NOW).toISOString(), min_similar: 10,
  counts: { outages: 50, usable: 50, finished: 50, still_open: 0 },
  promises: { n: 50, back_by_first_promise: 35, share: 0.7, median_first_error_min: 0 },
  rows: Array.from({ length: 50 }, (_, i) => ['Repair', 60, i < 35 ? 40 : 600, 1, `EL${i}@20270101T1200Z`]),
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
  await expect(page.getByText(/35 of 50 similar repairs/)).toBeVisible()
  await page.getByRole('button', { name: 'How we worked this out' }).click()
  await expect(page.getByText(/Average time lost/)).toBeVisible()
  await page.screenshot({ path: 'e2e/screenshots/verdict.png', fullPage: true })
})

test('+20 min is a close call: waiting saves under 5 minutes', async ({ page }) => {
  await page.goto('/lift/EL144')
  await page.getByRole('button', { name: '+20 min' }).click()
  await expect(page.locator('#verdict-head')).toContainText('CLOSE CALL')
})

test('stale data gives no verdict', async ({ page }) => {
  await page.route('**/data/live.json', (r) => r.fulfill({ json: { ...live, checked_at: new Date(NOW - 12 * 60_000).toISOString() } }))
  await page.goto('/lift/EL144')
  await page.getByRole('button', { name: '+20 min' }).click()
  await expect(page.locator('#verdict-head')).toContainText('No verdict')
})

test('without our own odds, the 2018 recording answers and says so', async ({ page }) => {
  await page.route('**/data/odds.json', (r) => r.fulfill({ status: 404, body: '' }))
  await page.goto('/lift/EL144')
  await page.getByRole('button', { name: '+20 min' }).click()
  await expect(page.locator('#verdict-head')).toContainText('GO')
  await expect(page.getByText(/50 most similar outages recorded in 2018/).first()).toBeVisible()
})

test('need it later: a chance by a clock time, beside what the sign says', async ({ page }) => {
  await page.goto('/lift/EL144')
  await expect(page.getByText(/50-50 chance it is back by/)).toBeVisible()
  await page.getByRole('button', { name: 'In 3 hours' }).click()
  await expect(page.locator('#plan-head')).toContainText('MAYBE. Have another way ready')
  await expect(page.getByText(/70% chance it is back by .* 35 of 50 similar lifts were/)).toBeVisible()
  await expect(page.getByText('The sign says it will be back by then.')).toBeVisible()
  await page.getByRole('button', { name: 'This time tomorrow' }).click()
  await expect(page.locator('#plan-head')).toContainText('PROBABLY BACK')
})

test('check a trip there and back, and say which lift you do not use', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Check my trip' }).click()
  await page.getByRole('searchbox').fill('125')
  await page.getByRole('button', { name: /Add 125 St A C B D/ }).click()
  await page.getByRole('searchbox').fill('columbus')
  await page.getByRole('button', { name: /Add 59 St-Columbus Circle/ }).click()
  await expect(page.locator('#trip-head')).toContainText('Plan another way')
  await page.getByRole('button', { name: 'In 3 hours' }).click()
  await page.getByRole('button', { name: '8 hours later' }).click()
  await expect(page.locator('#trip-head')).toContainText('Have another way ready')
  await expect(page.getByText(/Going, .*70% chance it is back/)).toBeVisible()
  await expect(page.getByText(/Coming back, .*9\d% chance it is back|Coming back, .*100% chance it is back/)).toBeVisible()
  await page.reload()
  await expect(page.locator('#trip-head')).toContainText('Have another way ready')
  await page.getByRole('button', { name: /I don't use this lift/ }).click()
  await expect(page.locator('#trip-head')).toContainText('No lift reported out')
})

test('clean addresses: links, Back, reload and old # links', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('link', { name: 'About', exact: true }).click()
  await expect(page).toHaveURL('/about')
  await page.getByRole('link', { name: 'Scorecard', exact: true }).click()
  await expect(page).toHaveURL('/scorecard')
  await page.goBack()
  await expect(page).toHaveURL('/about')
  await page.goBack()
  await expect(page).toHaveURL('/')
  await expect(page.getByRole('heading', { name: 'My lift is out' })).toBeVisible()
  await page.goto('/#/lift/EL144')
  await expect(page).toHaveURL('/lift/EL144')
  await page.reload()
  await expect(page.getByRole('heading', { name: /125 St/ })).toBeVisible()
  await page.getByRole('link', { name: 'Lift Odds' }).click()
  await expect(page).toHaveURL('/')
})

test('find a reliable station, read its record, and go to one nearby', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /Find a reliable station/ }).click()
  await expect(page).toHaveURL('/stations')
  await page.getByRole('searchbox').fill('flushing av')
  await page.getByRole('link', { name: 'Flushing Av' }).click()
  await expect(page).toHaveURL('/station/98')
  await expect(page.locator('#st-head')).toContainText('No lift reported out')
  await expect(page.getByRole('heading', { name: /Its lifts break more often than at \d+% of stations/ })).toBeVisible()
  await page.getByText('See the numbers as a table').click()
  await expect(page.getByRole('row', { name: /Nov 2026/ })).toBeVisible()
  await page.locator('.near a').first().click()
  await expect(page).not.toHaveURL('/station/98')
  await page.goto('/station/153')
  await expect(page.locator('#st-head')).toContainText('1 of 3 lifts out')
})

test('station page: pick a train, see when the lift is back, and save the station', async ({ page }) => {
  await page.goto('/station/153')
  await page.getByRole('button', { name: 'A', exact: true }).click()
  await expect(page).toHaveURL('/station/153/A')
  await expect(page.locator('#st-head')).toContainText('1 of 3 lifts out for the A')
  await expect(page.getByRole('button', { name: /Mezzanine to Uptown platform.*50-50 it is back.*the sign says/ })).toBeVisible()
  await page.getByRole('button', { name: 'Save this station' }).click()
  await page.getByRole('link', { name: 'Lift Odds' }).click()
  await expect(page.getByRole('heading', { name: 'My stations' })).toBeVisible()
  await page.reload()
  await page.locator('.mine').getByRole('link', { name: /125 St.*1 of 3 lifts out now/ }).click()
  await expect(page.getByRole('button', { name: 'Saved to home' })).toBeVisible()
})

test('a search that finds nothing says why', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('searchbox').fill('zzzz')
  await expect(page.getByText(/may have stairs only/)).toBeVisible()
})

test('old data gives no station status, and no record is never shown as perfect', async ({ page }) => {
  await page.route('**/data/live.json', (r) => r.fulfill({ json: { ...live, checked_at: new Date(NOW - 30 * 60_000).toISOString() } }))
  await page.route('**/data/places.json', (r) => r.fulfill({ status: 404, body: '' }))
  await page.goto('/station/153')
  await expect(page.locator('#st-head')).toContainText('No answer')
  await expect(page.getByText(/That does not mean they never break/)).toBeVisible()
})

test('home plays a real outage and shows real screens', async ({ page }) => {
  await page.goto('/')
  const time = page.getByRole('slider', { name: 'Time of day' })
  await expect(page.getByText('The lift is out', { exact: true })).toBeVisible()
  await time.fill('157')
  await expect(page.locator('.day-clock')).toHaveText('3:27 PM')
  await expect(page.getByText('The lift is back', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Play the day' }).click()
  await expect(page.locator('.day-clock')).toHaveText('9:00 PM', { timeout: 10_000 })
  await expect(page.getByText(/^The sign was .* out\. We were .* out\.$/)).toBeVisible()
  for (const img of await page.locator('.shots img').all()) {
    await img.scrollIntoViewIfNeeded()
    await expect.poll(() => img.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(300)
  }
})

test('missing odds and history shows the MTA promise only', async ({ page }) => {
  await page.route('**/data/odds.json', (r) => r.fulfill({ status: 404, body: '' }))
  await page.route('**/data/baseline.json', (r) => r.fulfill({ status: 404, body: '' }))
  await page.goto('/lift/EL144')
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
  await expect(page).toHaveURL(/4173\/replay\/EL\d+X?@2018/)
})

test('replay hides the result until asked, then shows when the lift really came back', async ({ page }) => {
  await page.goto(`/replay/${REPLAY}`)
  await expect(page.getByText(/50-50 chance it is back by/)).toBeVisible()
  await expect(page.getByText(/It came back/)).toHaveCount(0)
  await page.getByRole('button', { name: 'Show what really happened' }).click()
  await expect(page.getByText(/It came back .* after you got there/)).toBeVisible()
  await expect(page.getByText(/(before|after) the sign said/)).toBeVisible()
  await page.screenshot({ path: 'e2e/screenshots/replay.png', fullPage: true })
})

test('the scorecard shows the test on real outages, with a table behind the chart', async ({ page }) => {
  await page.goto('/scorecard')
  await expect(page.getByRole('heading', { name: 'The sign is usually hours out' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Where it does not help' })).toBeVisible()
  await page.getByText('Show as a table').click()
  await expect(page.getByRole('columnheader', { name: 'We said, on average' })).toBeVisible()
  await page.screenshot({ path: 'e2e/screenshots/scorecard.png', fullPage: true })
})

test('works by keyboard alone', async ({ page }) => {
  await page.goto('/lift/EL144')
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
  await page.goto('/scorecard')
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
  await page.goto('/scorecard')
  await expect(page.getByText(/When we said about 72%, it happened 66% of the time \(20 forecasts\)/)).toBeVisible()
  await expect(page.getByText(/does not beat both simpler methods yet/)).toBeVisible()
  await expect(page.getByText(/It was not\./)).toBeVisible()
})
