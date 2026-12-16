import { describe, test, expect, beforeEach, afterEach } from 'vitest'
import { createTestDb, createHuman, seedHumanGame, callHandler, getGame } from './helpers.js'
import { onRequest as lobby } from '../../functions/api/games/index.js'
import { onRequestPatch as settingsPatch } from '../../functions/api/games/[id]/settings.js'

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

async function storedSettings(gameId) {
  const row = await DB.prepare('SELECT settings_json FROM games WHERE id = ?').bind(gameId).first()
  return JSON.parse(row.settings_json)
}

async function createAndRead(cookie, settings) {
  const res = await callHandler(lobby, DB, 0, { method: 'POST', cookie, body: { name: 'g', settings } })
  expect(res.status).toBe(201)
  const created = await res.json()
  const stored = await storedSettings(created.id)
  // Free the creator to create the next game.
  await DB.prepare("UPDATE games SET status = 'complete' WHERE id = ?").bind(created.id).run()
  return stored
}

// Seeds a game, then removes `key` from its stored settings, as for a game
// created before the option existed.
async function seedGameWithoutKey(key) {
  const seeded = await seedHumanGame(DB)
  await DB.prepare('UPDATE games SET settings_json = json_remove(settings_json, ?) WHERE id = ?')
    .bind(`$.${key}`, seeded.gameId).run()
  expect(key in (await storedSettings(seeded.gameId))).toBe(false)
  return seeded
}

function patch(gameId, cookie, body) {
  return callHandler(settingsPatch, DB, gameId, { method: 'PATCH', cookie, body })
}

for (const key of ['misdeal', 'brent_rule']) {
  describe(`${key} game option`, () => {
    test('create stores it and defaults it to true', async () => {
      const human = await createHuman(DB)
      expect((await createAndRead(human.cookie, { [key]: false }))[key]).toBe(false)
      expect((await createAndRead(human.cookie, { [key]: true }))[key]).toBe(true)
      expect((await createAndRead(human.cookie, {}))[key]).toBe(true)
    })

    test('create coerces a non-boolean to the default', async () => {
      const human = await createHuman(DB)
      expect((await createAndRead(human.cookie, { [key]: 'no' }))[key]).toBe(true)
      expect((await createAndRead(human.cookie, { [key]: 0 }))[key]).toBe(true)
    })

    test('a game without the key reads as on', async () => {
      const { gameId, humans } = await seedGameWithoutKey(key)
      const game = await getGame(DB, gameId, humans[0].cookie)
      expect(game.settings[key]).toBe(true)
    })

    test('the lobby list reads a game without the key as on', async () => {
      const { gameId, humans } = await seedGameWithoutKey(key)
      const res = await callHandler(lobby, DB, 0, { method: 'GET', cookie: humans[0].cookie })
      const listed = (await res.json()).find(g => g.id === gameId)
      expect(listed.settings[key]).toBe(true)
    })

    test('PATCH false is stored and returned as false', async () => {
      const { gameId, humans } = await seedHumanGame(DB, { settings: { [key]: true } })
      const res = await patch(gameId, humans[0].cookie, { [key]: false })
      expect(res.status).toBe(200)
      expect((await res.json()).settings[key]).toBe(false)
      expect((await storedSettings(gameId))[key]).toBe(false)
      expect((await getGame(DB, gameId, humans[0].cookie)).settings[key]).toBe(false)
    })

    test('PATCH true is stored and returned as true', async () => {
      const { gameId, humans } = await seedHumanGame(DB, { settings: { [key]: false } })
      const res = await patch(gameId, humans[0].cookie, { [key]: true })
      expect((await res.json()).settings[key]).toBe(true)
      expect((await storedSettings(gameId))[key]).toBe(true)
    })

    test('PATCH rejects a non-boolean', async () => {
      const { gameId, humans } = await seedHumanGame(DB)
      const res = await patch(gameId, humans[0].cookie, { [key]: 1 })
      expect(res.status).toBe(400)
      expect((await res.json()).error).toBe(`${key} must be a boolean.`)
    })

    test('changing another setting does not add or change it', async () => {
      const { gameId, humans } = await seedGameWithoutKey(key)
      const res = await patch(gameId, humans[0].cookie, { reveal_partner: true })
      expect((await res.json()).settings[key]).toBe(true)
      expect(key in (await storedSettings(gameId))).toBe(false)

      const off = await seedHumanGame(DB, { settings: { [key]: false } })
      const offRes = await patch(off.gameId, off.humans[0].cookie, { reveal_partner: true })
      expect((await offRes.json()).settings[key]).toBe(false)
      expect((await storedSettings(off.gameId))[key]).toBe(false)
    })
  })
}
