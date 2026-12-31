// Serves the built app and the real API for the browser tests, on a new, empty
// local database each time. Nothing here can reach the live database.
import { spawn, execFileSync } from 'node:child_process'
import { rmSync } from 'node:fs'

const STATE = '.e2e-state'
// Kept with each GitHub run, because Wrangler may print nothing useful when it quits.
const LOGS = 'e2e/logs'
for (const folder of [STATE, LOGS]) rmSync(folder, { recursive: true, force: true })
const env = { ...process.env, WRANGLER_LOG_PATH: LOGS }
execFileSync('npx', ['wrangler', 'd1', 'migrations', 'apply', 'sheepshead-db', '--local', '--persist-to', STATE], { stdio: 'inherit', env: { ...env, CI: 'true' } })
const server = spawn('npx', ['wrangler', 'pages', 'dev', 'frontend/dist', '--port', '8790', '--persist-to', STATE], { stdio: 'inherit', env })
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.kill(signal))
server.on('exit', code => process.exit(code ?? 0))
