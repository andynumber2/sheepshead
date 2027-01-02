import { describe, test, expect, beforeEach } from 'vitest'
import {
  createTestDb, seedGame, post, pauseAfterStateRead, conflictOnEveryStateRead,
  cookieFor, count, readState, seedDrivenGame, seedHumanGame,
} from './helpers.js'
import { onRequestPatch as settingsPatch } from '../../functions/api/games/[id]/settings.js'
import { currentPlayer, currentPicker, dealHand, getLegalCards, getPlayerView } from '../../shared/gameEngine.js'
import { replayActions } from '../../shared/actionReplay.js'
import { commitGame, ConflictError } from '../../functions/api/_gameWrites.js'
import { applyBotDecision } from '../../functions/api/_botHelpers.js'

let DB

beforeEach(async () => {
  DB = await createTestDb()
})

const playCount = (gameId, hand = 1) => count(
  DB, "SELECT COUNT(*) AS n FROM hand_actions WHERE game_id = ? AND hand_number = ? AND type = 'play_card'",
  gameId, hand
)

async function logChange(gameId, cookie) {
  return settingsPatch({
    request: new Request('http://test/settings', {
      method: 'PATCH',
      headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ log_change: true }),
    }),
    env: { DB },
    params: { id: String(gameId) },
  })
}

async function seatedPlayerIds(gameId) {
  const { results } = await DB.prepare(
    'SELECT user_id FROM game_players WHERE game_id = ? ORDER BY seat'
  ).bind(gameId).all()
  return results.map(r => String(r.user_id))
}

describe('test setup', () => {
  test('seedGame then bot_play returns 200', async () => {
    const { gameId, cookie } = await seedGame(DB)
    const res = await post(DB, gameId, { type: 'bot_play' }, cookie)
    expect(res.status).toBe(200)
  })
})

describe('two screens open on one game', () => {
  const positionOf = ({ state }) => ({ hand_number: state.handNumber, tricks: state.tricks.length, cards: state.currentTrick.length })

  test("both asking for the same bot's card plays it once", async () => {
    const { gameId, cookie } = await seedGame(DB)
    const at = positionOf(await readState(DB, gameId))
    const plays = await playCount(gameId)
    for (let i = 0; i < 2; i++) {
      const res = await post(DB, gameId, { type: 'bot_play', payload: at }, cookie)
      expect(res.status).toBe(200)
      expect(await playCount(gameId)).toBe(plays + 1)
    }
    const next = await post(DB, gameId, { type: 'bot_play', payload: positionOf(await readState(DB, gameId)) }, cookie)
    expect(next.status).toBe(200)
    expect(await playCount(gameId)).toBe(plays + 2)
  })

  // The request a screen sends for the player who has the turn, and that player's login.
  async function ownCard(gameId) {
    const saved = await readState(DB, gameId)
    const mover = currentPlayer(saved.state)
    const cardId = getLegalCards(saved.state, mover)[0].id
    return {
      mover,
      cookie: await cookieFor(DB, Number(mover)),
      body: { type: 'play_card', payload: { cardId, ...positionOf(saved) } },
    }
  }

  test('both playing the same card plays it once', async () => {
    const { gameId } = await seedDrivenGame(DB, 26)
    const { body, cookie } = await ownCard(gameId)
    for (let i = 0; i < 2; i++) {
      const res = await post(DB, gameId, body, cookie)
      expect(res.status).toBe(200)
      expect(await playCount(gameId)).toBe(27)
    }
  })

  test('both playing the same card at the same moment plays it once', async () => {
    const { gameId } = await seedDrivenGame(DB, 26)
    const { body, cookie } = await ownCard(gameId)
    const paused = pauseAfterStateRead(DB)
    const slower = post(paused.DB, gameId, body, cookie)
    await paused.reached
    const faster = await post(DB, gameId, body, cookie)
    paused.release()
    expect(faster.status).toBe(200)
    expect((await slower).status).toBe(200)
    expect(await playCount(gameId)).toBe(27)
  })

  test('the second is ignored when the first ended the hand', async () => {
    const { gameId } = await seedDrivenGame(DB, 29)
    const { body, cookie } = await ownCard(gameId)
    expect((await post(DB, gameId, body, cookie)).status).toBe(200)
    const after = await readState(DB, gameId)
    expect(after.state.handNumber).toBe(2)
    expect((await post(DB, gameId, body, cookie)).status).toBe(200)
    expect((await readState(DB, gameId)).version).toBe(after.version)
  })

  test('the second is ignored when the first paused the game and its player left', async () => {
    const { gameId } = await seedDrivenGame(DB, 29)
    const { mover, body, cookie } = await ownCard(gameId)
    const other = (await seatedPlayerIds(gameId)).find(id => id !== mover)
    await DB.prepare('UPDATE users SET is_bot = 0, bot_type = NULL WHERE id = ?').bind(Number(other)).run()
    await DB.prepare('UPDATE game_players SET leave_after_hand = 1 WHERE game_id = ? AND user_id = ?')
      .bind(gameId, Number(mover)).run()
    expect((await post(DB, gameId, body, cookie)).status).toBe(200)
    const game = await DB.prepare('SELECT status FROM games WHERE id = ?').bind(gameId).first()
    expect(game.status).toBe('waiting')
    expect(await seatedPlayerIds(gameId)).not.toContain(mover)
    expect((await post(DB, gameId, body, cookie)).status).toBe(200)
  })

  test('a card that is not late is still checked', async () => {
    const { gameId } = await seedDrivenGame(DB, 26)
    const { mover, body } = await ownCard(gameId)
    const other = (await seatedPlayerIds(gameId)).find(id => id !== mover)
    const res = await post(DB, gameId, body, await cookieFor(DB, Number(other)))
    expect(res.status).toBe(400)
    expect((await res.json()).error).toMatch(/Not your turn/)
    expect(await playCount(gameId)).toBe(26)
  })
})

