import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'

// The city forecast, and what a rider can do with an answer: exact time, reminder, card for staff.
const NOW = Date.now()
const iso = (min: number) => new Date(NOW + min * 60_000).toISOString()
const out = (lift: string, station: string, reason: string, since: number, promised: number) =>
  ({ lift, station, lines: 'A/C/B/D', serving: '', reason, since: iso(since), promised: iso(promised) })
const live = {
  checked_at: iso(-0.5),
  out_now: [
    out('EL144', '125 St', 'Repair', -30, 30),
    out('EL239', '72 St', 'Planned Work', -600, 2880),
    out('EL336', 'Chambers St', 'Repair', -60 * 24 * 300, -120), // 300 days out, and the sign's time has passed
  ],
  planned: [out('EL145', '96 St', 'Maintenance', 600, 900)],
}
// 50 similar repairs: 35 (70%) back 10 minutes from now, the rest after 10 hours.
const odds = {
  model_version: 'similar50-v2', built_at: iso(0), min_similar: 10,
  counts: { outages: 50, usable: 50, finished: 50, still_open: 0 },
  promises: { n: 50, back_by_first_promise: 35, share: 0.7, median_first_error_min: 0 },
  rows: Array.from({ length: 50 }, (_, i) => ['Repair', 60, i < 35 ? 40 : 600, 1, `EL${i}@20270101T1200Z`]),
}

test.beforeEach(async ({ page }) => {
  await page.route('**/data/live.json', (r) => r.fulfill({ json: live }))
  await page.route('**/data/odds.json', (r) => r.fulfill({ json: odds }))
})

test('forecast: move the time and the city changes, in the list and on the map', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /See the lift forecast/ }).click()
  await expect(page).toHaveURL('/forecast')
  const slider = page.getByRole('slider', { name: 'Time you travel' })
  await expect(slider).toHaveAttribute('aria-valuetext', /^Now: 3 probably out, 0 may be back, 0 probably back$/)
  await expect(page.locator('.city-mark')).toHaveCount(3)

  await slider.fill('4') // within 2 hours: 70% back
  await expect(page.getByRole('region', { name: 'Have another way ready' })).toContainText('70% chance it is back')
  await expect(page.getByRole('region', { name: 'Plan another way' })).toContainText('72 St')
  await expect(page.getByRole('region', { name: 'We cannot say. Plan as if it is out' })).toContainText('Chambers St')

  await slider.fill('22') // 11 hours on: that lift is back, and booked work has begun at 96 St
  await expect(page.getByRole('region', { name: 'Probably back' })).toContainText('125 St')
  await expect(page.getByRole('region', { name: 'Plan another way' })).toContainText('booked work until')
  await expect(page.locator('.city-mark.rely')).toHaveCount(1)
})

test('forecast: play runs to the end and can be paused', async ({ page }) => {
  await page.goto('/forecast')
  const slider = page.getByRole('slider', { name: 'Time you travel' })
  await page.getByRole('button', { name: 'Play the next 24 hours' }).click()
  await expect.poll(async () => Number(await slider.inputValue())).toBeGreaterThan(3)
  await page.getByRole('button', { name: 'Pause' }).click()
  const stopped = await slider.inputValue()
  await page.waitForTimeout(500)
  expect(await slider.inputValue()).toBe(stopped)
  await slider.fill('46')
  await page.getByRole('button', { name: 'Play the next 24 hours' }).click()
  await expect(slider).toHaveValue('48')
  await expect(page.getByRole('button', { name: 'Play the next 24 hours' })).toBeVisible()
})

