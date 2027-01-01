// The full game, against the real server and a new, empty database.
import { defineConfig } from '@playwright/test'
import screens from './playwright.config.js'

const PORT = 8790

export default defineConfig({
  ...screens,
  testIgnore: [],
  testMatch: 'flow.spec.js',
  outputDir: './results/full-game',
  use: { ...screens.use, baseURL: `http://localhost:${PORT}` },
  webServer: {
    command: 'node scripts/e2e-server.mjs',
    cwd: '..',
    url: `http://localhost:${PORT}`,
    timeout: 120_000,
    reuseExistingServer: false,
  },
})