describe('concurrent requests', () => {
  test('duplicate bot_play logs one move', async () => {
    const { gameId, cookie } = await seedGame(DB)
    const plays = await playCount(gameId)
    const before = await readState(DB, gameId)

    const paused = pauseAfterStateRead(DB)
    const pendingB = post(paused.DB, gameId, { type: 'bot_play' }, cookie)
    await paused.reached
    const a = await post(DB, gameId, { type: 'bot_play' }, cookie)
    paused.release()
    const b = await pendingB

    expect(a.status).toBe(200)
    expect(b.status).toBe(200)
    expect(await playCount(gameId)).toBe(plays + 1)
    expect((await readState(DB, gameId)).version).toBe(before.version + 1)
  })

  test('duplicate on the hand last card scores once', async () => {
    const { gameId, cookie } = await seedDrivenGame(DB, 29)

    const paused = pauseAfterStateRead(DB)
    const pendingB = post(paused.DB, gameId, { type: 'bot_play' }, cookie)
    await paused.reached
    const a = await post(DB, gameId, { type: 'bot_play' }, cookie)
    paused.release()
    const b = await pendingB

    expect(a.status).toBe(200)
    expect(b.status).toBe(200)
    expect(await count(DB, 'SELECT COUNT(*) AS n FROM score_events WHERE game_id = ? AND hand_number = 1', gameId)).toBe(5)
    expect(await count(DB, 'SELECT COUNT(*) AS n FROM hands WHERE game_id = ? AND hand_number = 2', gameId)).toBe(1)
    expect(await playCount(gameId, 1)).toBe(30)
  })

  test('human move that loses to a settings log line is retried', async () => {
    const { gameId, userId, cookie } = await seedGame(DB)
    const { state } = await readState(DB, gameId)
    const mover = currentPlayer(state)
    const moverCookie = await cookieFor(DB, Number(mover))
    const plays = await playCount(gameId)

    const paused = pauseAfterStateRead(DB)
    const pendingB = post(paused.DB, gameId, {
      type: 'play_card', payload: { cardId: getLegalCards(state, mover)[0].id },
    }, moverCookie)
    await paused.reached
    const a = await logChange(gameId, cookie)
    expect(a.status).toBe(200)
    paused.release()
    const b = await pendingB

    expect(b.status).toBe(200)
    expect(await playCount(gameId)).toBe(plays + 1)
    const saved = (await readState(DB, gameId)).state
    expect(saved.log.some(line => line.startsWith('Next Hand:'))).toBe(true)
  })

  test('bot_play that loses without the turn moving still plays', async () => {
    const { gameId, cookie } = await seedGame(DB)
    const plays = await playCount(gameId)

    const paused = pauseAfterStateRead(DB)
    const pendingB = post(paused.DB, gameId, { type: 'bot_play' }, cookie)
    await paused.reached
    const a = await logChange(gameId, cookie)
    expect(a.status).toBe(200)
    paused.release()
    const b = await pendingB

    expect(b.status).toBe(200)
    expect(await playCount(gameId)).toBe(plays + 1)
    const saved = (await readState(DB, gameId)).state
    expect(saved.log.some(line => line.startsWith('Next Hand:'))).toBe(true)
  })

  test('stale pass after the hand ended', async () => {
    const { gameId } = await seedGame(DB)
    const playerIds = await seatedPlayerIds(gameId)

    // Put the game in a fresh picking phase of hand 1.
    const handOne = dealHand(playerIds, 0, 1, 1)
    await DB.prepare('UPDATE game_state SET state_json = ?, version = version + 1 WHERE game_id = ?')
      .bind(JSON.stringify(handOne), gameId).run()
    const picker = currentPicker(handOne)
    const pickerCookie = await cookieFor(DB, Number(picker))

    const paused = pauseAfterStateRead(DB)
    const pendingB = post(paused.DB, gameId, { type: 'pass' }, pickerCookie)
    await paused.reached

    // Meanwhile the hand ends and hand 2 is dealt.
    const handTwo = dealHand(playerIds, 1, 2, 1)
    await DB.batch([
      DB.prepare('UPDATE game_state SET state_json = ?, version = version + 1 WHERE game_id = ?')
        .bind(JSON.stringify(handTwo), gameId),
      DB.prepare('INSERT INTO hands (game_id, hand_number) VALUES (?, 2)').bind(gameId),
      DB.prepare(
        "INSERT INTO hand_actions (game_id, hand_number, seq, type, payload_json) VALUES (?, 2, 0, 'deal', ?)"
      ).bind(gameId, JSON.stringify(handTwo)),
    ])
    paused.release()
    const b = await pendingB

    expect(b.status).toBe(409)
    expect(await count(DB, 'SELECT COUNT(*) AS n FROM hand_actions WHERE game_id = ? AND hand_number = 2', gameId)).toBe(1)
  })

  test.each(['rewind_play', 'rewind_trick'])('%s that loses', async rewindType => {
    const { gameId, userId, cookie } = await seedGame(DB)
    await DB.prepare("UPDATE users SET is_admin = 1 WHERE id = ?").bind(userId).run()
    await DB.prepare("UPDATE games SET settings_json = json_set(settings_json, '$.is_test_mode', json('true')) WHERE id = ?")
      .bind(gameId).run()

    const paused = pauseAfterStateRead(DB)
    const pendingB = post(paused.DB, gameId, { type: rewindType }, cookie)
    await paused.reached
    const a = await post(DB, gameId, { type: 'bot_play' }, cookie)
    expect(a.status).toBe(200)
    const idsBefore = (await DB.prepare('SELECT id FROM hand_actions WHERE game_id = ? ORDER BY id').bind(gameId).all()).results
    const stateBefore = await readState(DB, gameId)
    paused.release()
    const b = await pendingB

    expect(b.status).toBe(409)
    expect(await readState(DB, gameId)).toEqual(stateBefore)
    const idsAfter = (await DB.prepare('SELECT id FROM hand_actions WHERE game_id = ? ORDER BY id').bind(gameId).all()).results
    expect(idsAfter).toEqual(idsBefore)
  })

  test('three conflicts in a row', async () => {
    const { gameId, cookie } = await seedGame(DB)
    const plays = await playCount(gameId)
    const total = await count(DB, 'SELECT COUNT(*) AS n FROM hand_actions WHERE game_id = ?', gameId)

    const res = await post(conflictOnEveryStateRead(DB), gameId, { type: 'bot_play' }, cookie)

    expect(res.status).toBe(409)
    expect((await res.json()).error).toBe('The game changed. Please try again.')
    expect(await playCount(gameId)).toBe(plays)
    expect(await count(DB, 'SELECT COUNT(*) AS n FROM hand_actions WHERE game_id = ?', gameId)).toBe(total)
  })
})

