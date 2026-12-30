import { defineConfig, devices } from '@playwright/test'

// One full journey in a browser (build plan Phase 10). Runs against `vite preview`.
// Locally it uses the installed Microsoft Edge; in CI, Playwright's own Chromium.
export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  reporter: 'list',
  use: {
    baseURL: 'http://localhost:4173',
    ...devices['Pixel 7'],
    channel: process.env.CI ? undefined : 'msedge',
    // Route mocks must reach every request; the offline test turns the worker back on itself.
    serviceWorkers: 'block',
  },
  webServer: {
    command: 'npx vite preview --port 4173 --strictPort',
    url: 'http://localhost:4173',
    reuseExistingServer: true,
    timeout: 60_000,
  },
})
