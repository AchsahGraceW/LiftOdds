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
const withWay = city({
  id: 'boston', name: 'Boston', basis: 'history',
  score: {
    outages: 12, waiting: 3, lost: 1, said: [3.1, 6, 8.2, 10.9], happened: [3, 7, 8, 11], sure: { said: 9, right: 9 },
    latest: [
      { lift: '8', station: 'Alewife', at: iso(-3000), back: [0.2, 0.5, 0.7, 0.9], lasted: 130 },
      { lift: '9', station: 'Maverick', at: iso(-4000), back: [0.2, 0.5, 0.7, 0.88], lasted: null },
    ],
  },
  outages: [
    { lift: '905', station: 'Haymarket', where: 'Underpass', since: iso(-120), way: 'To exit: Use Elevator 904.\nTo board: Use Elevator 903.', via: [['904'], ['903']] },
    { lift: '903', station: 'North Station', where: 'Lobby', since: iso(-120), way: 'Use Elevator 907.', via: [['907']] },
    { lift: '701', station: 'Wonderland', where: 'Garage', since: iso(-120), way: 'Use Elevators 905, 702 or 703.', via: [['905', '702', '703']] },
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
  await expect(page.getByRole('region', { name: 'The way round can be broken too' })).toContainText('124 times, that lift was on the broken list as well. That is about once every three days.')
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

test('the way round is checked against the broken list', async ({ page }) => {
  await page.route('**/data/cities.json', (r) => r.fulfill({ json: { ...file, cities: [withWay] } }))
  await page.goto('/cities/boston')
  const at = (station: string) => page.getByRole('listitem').filter({ has: page.getByRole('heading', { name: station }) })
  await expect(at('Haymarket').locator('.warn')).toHaveText('Do not count on the way round. It needs lift 903, and that is out too.')
  await at('Haymarket').getByText("The operator's step-free way round").click()
  await expect(at('Haymarket').getByText('To board: Use Elevator 903.')).toBeVisible()
  await expect(at('North Station')).toContainText('We checked: lift 907, which it needs, is not on the broken list.')
  await expect(at('Wonderland')).toContainText('Lift 905 is out too. Use lifts 702 or 703.')
})

test('odds saved before the ending are marked in the open', async ({ page }) => {
  await page.route('**/data/cities.json', (r) => r.fulfill({ json: { ...file, cities: [withWay] } }))
  await page.goto('/cities/boston')
  const score = page.getByRole('region', { name: /We mark them live/ })
  await expect(score.getByRole('row', { name: '1 day' })).toHaveText(/1 day91%92%/)
  await expect(score).toContainText('12 outages marked, 3 waiting')
  await expect(score).toContainText('12 outages are too few to judge yet')
  await expect(score).toContainText('Alewife: we gave 90% for back within 1 day. It was back after 2.2 h.')
  await expect(score).toContainText('Maverick: we gave 88% for back within 1 day. It was still out a day later.')
  await expect(page.getByRole('region', { name: 'Plan around these lifts' })).toContainText('South Station, lift 901')
})

test('the staff card speaks the language of the city, with English below', async ({ page }) => {
  await page.goto('/cities/vienna')
  const open = page.getByRole('button', { name: 'Card for station staff at Simmering' })
  await open.click()
  const card = page.getByRole('dialog')
  await expect(card.getByText('Ich kann keine Treppen steigen.')).toBeVisible()
  await expect(card.locator('[lang=de]')).toContainText('Ausgang Strachegasse')
  await expect(card).toContainText('In English: I cannot use the stairs.')
  await card.getByRole('button', { name: 'Close' }).click()
  await expect(card).toHaveCount(0)
  await expect(open).toBeFocused()
})

test('a chance stays on one line and inside its box on every phone', async ({ page }) => {
  for (const width of [320, 360, 390]) {
    await page.setViewportSize({ width, height: 800 })
    await page.goto('/cities/boston')
    await expect(page.locator('.hours div')).toHaveCount(4)
    const bad = await page.locator('.hours dt, .hours dd').evaluateAll((all) => all.filter((x) => x.scrollWidth > x.clientWidth || x.getClientRects().length !== 1 || x.clientHeight > 50).map((x) => x.textContent))
    expect(bad, `${width} px`).toEqual([])
  }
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

test('the emergency number belongs to the city on the page', async ({ page }) => {
  for (const [path, tells] of [['/', 'call 911.'], ['/cities/boston', 'call 911.'], ['/cities/london', 'call 999.'], ['/cities/vienna', 'call 112.'], ['/cities', 'call 911 in the United States and Canada, 112 in Europe.']]) {
    await page.goto(path)
    await expect(page.locator('footer')).toContainText(tells)
  }
})

test('an address for a city we do not have', async ({ page }) => {
  await page.goto('/cities/atlantis')
  await expect(page.getByRole('heading', { name: 'No list for this city' })).toBeVisible()
  await expect(page.getByRole('link', { name: 'All cities' })).toBeVisible()
})
