// Browser smoke tests: run against the Vite dev server, whose /v1 proxy talks to the live API (read-only).
// Locally `npm test` uses an installed Edge (PW_CHANNEL=msedge) or Playwright's Chromium; CI installs Chromium.
import { defineConfig, devices } from '@playwright/test';

const PORT = 5180;

export default defineConfig({
  testDir: 'tests',
  // 45 s until 2026-11-26: the header search loads every list (≈ 7 MB) on first use, 15–20 s on the CI runner. Twice as long
  // on CI since 2026-12-30: with ≈ 5,300 works a page with every entry loads 3–7 MB from Switzerland to a US runner and
  // draws in software — tests that take 5–25 s here ran past 60 s there (one green run of six that day)
  timeout: process.env.CI ? 120_000 : 60_000,
  expect: { timeout: process.env.CI ? 60_000 : 30_000 },
  retries: process.env.CI ? 1 : 0,
  // in CI also 'github': failures become annotations on the run, readable without signing in
  reporter: process.env.CI ? [['list'], ['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}/`,
    // a trace only on the retry (2026-12-30): recorded on every test it snapshots the page at every step — the start map
    // with every entry has ≈ 25,000 elements, and a click took 32 s instead of 2.5 s. Locally: --trace on.
    trace: 'on-first-retry',
    channel: process.env.PW_CHANNEL || undefined,
    // MapLibre needs WebGL; headless browsers provide it through SwiftShader
    launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] },
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 900 } }, testIgnore: /mobile\.spec\.ts/ },
    { name: 'phone', use: { ...devices['Pixel 7'] }, testMatch: /mobile\.spec\.ts/ },
  ],
  webServer: {
    // a stand-in admin host for the account's pages (study sets): the tests answer its requests (tests/sets.spec.ts)
    command: `VITE_ADMIN_BASE=http://admin.test npx vite --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}/`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
