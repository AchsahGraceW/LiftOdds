// Lift Odds service worker: keeps the app and the last answer readable with no signal.
// App files: cache first. Data files: network first, falling back to the last copy.
// The app itself hides the verdict once the data is over 10 minutes old.
const CACHE = 'liftodds-v4'
const SHELL = ['/', '/manifest.webmanifest', '/favicon.svg', '/data/stations.json', '/data/baseline.json', '/data/network.json', '/data/impact.json']

// The JS and CSS bundles have hashed names, so read them out of index.html at install time.
// Fetching them here (not on first use) matters: a revalidated response is a 304 with no body,
// which cannot be cached, and the app would then be blank offline.
async function precache() {
  const c = await caches.open(CACHE)
  const html = await (await fetch('/', { cache: 'reload' })).text()
  const assets = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1])
  await c.addAll([...SHELL.map((u) => new Request(u, { cache: 'reload' })), ...assets.map((u) => new Request(u, { cache: 'reload' }))])
}

self.addEventListener('install', (e) => {
  e.waitUntil(precache().then(() => self.skipWaiting()))
})

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  )
})

function keep(req, res) {
  if (res.ok && res.status === 200) {
    const copy = res.clone()
    caches.open(CACHE).then((c) => c.put(req, copy))
  }
  return res
}

self.addEventListener('fetch', (e) => {
  const req = e.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.pathname.endsWith('.json')) {
    e.respondWith(
      fetch(req)
        .then((res) => keep(req, res))
        .catch(() => caches.match(req, { ignoreSearch: true }).then((hit) => hit || Response.error())),
    )
    return
  }
  if (url.origin !== location.origin) return
  if (req.mode === 'navigate') {
    // Pages: network first so a new deploy shows at once; the cached shell when offline.
    e.respondWith(fetch(req).then((res) => keep('/', res)).catch(() => caches.match('/')))
    return
  }
  e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => keep(req, res))))
})
