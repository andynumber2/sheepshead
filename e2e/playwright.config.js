import { defineConfig, devices } from '@playwright/test'

const PORT = 8790

export default defineConfig({
  testDir: '.',
  outputDir: './results',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  timeout: 60_000,
  reporter: process.env.CI ? [['list'], ['github']] : [['line']],
  use: {
    baseURL: `http://localhost:${PORT}`,
    reducedMotion: 'reduce',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    // iPhones run Safari, so everything marked @phone also runs in its engine.
    { name: 'webkit', grep: /@phone/, use: { ...devices['Desktop Safari'] } },
  ],
  webServer: {
    command: 'npm run e2e:server',
    cwd: '..',
    url: `http://localhost:${PORT}`,
    timeout: 120_000,
    reuseExistingServer: false,
  },
})
