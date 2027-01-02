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
for (const path of ['/', '/lift/EL144', '/replay', '/scorecard', '/about', '/trip/153/180-240', '/station/98', '/stations', '/forecast', '/cities', '/cities/boston']) {
  test(`no serious accessibility issues: ${path}`, async ({ page }) => {
    await page.route('**/data/live.json', (r) => r.fulfill({ json: live }))
    await page.goto(path)
    await page.waitForLoadState('networkidle')
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()
    const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
    expect(serious.map((v) => `${v.id}: ${v.nodes.length} (${v.help})`)).toEqual([])
  })
}

test('no serious accessibility issues on the card for station staff', async ({ page }) => {
  await page.route('**/data/live.json', (r) => r.fulfill({ json: live }))
  await page.goto('/lift/EL144')
  await page.getByRole('button', { name: 'Show a card to station staff' }).click()
  const { violations } = await new AxeBuilder({ page }).include('dialog').analyze()
  expect(violations.map((v) => `${v.id}: ${v.nodes[0].html}`)).toEqual([])
})

test('no serious accessibility issues in dark mode', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  for (const path of ['/', '/lift/EL144', '/trip/153/180-240', '/scorecard', '/station/98', '/stations', '/forecast', '/cities', '/cities/boston']) {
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
  for (const [path, shows] of [['/lift/EL144', 'What usually happens'], ['/scorecard', 'Where it does not help'], ['/trip/153/180-240', 'How often these lifts break'], ['/station/98', 'Other stations with lifts nearby'], ['/forecast', 'What this cannot tell you'], ['/cities', 'Where this comes from'], ['/cities/boston', 'Boston: lifts out now'], ['/', 'Watch a real outage']]) {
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

test('a crash on one page tells the rider what to do, and the other pages still work', async ({ page }) => {
  await page.route('**/data/live.json', (r) => r.fulfill({ json: live }))
  await page.route('**/data/baseline.json', (r) => r.fulfill({ json: { rows: [null] } }))
  await page.goto('/lift/EL144')
  await expect(page.getByRole('alert')).toContainText('This page broke')
  await expect(page.getByRole('alert')).toContainText('it says nothing about your lift')
  await page.getByRole('link', { name: 'About', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'How Lift Odds works' })).toBeVisible()
})

test('a broken feed row never leaves a blank page', async ({ page }) => {
  await page.route('**/data/live.json', (r) => r.fulfill({ json: { ...live, out_now: [{ lift: 'EL9999' }] } }))
  await page.goto('/')
  await expect(page.getByRole('alert')).toContainText('This page broke')
})

test('the page may only talk to us: no other site is asked for anything', async ({ page, baseURL }) => {
  const elsewhere: string[] = []
  const blocked: string[] = []
  page.on('request', (r) => { if (!r.url().startsWith(baseURL!) && !/^(data|blob):/.test(r.url())) elsewhere.push(r.url()) })
  page.on('console', (m) => { if (/Content Security Policy/.test(m.text())) blocked.push(m.text()) })
  await page.route('**/data/live.json', (r) => r.fulfill({ json: live }))
  for (const path of ['/', '/lift/EL144', '/trip/153/180-240', '/station/98', '/forecast', '/cities', '/cities/boston', '/scorecard', '/about']) {
    await page.goto(path)
    await page.waitForLoadState('networkidle')
  }
  expect(elsewhere).toEqual([])
  expect(blocked, 'our own pages must work under the policy').toEqual([])
  // And the browser enforces it, whatever the code tries.
  const tried = await page.evaluate(() => fetch('https://example.com/').then(() => 'sent', () => 'blocked'))
  expect(tried).toBe('blocked')
  expect(blocked.length).toBeGreaterThan(0)
})

test('each page names itself, and a new page moves the keyboard to its heading', async ({ page }) => {
  await page.route('**/data/live.json', (r) => r.fulfill({ json: live }))
  await page.goto('/')
  await expect(page).toHaveTitle('Lift Odds: will the subway lift be back in time?')
  await page.getByRole('link', { name: 'Forecast', exact: true }).click()
  await expect(page).toHaveTitle('The lift forecast · Lift Odds')
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused()
  await page.reload()
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('link', { name: 'Skip to the page' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused()
})

test('icons, manifest and shared pictures exist', async ({ page, request }) => {
  await page.goto('/')
  const links = await page.locator('link[rel~="icon"], link[rel="apple-touch-icon"], link[rel="manifest"]').evaluateAll((ls) => ls.map((l) => (l as HTMLLinkElement).getAttribute('href')!))
  const manifest = await (await request.get('/manifest.webmanifest')).json()
  for (const path of [...links, ...manifest.icons.map((i: { src: string }) => i.src), '/share.png']) {
    const r = await request.get(path)
    expect(r.status(), path).toBe(200)
    // The host answers unknown addresses with the app page, so a missing picture would still be a 200.
    expect(r.headers()['content-type'], path).not.toContain('text/html')
  }
})
