// Takes the home page screenshots from the real app with a real MTA feed file.
//   npm run build && npx vite preview --port 4173     (in one terminal)
//   node e2e/shots.mjs ../data/recording/public/live.json
import { chromium } from '@playwright/test'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'

const live = readFileSync(process.argv[2], 'utf8')
const out = new URL('../public/shots/', import.meta.url)
mkdirSync(out, { recursive: true })
const browser = await chromium.launch({ channel: process.env.CI ? undefined : 'msedge' })

async function shot(name, path, top) {
  const page = await browser.newPage({ viewport: { width: 390, height: 760 }, deviceScaleFactor: 1.5, serviceWorkers: 'block' })
  await page.route('**/data/live.json', (r) => r.fulfill({ contentType: 'application/json', body: live }))
  await page.goto(`http://localhost:4173${path}`)
  const el = page.locator(top).first()
  await el.waitFor()
  await page.waitForLoadState('networkidle')
  await el.evaluate((e) => scrollTo(0, e.getBoundingClientRect().top + scrollY - 20))
  const png = (await page.screenshot()).toString('base64')
  const webp = await page.evaluate(async (b64) => {
    const img = new Image()
    img.src = `data:image/png;base64,${b64}`
    await img.decode()
    const c = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height })
    c.getContext('2d').drawImage(img, 0, 0)
    return c.toDataURL('image/webp', 0.85).split(',')[1]
  }, png)
  writeFileSync(new URL(`${name}.webp`, out), Buffer.from(webp, 'base64'))
  await page.close()
}

await Promise.all([
  shot('lift', '/replay/EL235@20180416T1650Z', '.card'),
  shot('trip', '/trip/153,167/180-240', '.verdict'),
  shot('station', '/station/98', '.card'),
])
await browser.close()
