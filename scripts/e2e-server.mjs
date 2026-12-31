// Serves the built app and the real API for the browser tests, on a new, empty
// local database each time. Nothing here can reach the live database.
import { spawn, execFileSync } from 'node:child_process'
import { rmSync } from 'node:fs'

const STATE = '.e2e-state'
rmSync(STATE, { recursive: true, force: true })
execFileSync('npx', ['wrangler', 'd1', 'migrations', 'apply', 'sheepshead-db', '--local', '--persist-to', STATE], { stdio: 'inherit', env: { ...process.env, CI: 'true' } })
const server = spawn('npx', ['wrangler', 'pages', 'dev', 'frontend/dist', '--port', '8790', '--persist-to', STATE], { stdio: 'inherit' })
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.kill(signal))
server.on('exit', code => process.exit(code ?? 0))
