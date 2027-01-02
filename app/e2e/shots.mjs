// Makes every picture in the project from the real app and a real MTA feed file.
//   npm run build && npx vite preview --port 4173     (in one terminal)
//   node e2e/shots.mjs ../data/recording/public/live.json            (all of them)
//   node e2e/shots.mjs ../data/recording/public/live.json forecast   (only the ones you name)
//   node e2e/shots.mjs https://lift-odds.amplify.app                 (README pictures, from the live site as it is)
// Writes public/shots/ (home page), docs/screenshots/ (README), the app icons and the share image.
import { chromium } from '@playwright/test'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'

const site = process.argv[2].startsWith('https://') ? process.argv[2] : null
const live = site ? null : readFileSync(process.argv[2], 'utf8')
const only = process.argv.slice(3)
const skip = (name) => only.length > 0 && !only.includes(name)
const age = site ? 0 : (Date.now() - Date.parse(JSON.parse(live).checked_at)) / 60_000
if (age > 8) throw new Error(`The feed file is ${Math.round(age)} minutes old. The app rightly gives no answer from it. Run scripts/record_local.py first.`)
const pub = new URL('../public/', import.meta.url)
const out = new URL('shots/', pub)
const docs = new URL('../../docs/screenshots/', import.meta.url)
for (const d of [out, docs]) mkdirSync(d, { recursive: true })
const browser = await chromium.launch({ channel: process.env.CI ? undefined : 'msedge' })

async function open(path, viewport, deviceScaleFactor) {
  const page = await browser.newPage({ viewport, deviceScaleFactor, serviceWorkers: 'block' })
  if (!site) await page.route('**/data/live.json', (r) => r.fulfill({ contentType: 'application/json', body: live }))
  await page.goto(`${site ?? 'http://localhost:4173'}${path}`)
  return page
}

async function shot(name, path, top, before) {
  if (site || skip(name)) return
  const page = await open(path, { width: 390, height: 760 }, 1.5)
  const el = page.locator(top).first()
  await el.waitFor()
  await page.waitForLoadState('networkidle')
  await before?.(page)
  await el.evaluate((e) => scrollTo(0, e.getBoundingClientRect().top + scrollY - 20))
  // Check these words against the alt text in src/Showcase.tsx: live data changes between runs.
  console.log(`${name}: ${(await el.innerText()).replace(/\s+/g, ' ').slice(0, 130)}`)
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

async function doc(name, path, ready, top, before, viewport = { width: 412, height: 915 }) {
  if (skip(name)) return
  const page = await open(path, viewport, 1.5)
  await page.locator(ready).first().waitFor()
  await page.waitForLoadState('networkidle')
  await before?.(page)
  if (top) await page.locator(top).first().evaluate((e) => scrollTo(0, e.getBoundingClientRect().top + scrollY - 20))
  // Check these words against the alt text in README.md too.
  console.log(`${name}: ${(await page.locator('main').innerText()).replace(/\s+/g, ' ').slice(0, 160)}`)
  await page.screenshot({ path: new URL(`${name}.png`, docs).pathname.replace(/^\/(\w:)/, '$1') })
  await page.close()
}

/** Pictures drawn here rather than in the app: the icons and the link preview. */
async function draw(name, width, height, html) {
  if (site || skip(name)) return
  const page = await browser.newPage({ viewport: { width, height } })
  const font = readFileSync(new URL('../node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2', import.meta.url)).toString('base64')
  await page.setContent(`<style>@font-face{font-family:G;src:url(data:font/woff2;base64,${font});font-weight:100 900}*{box-sizing:border-box;margin:0}body{font-family:G;background:#ffc21a;color:#111}</style>${html}`)
  await page.evaluate(() => document.fonts.ready)
  writeFileSync(new URL(name, pub), await page.screenshot())
  await page.close()
}

const logo = readFileSync(new URL('favicon.svg', pub), 'utf8')
const square = logo.replace(' rx="14"', '') // phones cut their own corners
const icon = (px) => draw(`icon-${px}.png`, px, px, `<div style="width:${px}px;height:${px}px">${square}</div>`)
const mark = (left, label, dash) => `<div style="position:absolute;left:${left}%;top:-16px;height:112px;border-left:8px ${dash} #111"><b style="position:absolute;bottom:118px;left:-4px;transform:translateX(-50%);white-space:nowrap;font-size:32px">${label}</b></div>`
const in12Hours = async (page) => {
  const slider = page.getByRole('slider', { name: 'Time you travel' })
  await slider.fill('24')
  await slider.blur()
}

await Promise.all([
  shot('lift', '/replay/EL235@20180416T1650Z', '.card'),
  shot('trip', '/trip/153,619/180-240', '.verdict'),
  shot('station', '/station/98', '.card'),
  shot('forecast', '/forecast', '.sky', in12Hours),
])
await Promise.all([
  doc('home', '/', '.tiles'),
  doc('forecast', '/forecast', '.sky', null, in12Hours, { width: 1280, height: 1080 }),
  doc('verdict', '/replay/EL235@20180416T1650Z', '.timebar', '.timebar', (p) => p.getByRole('button', { name: 'In 3 hours' }).click()),
  doc('trip', '/trip/153,619/180-240', '.verdict', '.verdict'),
  doc('station', '/station/98', '.card'),
  doc('scorecard', '/scorecard', '.card'),
  doc('cities', '/cities', '.cities', null, undefined, { width: 1280, height: 1180 }),
  doc('boston', '/cities/boston', '.hours', '.outages > li:has(.hours)'),
  doc('way-round', '/cities/boston', '.way', '.outages > li:has(.way + p, .way):has-text("We checked")', (p) => p.locator('.outages > li', { hasText: 'We checked' }).first().locator('summary').click()),
  doc('live-marks', '/cities/boston', '#live-score', 'section:has(> #live-score)'),
  doc('weakest', '/cities/boston', '#weakest', 'section:has(> #weakest)'),
  doc('staff-card', '/cities/vienna', '.outages', null, (p) => p.getByRole('button', { name: /Card for station staff/ }).last().click()),
  doc('replay', '/replay/EL235@20180416T1650Z', '.outcome', '.outcome', (p) => p.getByRole('button', { name: 'Show what really happened' }).click()),
])
await Promise.all([
  icon(180),
  icon(512),
  draw('share.png', 1200, 630, `
    <div style="padding:56px 64px;height:630px;display:flex;flex-direction:column">
      <div style="display:flex;align-items:center;gap:16px;font-size:40px;font-weight:700"><div style="width:72px;margin-left:-17px">${logo}</div>Lift Odds</div>
      <h1 style="font-size:92px;line-height:1;letter-spacing:-.05em;font-weight:800;margin:34px 0 0">The sign gives one time.<br>Will the lift be back?</h1>
      <div style="position:relative;height:80px;margin-top:112px">
        <div style="display:flex;height:80px;border-radius:24px;overflow:hidden;border:6px solid #111"><i style="width:22%;background:#a82418"></i><i style="width:40%;background:#fff3cf"></i><i style="flex:1;background:#0b6e37"></i></div>
        ${mark(36, 'The sign', 'solid')}${mark(62, '9 in 10 back', 'dashed')}
      </div>
    </div>`),
])
await browser.close()
