// The screen tests. They answer every /api call themselves (support/mockApi.js), so they
// need only the built files, and a Wrangler crash cannot fail them. Tests that need the
// real server go in full-game.config.js: Playwright starts every server in a config.
import { defineConfig, devices } from '@playwright/test'

const PORT = 8791

export default defineConfig({
  testDir: '.',
  testIgnore: 'flow.spec.js',
  outputDir: './results/screens',
  fullyParallel: true,
  workers: '75%',
  forbidOnly: !!process.env.CI,
  timeout: 60_000,
  reporter: process.env.CI ? [['list'], ['github']] : [['line']],
  use: {
    baseURL: `http://localhost:${PORT}`,
    reducedMotion: 'reduce',
    actionTimeout: 10_000,
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    // iPhones run Safari, so the table and everything marked @phone also run in its engine.
    { name: 'webkit', grep: /@phone|@table/, use: { ...devices['Desktop Safari'] } },
  ],
  webServer: {
    command: `npm run preview -w frontend -- --port ${PORT} --strictPort`,
    cwd: '..',
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
  },
})
