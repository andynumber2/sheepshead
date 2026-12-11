import { json, err, requireUser, AuthError } from '../../_helpers.js'
import {
  pick, blitz, pass, bury, callAce, callAceUnder, callTen, callKing, goAlone, playCard,
  crack, recrack,
  setupLeaster, awardLeasterBlind,
  resolveSchwanzer,
  dealHand, currentPlayer,
} from '../../../../shared/gameEngine.js'
import { replayActions } from '../../../../shared/actionReplay.js'
import { finishHand, processBotTurns } from '../../_botHelpers.js'
import { loadGameState, actionInsert, commitGame, ConflictError } from '../../_gameWrites.js'

const MAX_TRIES = 3
const CONFLICT_MESSAGE = 'The game changed. Please try again.'

// Requests that must never be replayed against newer state.
const NEVER_RETRY = new Set(['rewind_play', 'rewind_trick'])
// Requests that only advance a bot and are safe to drop if the turn moved on.
const TURN_BASED = new Set(['bot_play', 'next_hand'])

// Identifies "whose turn is it, in which hand". Two reads with the same key
// mean no move was made between them.
function turnKey(state) {
  return JSON.stringify([
    state.phase,
    state.handNumber,
    state.pickIndex,
    state.picker,
    currentPlayer(state),
    state.tricks?.length ?? 0,
    state.currentTrick?.length ?? 0,
  ])
}

export async function onRequestPost({ request, env, params }) {
  try {
    const user = await requireUser(request, env.DB)
    const gameId = params.id

    let body
    try { body = await request.json() } catch { return err('Invalid JSON.') }
    const { type, payload, act_as: actAsRaw } = body ?? {}

    // What the first attempt saw; retries are judged against it.
    const firstRead = { taken: false, turn: null, handNumber: null }

    for (let attemptNumber = 1; attemptNumber <= MAX_TRIES; attemptNumber++) {
      try {
        return await attemptAction({
          DB: env.DB, user, gameId, type, payload, actAsRaw, firstRead, isRetry: attemptNumber > 1,
        })
      } catch (e) {
        if (!(e instanceof ConflictError)) throw e
        if (NEVER_RETRY.has(type)) break
      }
    }
    return err(CONFLICT_MESSAGE, 409)
  } catch (e) {
    if (e instanceof AuthError) return err(e.message, 401)
    console.error(e)
    return err(e.message, 400)
  }
}

