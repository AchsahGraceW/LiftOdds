import { defineConfig, devices } from '@playwright/test'

// One full journey in a browser (build plan Phase 10). Runs against `vite preview`.
// Locally it uses the installed Microsoft Edge; in CI, Playwright's own Chromium.
export default defineConfig({
  testDir: './e2e',
  // Both limits only cut off a test that hangs. A busy computer must not look like a fault in the app.
  timeout: 60_000,
  expect: { timeout: 15_000 },
  // Every test is independent, so they share out over the machine's cores.
  fullyParallel: true,
  // In CI, 'github' turns each failure into an annotation readable without log access.
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  retries: process.env.CI ? 1 : 0,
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