describe('commitGame', () => {
  test('a batch that fails without a conflict rethrows the original error', async () => {
    const { gameId } = await seedGame(DB)
    const before = await readState(DB, gameId)
    const bad = DB.prepare('INSERT INTO table_that_does_not_exist (x) VALUES (1)')

    let caught
    try {
      await commitGame(DB, gameId, before.version, before.state, [bad])
    } catch (e) {
      caught = e
    }

    expect(caught).toBeDefined()
    expect(caught).not.toBeInstanceOf(ConflictError)
    expect(String(caught.message)).toMatch(/table_that_does_not_exist/)
    const after = await readState(DB, gameId)
    expect(after.version).toBe(before.version)
    expect(after.state).toEqual(before.state)
  })

  test('a stale version rolls the whole batch back', async () => {
    const { gameId } = await seedGame(DB)
    const before = await readState(DB, gameId)
    const marker = DB.prepare(
      "INSERT INTO config (key, value) VALUES ('rollback-marker', 'x')"
    )

    await expect(
      commitGame(DB, gameId, before.version + 5, { ...before.state, log: ['changed'] }, [marker])
    ).rejects.toBeInstanceOf(ConflictError)

    const after = await readState(DB, gameId)
    expect(after.version).toBe(before.version)
    expect(after.state).toEqual(before.state)
    expect(await count(DB, "SELECT COUNT(*) AS n FROM config WHERE key = 'rollback-marker'")).toBe(0)
  })
})

