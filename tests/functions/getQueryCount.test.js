import { describe, test, expect, beforeEach, afterEach } from 'vitest'
import { createTestDb, seedHumanGame } from './helpers.js'
import { onRequestGet as gameGet } from '../../functions/api/games/[id]/index.js'

let DB
let dispose

beforeEach(async () => {
  const db = await createTestDb()
  DB = db.DB
  dispose = db.dispose
})

afterEach(async () => {
  await dispose()
})

describe('game GET query budget', () => {
  test('an active game with a present caller and nothing stale runs at most 7 statements', async () => {
    const { gameId, humans } = await seedHumanGame(DB, { humans: 2 })
    let prepared = 0
    const counting = new Proxy(DB, {
      get(target, prop) {
        if (prop === 'prepare') {
          return (...args) => { prepared++; return target.prepare(...args) }
        }
        const value = target[prop]
        return typeof value === 'function' ? value.bind(target) : value
      },
    })
    const res = await gameGet({
      request: new Request('http://test/handler', { method: 'GET', headers: { Cookie: humans[1].cookie } }),
      env: { DB: counting },
      params: { id: String(gameId) },
    })
    expect(res.status).toBe(200)
    expect(prepared).toBeLessThanOrEqual(7)
  })
})
