import { load } from '../testkit/agentloft.mjs'

const { defineConfig, devices }: typeof import('@playwright/test') = await load('client/node_modules/@playwright/test/index.mjs')

export default defineConfig({
  testDir: '.',
  testMatch: '*.spec.ts',
  workers: 1,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  retries: 0,
  reporter: 'list',
  // Without a trace's snapshots: they run code in every frame, which Chromium takes for an act of the person's there. Nor pictures:
  // WebKit's leave surfaces behind in a Mac's WindowServer until the login session ends.
  use: { trace: { mode: 'retain-on-failure', snapshots: false, screenshots: false }, video: 'off', actionTimeout: 15_000 },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
})
