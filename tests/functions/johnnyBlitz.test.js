import { describe, test, expect, beforeEach, afterEach } from 'vitest'
import { createTestDb, createHuman, seedHumanGame, callHandler, getGame, readState } from './helpers.js'
import { onRequest as lobby } from '../../functions/api/games/index.js'
import { onRequestPatch as settingsPatch } from '../../functions/api/games/[id]/settings.js'
import { dealNextHand } from '../../functions/api/_botHelpers.js'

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

async function storedJohnnyBlitz(cookie, settings) {
  const res = await callHandler(lobby, DB, 0, { method: 'POST', cookie, body: { name: 'g', settings } })
  expect(res.status).toBe(201)
  const created = await res.json()
  const row = await DB.prepare('SELECT settings_json FROM games WHERE id = ?').bind(created.id).first()
  await DB.prepare("UPDATE games SET status = 'complete' WHERE id = ?").bind(created.id).run()
  return JSON.parse(row.settings_json).johnny_blitz
}

describe('johnny_blitz game option', () => {
  test('create stores johnny_blitz and defaults it to false', async () => {
    const human = await createHuman(DB)
    expect(await storedJohnnyBlitz(human.cookie, { johnny_blitz: true })).toBe(true)
    expect(await storedJohnnyBlitz(human.cookie, {})).toBe(false)
    expect(await storedJohnnyBlitz(human.cookie, { johnny_blitz: 'yes' })).toBe(false)
  })

  test('a game without the key reads as off', async () => {
    const { gameId, humans } = await seedHumanGame(DB)
    const game = await getGame(DB, gameId, humans[0].cookie)
    expect(game.settings.johnny_blitz).toBe(false)
    expect((await readState(DB, gameId)).state.johnny_blitz).toBe(false)
  })

  test('the first deal uses the option', async () => {
    const { gameId } = await seedHumanGame(DB, { settings: { johnny_blitz: true } })
    expect((await readState(DB, gameId)).state.johnny_blitz).toBe(true)
  })

  test('a change applies from the next deal', async () => {
    const { gameId, humans } = await seedHumanGame(DB)
    const res = await callHandler(settingsPatch, DB, gameId, {
      method: 'PATCH', cookie: humans[0].cookie, body: { johnny_blitz: true },
    })
    expect(res.status).toBe(200)
    const { state } = await readState(DB, gameId)
    expect(state.johnny_blitz).toBe(false)
    const next = await dealNextHand(DB, gameId, state, { multiplier: 1 }, [])
    expect(next.johnny_blitz).toBe(true)
  })

  test('rejects a non-boolean', async () => {
    const { gameId, humans } = await seedHumanGame(DB)
    const res = await callHandler(settingsPatch, DB, gameId, {
      method: 'PATCH', cookie: humans[0].cookie, body: { johnny_blitz: 1 },
    })
    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe('johnny_blitz must be a boolean.')
  })

  test('changing another setting leaves it off', async () => {
    const { gameId, humans } = await seedHumanGame(DB)
    const res = await callHandler(settingsPatch, DB, gameId, {
      method: 'PATCH', cookie: humans[0].cookie, body: { reveal_partner: true },
    })
    expect((await res.json()).settings.johnny_blitz).toBe(false)
  })
})