describe('fill-with-bots', () => {
  test('bots fill a game with gap-free actions that replay to the saved state', async () => {
    const { gameId } = await seedGame(DB)
    const { state } = await readState(DB, gameId)

    const { results } = await DB.prepare(
      'SELECT seq, type, user_id, payload_json FROM hand_actions WHERE game_id = ? AND hand_number = ? ORDER BY seq'
    ).bind(gameId, state.handNumber).all()

    expect(results.map(r => r.seq)).toEqual(results.map((_, i) => i))
    const { rewindHistory: _dropped, ...replayed } = replayActions(results)
    const { firstLead: _times, ...moves } = state   // when things happened, not moves
    expect(moves).toEqual(replayed)
  })
})

describe('blitz type', () => {
  async function seedTwoTypeBlitz() {
    const { gameId, humans } = await seedHumanGame(DB)
    const playerIds = await seatedPlayerIds(gameId)
    const hand = dealHand(playerIds, 4, 1, 1)
    const human = humans[0]
    const userId = String(human.userId)
    hand.potentialBlitzes = [
      { userId, type: 'black' },
      { userId, type: 'johnny' },
    ]
    await DB.prepare('UPDATE game_state SET state_json = ?, version = version + 1 WHERE game_id = ?')
      .bind(JSON.stringify(hand), gameId).run()
    return { gameId, cookie: human.cookie }
  }

  const lastBlitzPayload = (gameId) => DB.prepare(
    "SELECT payload_json FROM hand_actions WHERE game_id = ? AND type = 'blitz' ORDER BY seq DESC LIMIT 1"
  ).bind(gameId).first()

  test('records the declared blitz type', async () => {
    const { gameId, cookie } = await seedTwoTypeBlitz()
    const res = await post(DB, gameId, { type: 'blitz', payload: { type: 'johnny' } }, cookie)
    expect(res.status).toBe(200)
    const row = await lastBlitzPayload(gameId)
    expect(JSON.parse(row.payload_json)).toEqual({ type: 'johnny' })
  })

  test('records the type when the client sends none', async () => {
    const { gameId, cookie } = await seedTwoTypeBlitz()
    const res = await post(DB, gameId, { type: 'blitz' }, cookie)
    expect(res.status).toBe(200)
    const row = await lastBlitzPayload(gameId)
    expect(JSON.parse(row.payload_json)).toEqual({ type: 'black' })
  })

  test('rejects a blitz type the player does not hold', async () => {
    const { gameId, cookie } = await seedTwoTypeBlitz()
    const actionsBefore = await count(DB, 'SELECT COUNT(*) AS n FROM hand_actions WHERE game_id = ?', gameId)
    const before = await readState(DB, gameId)
    const res = await post(DB, gameId, { type: 'blitz', payload: { type: 'red' } }, cookie)
    expect(res.status).toBe(400)
    expect(await count(DB, 'SELECT COUNT(*) AS n FROM hand_actions WHERE game_id = ?', gameId)).toBe(actionsBefore)
    expect((await readState(DB, gameId)).version).toBe(before.version)
  })

  test('a bot records the type it declares', () => {
    const botState = (entries) => {
      const state = dealHand(['p1', 'p2', 'p3', 'p4', 'p5'], 4, 1, 1)
      const bot = state.pickOrder[0]
      state.hands[bot] = [
        { id: 'QC', rank: 'Q', suit: 'C' }, { id: 'QS', rank: 'Q', suit: 'S' },
        { id: 'JC', rank: 'J', suit: 'C' }, { id: 'JS', rank: 'J', suit: 'S' },
        { id: 'JH', rank: 'J', suit: 'H' }, { id: '7H', rank: '7', suit: 'H' },
      ]
      state.potentialBlitzes = entries.map(type => ({ userId: bot, type }))
      return { state, bot }
    }

    const both = botState(['johnny', 'black'])
    const first = applyBotDecision(both.state, both.bot, getPlayerView(both.state, both.bot))
    expect(first.actionType).toBe('blitz')
    expect(first.payload).toEqual({ type: 'black' })

    const only = botState(['johnny'])
    const second = applyBotDecision(only.state, only.bot, getPlayerView(only.state, only.bot))
    expect(second.actionType).toBe('blitz')
    expect(second.payload).toEqual({ type: 'johnny' })
  })
})
