// Runs both groups of browser tests on one build. The second group runs even if the first fails.
import { spawnSync } from 'node:child_process'

const run = (...command) => spawnSync('npx', command, { stdio: 'inherit' }).status === 0
const screens = run('playwright', 'test', '-c', 'e2e/playwright.config.js')
const fullGame = run('playwright', 'test', '-c', 'e2e/full-game.config.js')
if (!screens) console.error('The screen tests failed.')
if (!fullGame) console.error('The full-game test failed.')
if (!screens || !fullGame) process.exit(1)
