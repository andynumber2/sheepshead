import { afterAll } from 'vitest'
import { createTestHarness } from 'wrangler'
import { readdirSync, readFileSync } from 'node:fs'

// A real D1 database for the tests, in memory.
//
// Starting one is slow, so a test file starts only one, and createTestDb() empties it.
//
// Wrangler's getPlatformProxy() gives a D1 database too, but it sends three HTTP requests
// for each query: prepare(), bind(), and the query. A test that plays a hand runs about
// 400 queries, and nearly all of that time went into the requests. So this client keeps
// one WebSocket open to the worker in d1Worker.js, and sends each query as one message.
const server = createTestHarness({
  workers: [{
    config: {
      name: 'test-db',
      main: 'tests/functions/d1Worker.js',
      compatibility_date: '2024-09-23',
      d1_databases: [{ binding: 'DB', database_name: 'test-db', database_id: 'test-db' }],
    },
  }],
})
let connected = null
let lastId = 0
// Queries that have no answer yet, by id. Several can be open at the same time.
const waiting = new Map()

async function connect() {
  const { url } = await server.listen()
  const socket = new WebSocket(url)
  socket.addEventListener('message', ({ data }) => {
    const { id, result, error } = JSON.parse(data)
    const { resolve, reject } = waiting.get(id)
    waiting.delete(id)
    if (error) reject(new Error(error))
    else resolve(result)
  })
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve)
    socket.addEventListener('error', reject)
  })
  return socket
}

afterAll(async () => {
  if (!connected) return
  const socket = await connected
  socket.close()
  await server.close()
})

async function send(batch, statements) {
  const socket = await connected
  lastId++
  const id = lastId
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject })
    socket.send(JSON.stringify({ id, batch, statements }))
  })
}

// D1 refuses every other type. Without this check, JSON would turn undefined into null,
// and a test would pass on code that fails in production.
function checkArgument(value) {
  if (value === null || ['string', 'number', 'boolean'].includes(typeof value)) return
  throw new Error(`D1_TYPE_ERROR: Type '${typeof value}' not supported for value '${value}'`)
}

function createStatement(sql, args = []) {
  const all = () => send(false, [{ sql, args }])
  return {
    sql,
    args,
    bind: (...values) => {
      values.forEach(checkArgument)
      return createStatement(sql, values)
    },
    all,
    run: all,
    first: async column => {
      const { results } = await all()
      if (results.length === 0) return null
      if (column === undefined) return results[0]
      if (!(column in results[0])) throw new Error(`D1_COLUMN_NOTFOUND: Column not found (${column})`)
      return results[0][column]
    },
  }
}

const DB = {
  prepare: sql => createStatement(sql),
  batch: statements => send(true, statements),
}

// Splits a migration file into single statements. Comment lines are dropped
// first so that a semicolon inside a comment cannot split a statement.
function splitStatements(sql) {
  const withoutComments = sql
    .split('\n')
    .filter(line => !line.trim().startsWith('--'))
    .join('\n')
  return withoutComments
    .split(';')
    .map(s => s.replace(/\s+/g, ' ').trim())
    .filter(s => s.length > 0)
}

function readMigrations() {
  const files = readdirSync('migrations').filter(f => f.endsWith('.sql')).sort()
  return files.flatMap(file => splitStatements(readFileSync(`migrations/${file}`, 'utf8')))
}

// Returns an empty database with every migration applied. A test file has only one
// database, so this also removes everything that earlier tests in the file stored.
export async function createTestDb() {
  if (!connected) connected = connect()
  const { results: tables } = await DB.prepare(
    `SELECT name FROM sqlite_master
     WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'
     ORDER BY rowid DESC`
  ).all()
  // Newest first, so that no table is dropped while another still refers to it.
  const drops = tables.map(table => `DROP TABLE ${table.name}`)
  await DB.batch([...drops, ...readMigrations()].map(sql => DB.prepare(sql)))
  return DB
}
