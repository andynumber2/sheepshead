import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['shared/**/*.test.{js,ts}', 'tests/functions/**/*.test.js'],
    passWithNoTests: true,
  },
})
