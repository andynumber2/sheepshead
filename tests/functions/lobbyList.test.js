import { describe, test, expect, beforeEach, afterEach } from 'vitest'
import { createTestDb, seedHumanGame } from './helpers.js'
import { onRequest as gamesHandler } from '../../functions/api/games/index.js'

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

async function lobbyRow(gameId, cookie) {
  const res = await gamesHandler({
    request: new Request('http://test/api/games', { method: 'GET', headers: { Cookie: cookie } }),
    env: { DB },
  })
  const list = await res.json()
  return list.find(g => g.id === gameId)
}

describe('lobby list my_seat_replaced', () => {
  test('true for a replaced seat, false for left and for a normal seat', async () => {
    const { gameId, humans } = await seedHumanGame(DB, { humans: 3 })
    await DB.prepare("UPDATE game_players SET stand_in = 'replaced' WHERE game_id = ? AND user_id = ?")
      .bind(gameId, humans[1].userId).run()
    await DB.prepare("UPDATE game_players SET stand_in = 'left' WHERE game_id = ? AND user_id = ?")
      .bind(gameId, humans[2].userId).run()

    const replaced = await lobbyRow(gameId, humans[1].cookie)
    expect(replaced.my_seat_replaced).toBe(true)
    expect(replaced.is_member).toBe(false)

    expect((await lobbyRow(gameId, humans[2].cookie)).my_seat_replaced).toBe(false)
    expect((await lobbyRow(gameId, humans[0].cookie)).my_seat_replaced).toBe(false)
  })
})
