import { defineConfig, devices } from '@playwright/test'

const PORT = 8790

export default defineConfig({
  testDir: '.',
  outputDir: './results',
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
    command: 'npm run e2e:server',
    cwd: '..',
    url: `http://localhost:${PORT}`,
    timeout: 120_000,
    reuseExistingServer: false,
  },
})
