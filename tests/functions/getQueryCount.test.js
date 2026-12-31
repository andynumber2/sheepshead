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
  test('bounds score reads to the current game and day', async () => {
    const { gameId, humans } = await seedHumanGame(DB, { humans: 2 })
    let prepared = 0
    const statements = []
    const counting = new Proxy(DB, {
      get(target, prop) {
        if (prop === 'prepare') {
          return (...args) => { prepared++; statements.push(args[0]); return target.prepare(...args) }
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
    const body = await res.clone().text()
    expect(res.status, body).toBe(200)
    expect(prepared).toBeLessThanOrEqual(8)
    const scoreQueries = statements.filter(sql => /FROM score_events/i.test(sql))
    expect(scoreQueries).toHaveLength(2)
    expect(scoreQueries[0]).toMatch(/game_id = \?1 AND user_id IN/)
    expect(scoreQueries[1]).toMatch(/recorded_at >= \?2 AND recorded_at < \?3/)
  })
})
