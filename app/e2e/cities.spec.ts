import { expect, test } from '@playwright/test'

// Other cities: what is out, what riders are told, and our odds where we have them.
const NOW = Date.now()
const iso = (min: number) => new Date(NOW + min * 60_000).toISOString()
const live = {
  checked_at: iso(-0.5), planned: [],
  out_now: [{ lift: 'EL144', station: '125 St', lines: 'A', serving: 'x', reason: 'Repair', since: iso(-30), promised: iso(30) }],
}
const city = (x: object) => ({ country: 'United States', tz: 'America/New_York', checked_at: iso(-6), ok: true, lifts: null, recorded: 0, began: iso(-600), basis: null, outages: [], ...x })
const boston = city({
  id: 'boston', name: 'Boston', basis: 'history',
  outages: [
    { lift: '1', station: 'Porter', where: 'Lobby to street', since: iso(-120), odds: { n: 274, back: [0.28, 0.56, 0.72, 0.91], half: 130 } },
    { lift: '2', station: 'Natick Center', where: 'Track 2 to street', since: iso(-60 * 24 * 90) },
  ],
})
const london = city({
  id: 'london', name: 'London', country: 'United Kingdom', tz: 'Europe/London', recorded: 12,
  outages: [{ lift: '3', station: 'Camden Road', seen: iso(-45) }, { lift: '4', station: 'Canada Water', about: 'Spring 2027', planned: true, seen: iso(-600) }],
})
const vienna = city({
  id: 'vienna', name: 'Vienna', country: 'Austria', tz: 'Europe/Vienna',
  outages: [{ lift: '5', station: 'Simmering', where: 'Ausgang Strachegasse', promised: '2020-01-11', seen: iso(-600) }],
})
const file = { checked_at: iso(-6), horizons: [60, 180, 360, 1440], needs: 50, cities: [boston, london, vienna] }

test.beforeEach(async ({ page }) => {
  await page.route('**/data/live.json', (r) => r.fulfill({ json: live }))
  await page.route('**/data/cities.json', (r) => r.fulfill({ json: file }))
})

test('home shows the problem beyond New York and leads to every city', async ({ page }) => {
  await page.goto('/')
  const band = page.getByRole('region', { name: 'It is not only New York' })
  await expect(band).toContainText('6 lifts are out in four rail systems in three countries. For 3 of them, riders are not told when.')
  await expect(band.locator('.squares i')).toHaveCount(6)
  await band.getByRole('button', { name: 'See every city' }).click()
  await expect(page).toHaveURL('/cities')
  await expect(page).toHaveTitle('Broken lifts in every city we can check · Lift Odds')
})

test('every city: counts, what riders are told, and the Boston test', async ({ page }) => {
  await page.goto('/cities')
  await expect(page.getByRole('link', { name: /^Boston/ })).toContainText('2 out. Riders are not told when any of them will be back. We give odds.')
  await expect(page.getByRole('link', { name: /^London/ })).toContainText('1 with only a season or a year, 1 with nothing.')
  await expect(page.getByRole('link', { name: /^New York/ })).toContainText('Every one has a return time. In our test that time was typically 4 hours off.')
  await expect(page.getByRole('region', { name: /We tested Boston/ })).toContainText('its lifts went out 2,230 times')
  await expect(page.getByRole('region', { name: 'How the next city gets odds' })).toContainText('12 of 50')
  await page.getByRole('link', { name: /^Boston/ }).click()
  await expect(page).toHaveURL('/cities/boston')
})

test('Boston: odds where the operator gives no time, and none for a lift out for months', async ({ page }) => {
  await page.goto('/cities/boston')
  const porter = page.getByRole('listitem').filter({ hasText: 'Porter' })
  await expect(porter).toContainText('Out for 2 h. The operator does not say when it will be back.')
  await expect(porter).toContainText('Probably back within 1 day')
  await expect(porter.locator('.hours .maybe')).toHaveCount(2)
  await expect(porter.locator('.hours .rely')).toContainText('91%')
  const natick = page.getByRole('listitem').filter({ hasText: 'Natick Center' })
  await expect(natick).toContainText('longer than the two weeks we tested')
  await expect(natick.locator('.hours')).toHaveCount(0)
})

test('a city with no history says so, and gives no odds', async ({ page }) => {
  await page.goto('/cities/london')
  await expect(page.getByText('We have no odds here yet. We have seen 12 lifts break and come back so far and need 50.')).toBeVisible()
  await expect(page.getByText('Out for at least 45 min.')).toBeVisible()
  await expect(page.getByText('The operator says only "Spring 2027".')).toBeVisible()
  await expect(page.locator('.hours')).toHaveCount(0)
})

test('a return day that has passed is named, and local words carry their language', async ({ page }) => {
  await page.goto('/cities/vienna')
  await expect(page.getByText('That has passed, and it is still listed as out.')).toBeVisible()
  await expect(page.getByText('Ausgang Strachegasse')).toHaveAttribute('lang', 'de')
})

const oldFile = { ...file, checked_at: iso(-200), cities: [{ ...boston, checked_at: iso(-200) }] }

test('an old list says it is old and hides the odds', async ({ page }) => {
  await page.route('**/data/cities.json', (r) => r.fulfill({ json: oldFile }))
  await page.goto('/cities/boston')
  await expect(page.getByText(/This is an old copy\. Lists checked 3 hours ago/)).toBeVisible()
  await expect(page.getByText('The list is too old now, so we hide the odds.')).toBeVisible()
  await expect(page.locator('.hours')).toHaveCount(0)
})

test('home speaks of an old list in the past tense, with its date', async ({ page }) => {
  await page.route('**/data/cities.json', (r) => r.fulfill({ json: oldFile }))
  await page.goto('/')
  await expect(page.getByRole('region', { name: 'It is not only New York' })).toContainText(/On \w+ \d+, \d{4}, 3 lifts were out in two rail systems in one country\./)
})

test('no list: the page says so, keeps the tested evidence, and home stays whole', async ({ page }) => {
  await page.route('**/data/cities.json', (r) => r.fulfill({ status: 404, body: '' }))
  await page.goto('/cities')
  await expect(page.getByRole('alert')).toContainText('We could not load the other cities')
  await expect(page.getByRole('region', { name: /We tested Boston/ })).toBeVisible()
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'What you get' })).toBeVisible()
  await expect(page.getByText('It is not only New York')).toHaveCount(0)
})

test('an address for a city we do not have', async ({ page }) => {
  await page.goto('/cities/atlantis')
  await expect(page.getByRole('heading', { name: 'No list for this city' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'All cities' })).toBeVisible()
})
