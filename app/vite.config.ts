import { readFile } from 'node:fs/promises'
import react from '@vitejs/plugin-react'
import { type Plugin, type UserConfig, defineConfig, loadEnv } from 'vite'

/** We say "no tracking". This makes the browser enforce it: the page may run only our own code and
 *  connect only to this site and our own data files. A static site on Amplify cannot set response
 *  headers, so the policy goes in the page. Left out in dev, where Vite needs inline scripts. */
function onlyUs(env: Record<string, string>): Plugin {
  const data = env.VITE_DATA_URL ? new URL(env.VITE_DATA_URL).origin : ''
  const policy = [
    "default-src 'none'", "script-src 'self'", "style-src 'self'", "font-src 'self'", "img-src 'self' data:",
    `connect-src 'self' ${data}`.trim(), "manifest-src 'self'", "worker-src 'self'", "base-uri 'none'", "form-action 'none'",
  ].join('; ')
  const site = env.VITE_SITE_URL?.replace(/\/$/, '')
  return {
    name: 'only-us',
    apply: 'build',
    transformIndexHtml: () => [
      { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: policy }, injectTo: 'head-prepend' },
      // Link previews need a full address, which we only know once the site has one.
      ...(site
        ? [
            { tag: 'meta', attrs: { property: 'og:url', content: site }, injectTo: 'head' as const },
            { tag: 'meta', attrs: { property: 'og:image', content: `${site}/share.png` }, injectTo: 'head' as const },
            { tag: 'meta', attrs: { name: 'twitter:card', content: 'summary_large_image' }, injectTo: 'head' as const },
          ]
        : []),
    ],
  }
}

/** `npm run dev` reads what scripts/record_local.py saved, so live data works with no AWS account. */
function localRecording(): Plugin {
  const folder = new URL('../data/recording/public/', import.meta.url)
  return {
    name: 'local-recording',
    configureServer(server) {
      server.middlewares.use('/data', (req, res, next) => {
        const name = /^\/(live|status|odds|history|scorecard|cities)\.json(\?|$)/.exec(req.url ?? '')?.[1]
        if (!name) return next()
        readFile(new URL(`${name}.json`, folder)).then(
          (body) => res.setHeader('Content-Type', 'application/json').end(body),
          () => next(),
        )
      })
    },
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const config = {
    plugins: [react(), onlyUs(loadEnv(mode, process.cwd())), localRecording()],
    // Unit tests live next to the code in src/. Browser journeys in e2e/ run with Playwright.
    test: { include: ['src/**/*.test.ts'] },
  }
  return config as UserConfig
})
