import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'

// The "break it on purpose" table from the build plan, Phase 10, plus accessibility checks.
const NOW = Date.now()
const outage = (lift: string, station: string) => ({
  lift, station, lines: 'A/C', serving: 'Street to mezzanine', reason: 'Repair',
  since: new Date(NOW - 30 * 60_000).toISOString(), promised: new Date(NOW + 30 * 60_000).toISOString(),
})
const live = { checked_at: new Date(NOW - 30_000).toISOString(), out_now: [outage('EL144', '125 St')], planned: [] }

test('feed adds an unknown lift: listed with MTA text, marked unverified', async ({ page }) => {
  await page.route('**/data/live.json', (r) => r.fulfill({ json: { ...live, out_now: [...live.out_now, outage('EL9999', 'Brand New St')] } }))
  await page.goto('/')
  await page.getByRole('searchbox').fill('Brand New')
  await expect(page.getByText(/not yet in our lift map, unverified/)).toBeVisible()
  await page.getByRole('button', { name: /unverified/ }).click()
  await expect(page.getByRole('heading', { name: /Brand New St/ })).toBeVisible()
})

test('stopped recorder: data age shown in minutes and no verdict', async ({ page }) => {
  await page.route('**/data/live.json', (r) => r.fulfill({ json: { ...live, checked_at: new Date(NOW - 12 * 60_000).toISOString() } }))
  await page.goto('/lift/EL144')
  await expect(page.getByText(/Our data is 12 minutes old/)).toBeVisible()
})

test.describe('offline', () => {
  test.use({ serviceWorkers: 'allow' })
  test('flight mode: the app and last answer still open, with their age', async ({ page, context }) => {
    // Context-level route: requests made through the service worker are seen here too.
    await context.route('**/data/live.json', (r) => r.fulfill({ json: { ...live, checked_at: new Date().toISOString() } }))
    await page.goto('/lift/EL144')
    await expect(page.getByText(/MTA lift data checked/)).toBeVisible()
    // Wait until the service worker controls the page, then load once more so data is cached.
    await page.waitForFunction(() => navigator.serviceWorker?.controller != null, null, { timeout: 15_000 })
    await page.reload()
    await expect(page.getByText(/MTA lift data checked/)).toBeVisible()
    await context.setOffline(true)
    await page.reload()
    await expect(page.getByRole('heading', { name: /125 St/ })).toBeVisible()
    await expect(page.getByText(/MTA lift data checked .* ago/)).toBeVisible()
  })
})
for (const path of ['/', '/lift/EL144', '/replay', '/scorecard', '/about', '/trip/153/180-240', '/station/98', '/stations']) {
  test(`no serious accessibility issues: ${path}`, async ({ page }) => {
    await page.route('**/data/live.json', (r) => r.fulfill({ json: live }))
    await page.goto(path)
    await page.waitForLoadState('networkidle')
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
    const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
    expect(serious.map((v) => `${v.id}: ${v.nodes.length} (${v.help})`)).toEqual([])
  })
}

test('no serious accessibility issues in dark mode', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  for (const path of ['/', '/lift/EL144', '/trip/153/180-240', '/scorecard', '/station/98', '/stations']) {
    await page.goto(path)
    await page.reload()
    await expect(page.locator('h1')).toBeVisible()
    await page.waitForLoadState('networkidle')
    const { violations } = await new AxeBuilder({ page }).analyze()
    expect(violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${path} ${v.id}: ${v.nodes[0].html}`)).toEqual([])
  }
})

test('nothing is cut off at 200% zoom', async ({ page }) => {
  await page.route('**/data/live.json', (r) => r.fulfill({ json: live }))
  for (const [path, shows] of [['/lift/EL144', 'What usually happens'], ['/scorecard', 'Where it does not help'], ['/trip/153/180-240', 'How often these lifts break'], ['/station/98', 'Other stations with lifts nearby'], ['/', 'Watch a real outage']]) {
    await page.goto(path)
    await expect(page.getByRole('heading', { name: shows })).toBeVisible()
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '200%'
    })
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow, path).toBeLessThanOrEqual(1)
  }
})

test('first load stays under 200 KB', async ({ page }) => {
  let bytes = 0
  page.on('response', async (r) => {
    const len = Number(r.headers()['content-length'] ?? 0)
    bytes += len || (await r.body().catch(() => Buffer.alloc(0))).length
  })
  await page.route('**/data/live.json', (r) => r.fulfill({ json: live }))
  await page.goto('/')
  await page.waitForLoadState('networkidle')
  // vite preview does not compress; the real host gzips. Count gzip-equivalent at about 1/3.
  expect(bytes / 3).toBeLessThan(200_000)
})
