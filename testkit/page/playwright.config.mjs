// The page by itself, in Chromium and WebKit at once: `node scripts/test.mjs page` runs `test/page/`, `… bytes` runs `test/bytes/`.

import { availableParallelism } from 'node:os'
import { join } from 'node:path'
import { load, PLUGIN } from '../agentloft.mjs'

const { defineConfig, devices } = await load('client/node_modules/@playwright/test/index.mjs')

export default defineConfig({
  testDir: join(PLUGIN, 'test', process.env.PAGE_TESTS ?? 'page'),
  testMatch: '*.mjs',
  outputDir: 'test-results',
  fullyParallel: true,
  // More of them only wait for each other: WebKit's pages share what draws them.
  workers: Math.min(4, Math.max(2, Math.floor(availableParallelism() / 2))),
  timeout: 20_000,
  expect: { timeout: 4_000 },
  retries: 0,
  reporter: process.env.PAGE_REPORTER ?? 'list',
  // No trace: a test is short, and WebKit's pictures of one leave surfaces behind in a Mac's WindowServer until the session ends.
  use: { trace: 'off', video: 'off', actionTimeout: 4_000, viewport: { width: 1000, height: 700 } },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1000, height: 700 } } },
    { name: 'webkit', use: { ...devices['Desktop Safari'], viewport: { width: 1000, height: 700 } } },
  ],
})