test('forecast: the map shows how few stations are step-free, zooms, and opens a station', async ({ page }) => {
  await page.goto('/forecast')
  await page.getByRole('button', { name: /^All \d+ stations$/ }).click()
  await expect(page.locator('svg.city')).toHaveClass(/everyone/)
  const whole = await page.locator('svg.city').getAttribute('viewBox')
  await page.getByRole('button', { name: 'Manhattan' }).click()
  expect(await page.locator('svg.city').getAttribute('viewBox')).not.toBe(whole)
  await page.locator('.city-mark', { hasText: '125 St' }).click()
  await expect(page.locator('.city-picked')).toContainText('125 St')
  await page.getByRole('button', { name: 'Open station' }).click()
  await expect(page).toHaveURL('/station/153')
})

test('forecast: names the signs whose time has already passed', async ({ page }) => {
  await page.goto('/forecast')
  await expect(page.getByRole('heading', { name: '1 sign is already wrong right now' })).toBeVisible()
  await expect(page.getByRole('region', { name: /already wrong/ })).toContainText(/Chambers St, EL336: promised .* 2 h ago/)
})

test('forecast: old data gives no map answer, and a lost map still leaves the list', async ({ page }) => {
  await page.route('**/data/network.json', (r) => r.fulfill({ status: 404, body: '' }))
  await page.goto('/forecast')
  await expect(page.getByText('The map could not be loaded. The list has the same answer.')).toBeVisible()
  await expect(page.getByRole('region', { name: 'Plan another way' })).toContainText('125 St')
  await page.route('**/data/live.json', (r) => r.fulfill({ json: { ...live, checked_at: iso(-30) } }))
  await page.reload()
  await expect(page.getByText(/No forecast\. Our lift data is too old/)).toBeVisible()
  await expect(page.getByRole('slider')).toHaveCount(0)
  await expect(page.getByText(/already wrong/)).toHaveCount(0)
})

test('lift page: drag to an exact time, by keyboard too', async ({ page }) => {
  await page.goto('/lift/EL144')
  const bar = page.getByRole('slider', { name: 'When you need the lift' })
  await expect(bar).toHaveAttribute('aria-valuetext', 'Now, plan another way')
  // The sign's time is only 30 minutes away: its label must not hang off the left edge.
  const [label, whole] = await Promise.all([page.locator('.timebar-mark i').boundingBox(), page.locator('.timebar').boundingBox()])
  expect(label!.x).toBeGreaterThanOrEqual(whole!.x - 6)
  await bar.focus()
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight')
  await expect(bar).toHaveAttribute('aria-valuetext', /maybe back$/)
  await expect(page.locator('#plan-head')).toContainText('MAYBE. Have another way ready')
  await bar.fill('96')
  await expect(page.locator('#plan-head')).toContainText('PROBABLY BACK')
})

test('reminder: a calendar file with an alarm, made on the device', async ({ page }) => {
  const sent: string[] = []
  page.on('request', (r) => { if (r.method() !== 'GET') sent.push(r.url()) })
  await page.goto('/lift/EL144')
  await page.getByRole('button', { name: 'In 3 hours' }).click()
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Remind me to check' }).click()])
  expect(file.suggestedFilename()).toBe('lift-odds-reminder.ics')
  const text = readFileSync(await file.path(), 'utf8')
  expect(text).toMatch(/^BEGIN:VCALENDAR\r\n/)
  expect(text).toContain('BEGIN:VALARM')
  expect(text.replace(/\r\n /g, '')).toContain('/lift/EL144')
  await expect(page.getByText('Open the file to add it to your calendar.')).toBeVisible()
  expect(sent).toEqual([])
})

test('staff card: large words, with the platform the rider picked, and closes by keyboard', async ({ page }) => {
  await page.goto('/lift/EL144')
  await page.getByRole('button', { name: 'Platform', exact: true }).click()
  const open = page.getByRole('button', { name: 'Show a card to station staff' })
  await open.click()
  const card = page.getByRole('dialog', { name: 'I cannot use the stairs.' })
  await expect(card).toContainText('Mezzanine to Uptown platform')
  await expect(card).toContainText('I am on the platform')
  await page.keyboard.press('Escape')
  await expect(card).toBeHidden()
  await expect(open).toBeFocused()
})
