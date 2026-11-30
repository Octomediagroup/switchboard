import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests',
  // The live smoke test talks to the real sites; run it on purpose with LIVE=1.
  testIgnore: process.env.LIVE ? [] : ['**/live.smoke.spec.ts'],
  timeout: 240_000,
  workers: 1,
  reporter: [['list']],
  outputDir: 'test-results/artifacts'
})