// One attempt: read everything fresh, apply the action, commit in one guarded
// batch. Throws ConflictError if another request saved state in the meantime.
async function attemptAction({ DB, user, gameId, type, payload, actAsRaw, firstRead, isRetry }) {
  // The state (with its version) must be read before anything else that feeds
  // the writes, so a change made in between makes the commit fail.
  const loaded = await loadGameState(DB, gameId)

  const game = await DB.prepare('SELECT * FROM games WHERE id = ?').bind(gameId).first()
  if (!game) return err('Game not found.', 404)
  if (game.status !== 'active') return err('Game is not active.')

  const settings = JSON.parse(game.settings_json)

  if (!loaded) return err('Game state not found.')

  let state = loaded.state
  const statements = []

  if (!firstRead.taken) {
    firstRead.taken = true
    firstRead.turn = turnKey(state)
    firstRead.handNumber = state.handNumber
  }

  if (isRetry && TURN_BASED.has(type) && turnKey(state) !== firstRead.turn) {
    // Someone else already moved the game on; nothing left for this request to do.
    return json({ ok: true })
  }
  if (isRetry && !TURN_BASED.has(type) && state.handNumber !== firstRead.handNumber) {
    return err(CONFLICT_MESSAGE, 409)
  }

  const playerRow = await DB.prepare(
    'SELECT seat FROM game_players WHERE game_id = ? AND user_id = ?'
  ).bind(gameId, user.user_id).first()
  if (!playerRow) return err('You are not in this game.', 403)

  let userId = String(user.user_id)
  if (actAsRaw) {
    if (!settings.is_test_mode) return err('act_as is only allowed in test mode games.', 403)
    if (!user.is_admin)         return err('Only admins can use act_as.', 403)
    const targetPlayer = await DB.prepare(
      `SELECT gp.user_id, u.is_bot FROM game_players gp JOIN users u ON u.id = gp.user_id
       WHERE gp.game_id = ? AND gp.user_id = ?`
    ).bind(gameId, Number(actAsRaw)).first()
    if (!targetPlayer) return err('act_as player is not in this game.', 400)
    userId = String(actAsRaw)
  }

  // Apply action
  switch (type) {
    case 'pick':
      state = pick(state, userId)
      statements.push(actionInsert(DB, gameId, state.handNumber, 'pick', userId, null))
      break

    case 'blitz':
      state = blitz(state, userId)
      statements.push(actionInsert(DB, gameId, state.handNumber, 'blitz', userId, null))
      break

    case 'pass': {
      const handNumberBeforePass = state.handNumber
      state = pass(state, userId)
      statements.push(actionInsert(DB, gameId, handNumberBeforePass, 'pass', userId, null))

      if (state.phase === 'no_pick') {
        if (settings.no_pick_variant === 'leasters') {
          state = setupLeaster(state)
          statements.push(actionInsert(DB, gameId, handNumberBeforePass, 'setup_leaster', null, null))
        } else if (settings.no_pick_variant === 'schwanzers') {
          const { scores } = resolveSchwanzer(state)
          state.scores = scores
          state.phase = 'scoring'
          statements.push(actionInsert(DB, gameId, handNumberBeforePass, 'schwanzer_score', null, JSON.stringify({ scores })))
          state = await finishHand(DB, gameId, state, statements)
        } else {
          // Doublers — deal a new hand with doubled multiplier
          const newMultiplier = state.doublerMultiplier * 2
          const { results: players } = await DB.prepare(
            'SELECT user_id FROM game_players WHERE game_id = ? ORDER BY seat'
          ).bind(gameId).all()
          const playerIds = players.map(p => String(p.user_id))
          const nextDealer = (state.dealerSeat + 1) % 5
          const nextHandNumber = state.handNumber + 1
          const newState = dealHand(playerIds, nextDealer, nextHandNumber, newMultiplier)
          newState.doublerMultiplier = newMultiplier
          newState.reveal_partner = settings.reveal_partner
          newState.double_on_bump = settings.double_on_bump
          newState.log = [...state.log, ...newState.log, `Doubler! Stakes are now ×${newMultiplier}.`]

          const { rewindHistory: _dNew, ...newStateToStore } = newState
          statements.push(
            DB.prepare("UPDATE hands SET variant = 'no_pick', completed_at = datetime('now') WHERE game_id = ? AND hand_number = ?").bind(gameId, handNumberBeforePass),
            DB.prepare("UPDATE games SET settings_json = json_set(settings_json, '$.doubler_multiplier', ?), updated_at = datetime('now') WHERE id = ?").bind(newMultiplier, gameId),
            DB.prepare('INSERT INTO hands (game_id, hand_number) VALUES (?, ?)').bind(gameId, nextHandNumber),
            DB.prepare('INSERT INTO hand_actions (game_id, hand_number, seq, type, user_id, payload_json) VALUES (?, ?, 0, ?, NULL, ?)').bind(gameId, nextHandNumber, 'deal', JSON.stringify(newStateToStore)),
            DB.prepare(
              `INSERT INTO hand_players (game_id, hand_number, seat, user_id)
               SELECT ?, ?, seat, user_id FROM game_players WHERE game_id = ?`
            ).bind(gameId, nextHandNumber, gameId),
          )
          state = newState
        }
      }
      break
    }

    case 'bury':
      state = bury(state, userId, payload?.cardIds)
      statements.push(actionInsert(DB, gameId, state.handNumber, 'bury', userId, { cardIds: payload?.cardIds }))
      break

    case 'call_ace':
      state = callAce(state, userId, payload?.suit)
      statements.push(actionInsert(DB, gameId, state.handNumber, 'call_ace', userId, { suit: payload?.suit }))
      break

    case 'call_ace_under':
      state = callAceUnder(state, userId, payload?.suit, payload?.underCardId)
      statements.push(actionInsert(DB, gameId, state.handNumber, 'call_ace_under', userId, { suit: payload?.suit, underCardId: payload?.underCardId }))
      break

    case 'call_ten':
      state = callTen(state, userId, payload?.suit)
      statements.push(actionInsert(DB, gameId, state.handNumber, 'call_ten', userId, { suit: payload?.suit }))
      break

    case 'call_king':
      state = callKing(state, userId, payload?.suit)
      statements.push(actionInsert(DB, gameId, state.handNumber, 'call_king', userId, { suit: payload?.suit }))
      break

    case 'go_alone':
      state = goAlone(state, userId)
      statements.push(actionInsert(DB, gameId, state.handNumber, 'go_alone', userId, null))
      break

    case 'crack':
      state = crack(state, userId)
      statements.push(actionInsert(DB, gameId, state.handNumber, 'crack', userId, null))
      break

    case 'recrack':
      state = recrack(state, userId)
      statements.push(actionInsert(DB, gameId, state.handNumber, 'recrack', userId, null))
      break

    case 'play_card': {
      const handNumberBeforePlay = state.handNumber
      state = playCard(state, userId, payload?.cardId)
      statements.push(actionInsert(DB, gameId, handNumberBeforePlay, 'play_card', userId, { cardId: payload?.cardId }))

      if (state.isLeaster && state.leasterBlind?.length > 0 && state.tricks.length === 1) {
        state = awardLeasterBlind(state)
      }

      if (state.phase === 'scoring') {
        state = await finishHand(DB, gameId, state, statements)
      }
      break
    }

    case 'bot_play': {
      if (state.phase !== 'playing') return err('Game is not in playing phase.')
      const botId = currentPlayer(state)
      if (!botId) return err('No current player.')
      const botRow = await DB.prepare(
        `SELECT u.bot_type FROM game_players gp
         JOIN users u ON u.id = gp.user_id
         WHERE gp.game_id = ? AND gp.user_id = ?`
      ).bind(gameId, Number(botId)).first()
      if (!botRow || botRow.bot_type !== 'play') return err('Current player is not a play bot.', 400)
      break
    }

    case 'next_hand':
      // No-op — kept for backward compatibility
      break

    case 'rewind_play': {
      if (!settings.is_test_mode) return err('rewind_play is only allowed in test mode games.', 403)
      if (!user.is_admin)         return err('Only admins can use rewind_play.', 403)

      const { results: rows } = await DB.prepare(
        'SELECT id, type, user_id, payload_json FROM hand_actions WHERE game_id = ? AND hand_number = ? ORDER BY seq ASC'
      ).bind(gameId, state.handNumber).all()

      const removed = rows.slice(-1)
      const removedIds = new Set(removed.map(r => r.id))
      for (const row of removed) {
        statements.push(DB.prepare('DELETE FROM hand_actions WHERE id = ?').bind(row.id))
      }
      state = replayActions(rows.filter(r => !removedIds.has(r.id)))
      break
    }

    case 'rewind_trick': {
      if (!settings.is_test_mode) return err('rewind_trick is only allowed in test mode games.', 403)
      if (!user.is_admin)         return err('Only admins can use rewind_trick.', 403)

      const { results: rows } = await DB.prepare(
        'SELECT id, type, user_id, payload_json FROM hand_actions WHERE game_id = ? AND hand_number = ? ORDER BY seq ASC'
      ).bind(gameId, state.handNumber).all()

      const playsToRemove = state.currentTrick.length > 0 ? state.currentTrick.length : 5
      const removedIds = new Set()
      for (const row of [...rows].reverse()) {
        if (row.type !== 'play_card') continue
        removedIds.add(row.id)
        if (removedIds.size === playsToRemove) break
      }

      for (const id of removedIds) {
        statements.push(DB.prepare('DELETE FROM hand_actions WHERE id = ?').bind(id))
      }
      state = replayActions(rows.filter(r => !removedIds.has(r.id)))
      break
    }

    default:
      return err(`Unknown action type: ${type}`)
  }

  if ((type !== 'play_card' && type !== 'rewind_play' && type !== 'rewind_trick') || state.phase !== 'playing') {
    state = await processBotTurns(state, gameId, DB, game, statements, { allowTrick1Lead: type === 'bot_play' })
  }

  await commitGame(DB, gameId, loaded.version, state, statements)

  return json({ ok: true })
}
