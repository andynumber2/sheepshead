import { json, err, requireUser, AuthError } from '../../_helpers.js'
import {
  pick, blitz, pass, bury, callAce, callAceUnder, callTen, callKing, goAlone, playCard,
  crack, recrack,
  setupLeaster, resolveSchwanzer,
  currentPlayer, playerMarker,
} from '../../../../shared/gameEngine.js'
import { replayActions } from '../../../../shared/actionReplay.js'
import { finishHand, dealNextHand, processBotTurns } from '../../_botHelpers.js'
import { loadSeats, isPlayingHuman, isBotDriven, reassignAdminStatement, endGameStatement, replaceableUserIds } from '../../_seats.js'
import { loadGameState, actionInsert, commitGame, ConflictError } from '../../_gameWrites.js'
import { firstLeadWait, noteAtTable, noteCrack } from '../../_firstLead.js'

const MAX_TRIES = 3
const CONFLICT_MESSAGE = 'The game changed. Please try again.'
const NOTHING_TO_REWIND = 'There is nothing to rewind during a misdeal.'

// Requests that must never be replayed against newer state.
const NEVER_RETRY = new Set(['rewind_play', 'rewind_trick'])
// Requests that are safe to drop if the turn moved on: they only advance a bot,
// or report something about a moment that has passed.
const TURN_BASED = new Set(['bot_play', 'next_hand', 'at_table'])
// Seat changes do not depend on which hand is in progress, so a retry re-applies
// them to the fresh state instead of failing when the hand number moved on.
const SEAT_ACTIONS = new Set(['leave_after_hand', 'leave_now', 'replace_with_bot', 'take_seat_back'])

// Identifies "whose turn is it, in which hand". Two reads with the same key
// mean no move was made between them.
// Hands a seat to a stand-in bot: seat write, log line, admin handoff, and ending the game
// when no playing human remains. Pushes onto statements; returns the new state, whether the
// game ended, and the seat overrides the bot run must see. logLine takes whether the game
// ended, since a bot only finishes the hand when the game goes on.
async function standInSeat(DB, gameId, state, statements, userId, kind, logLine) {
  const overrides = new Map([[userId, { stand_in: kind, leave_after_hand: false }]])
  statements.push(
    DB.prepare('UPDATE game_players SET stand_in = ?, leave_after_hand = 0 WHERE game_id = ? AND user_id = ?')
      .bind(kind, gameId, Number(userId))
  )
  statements.push(reassignAdminStatement(DB, gameId))
  const remaining = (await loadSeats(DB, gameId, overrides)).filter(isPlayingHuman)
  let gameEnded = false
  if (remaining.length === 0) {
    statements.push(endGameStatement(DB, gameId))
    gameEnded = true
  }
  return { state: { ...state, log: [...state.log, logLine(gameEnded)] }, gameEnded, overrides }
}

// True while `handNumber` is the active game's hand and it is stopped on a misdeal.
function isRedealPending(game, loaded, handNumber) {
  if (game.status !== 'active' || !loaded) return false
  return loaded.state.phase === 'misdeal' && loaded.state.handNumber === handNumber
}

// Several screens can send the same card: each asks for a bot's card, and a
// player can have the game open twice, where each screen plays the last card by
// itself. A request says which card it means, so only the first one plays it. A
// request that does not say (an older page) is never late.
function isLateCard(type, state, at) {
  if (type !== 'bot_play' && type !== 'play_card') return false
  if (!Number.isInteger(at?.hand_number)) return false
  return at.hand_number !== state.handNumber || at.tricks !== (state.tricks?.length ?? 0) || at.cards !== (state.currentTrick?.length ?? 0)
}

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
    if (type === 'redeal' && !Number.isInteger(payload?.hand_number)) {
      return err('hand_number must be an integer.')
    }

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
  if (type === 'redeal' && !isRedealPending(game, loaded, payload.hand_number)) {
    // Someone already dealt again, or the game ended or paused: every press
    // after the first lands here, including one from a player the first removed.
    return json({ ok: true })
  }
  // Before the checks below: the card that made this one late may have paused or
  // ended the game, or taken the player's seat away.
  if (loaded && isLateCard(type, loaded.state, payload)) return json({ ok: true })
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
  if (isRetry && !TURN_BASED.has(type) && !SEAT_ACTIONS.has(type) && state.handNumber !== firstRead.handNumber) {
    return err(CONFLICT_MESSAGE, 409)
  }

  const playerRow = await DB.prepare(
    'SELECT seat, stand_in FROM game_players WHERE game_id = ? AND user_id = ?'
  ).bind(gameId, user.user_id).first()
  if (!playerRow) return err('You are not in this game.', 403)
  if (playerRow.stand_in && type !== 'take_seat_back' && type !== 'bot_play') {
    return err('A bot is playing your seat.', 403)
  }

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

  let seatOverridesForBots = new Map()
  let gameEnded = false

  // Apply action
  switch (type) {
    case 'pick':
      state = pick(state, userId)
      statements.push(actionInsert(DB, gameId, state.handNumber, 'pick', userId, null))
      break

    case 'blitz':
      state = blitz(state, userId, payload?.type)
      statements.push(actionInsert(
        DB, gameId, state.handNumber, 'blitz', userId,
        { type: state.blitzes[state.blitzes.length - 1].type }
      ))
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
          // Doublers: redeal with a doubled multiplier (or pause if seats are leaving)
          const newMultiplier = state.doublerMultiplier * 2
          statements.push(
            DB.prepare("UPDATE hands SET variant = 'no_pick', completed_at = datetime('now') WHERE game_id = ? AND hand_number = ?").bind(gameId, handNumberBeforePass),
          )
          state = await dealNextHand(
            DB, gameId, state,
            { multiplier: newMultiplier, extraLog: [`Doubler! Stakes are now ×${newMultiplier}.`] },
            statements
          )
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
      state = noteCrack(crack(state, userId), Date.now())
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

      if (state.phase === 'scoring') {
        state = await finishHand(DB, gameId, state, statements)
      }
      break
    }

    case 'bot_play': {
      if (state.phase !== 'playing') return err('Game is not in playing phase.')
      const botId = currentPlayer(state)
      if (!botId) return err('No current player.')
      const seats = await loadSeats(DB, gameId)
      const botSeat = seats.find(seat => seat.user_id === String(botId))
      if (!botSeat || !isBotDriven(botSeat)) return err('Current player is not a play bot.', 400)
      // An error, not ok: a page that is told ok does not ask for this card again.
      const wait = firstLeadWait(state, seats, Date.now(), settings.is_test_mode)
      if (wait?.msLeft > 0) return err('It is too early for the first card.')
      break
    }

    // This player's screen shows the table. Not a move, so it is not in hand_actions.
    case 'at_table': {
      if (payload?.hand_number !== state.handNumber) return json({ ok: true })
      const callerId = String(user.user_id)
      const now = Date.now()
      const wait = firstLeadWait(state, await loadSeats(DB, gameId), now, settings.is_test_mode)
      if (!wait?.unseen.includes(callerId)) return json({ ok: true })
      state = noteAtTable(state, callerId, now)
      break
    }

    case 'next_hand':
      // No-op — kept for backward compatibility
      break

    case 'redeal': {
      const seats = await loadSeats(DB, gameId)
      const caller = seats.find(seat => seat.user_id === String(user.user_id))
      if (!caller || !isPlayingHuman(caller)) return err('Only a seated player can do this.', 403)
      const msLeft = state.misdeal.redealAt - Date.now()
      if (msLeft > 0) {
        const seconds = Math.ceil(msLeft / 1000)
        if (seconds === 1) return err('You can deal again in 1 second.')
        return err(`You can deal again in ${seconds} seconds.`)
      }

      // The same dealer deals again at the same stakes. No hand_actions row:
      // replay does not know a redeal type, and the hand has nothing to replay.
      statements.push(
        DB.prepare("UPDATE hands SET variant = 'misdeal', completed_at = datetime('now') WHERE game_id = ? AND hand_number = ?")
          .bind(gameId, state.handNumber),
      )
      const closed = { ...state, log: [...state.log, `--- Hand ${state.handNumber} complete ---`] }
      state = await dealNextHand(
        DB, gameId, closed,
        { multiplier: state.doublerMultiplier, dealerSeat: state.dealerSeat },
        statements
      )
      break
    }

    case 'rewind_play': {
      if (!settings.is_test_mode) return err('rewind_play is only allowed in test mode games.', 403)
      if (!user.is_admin)         return err('Only admins can use rewind_play.', 403)
      if (state.phase === 'misdeal') return err(NOTHING_TO_REWIND)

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
      if (state.phase === 'misdeal') return err(NOTHING_TO_REWIND)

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

    case 'leave_after_hand': {
      const on = !!payload?.on
      const targetId = payload?.user_id === undefined || payload?.user_id === null
        ? String(user.user_id)
        : String(payload.user_id)
      const seats = await loadSeats(DB, gameId)
      const caller = seats.find(seat => seat.user_id === String(user.user_id))
      if (!caller || !isPlayingHuman(caller)) return err('Only a seated player can do this.', 403)
      const target = seats.find(seat => seat.user_id === targetId)
      if (!target) return err('That player is not in this game.', 400)
      if (targetId !== String(user.user_id)) {
        if (String(game.admin_user_id) !== String(user.user_id)) return err('Only the game admin can do this.', 403)
        if (!target.is_bot) return err('Only a bot can be set to leave by someone else.', 403)
      }
      if (target.leave_after_hand === on) break
      statements.push(
        DB.prepare('UPDATE game_players SET leave_after_hand = ? WHERE game_id = ? AND user_id = ?')
          .bind(on ? 1 : 0, gameId, Number(targetId))
      )
      const line = on
        ? `${playerMarker(targetId)} will leave the game after this hand.`
        : `${playerMarker(targetId)} will stay in the game.`
      state = { ...state, log: [...state.log, line] }
      break
    }

    case 'leave_now': {
      const callerId = String(user.user_id)
      const seats = await loadSeats(DB, gameId)
      const caller = seats.find(seat => seat.user_id === callerId)
      if (!caller || !isPlayingHuman(caller)) return err('Only a seated player can do this.', 403)
      ;({ state, gameEnded, overrides: seatOverridesForBots } = await standInSeat(DB, gameId, state, statements, callerId, 'left', ended => {
        if (ended) return `${playerMarker(callerId)} left. No players remain, so the game is over and this hand doesn't count.`
        return `${playerMarker(callerId)} left. A bot will finish the hand.`
      }))
      break
    }

    case 'replace_with_bot': {
      const callerId = String(user.user_id)
      const targetId = String(payload?.user_id)
      const seats = await loadSeats(DB, gameId)
      const caller = seats.find(seat => seat.user_id === callerId)
      if (!caller || !isPlayingHuman(caller)) return err('Only a seated player can do this.', 403)
      if (targetId === callerId) return err('You cannot replace yourself.', 400)
      const replaceable = await replaceableUserIds(DB, gameId, state)
      if (!replaceable.has(targetId)) return err('That player cannot be replaced right now.', 400)
      ;({ state, gameEnded, overrides: seatOverridesForBots } = await standInSeat(DB, gameId, state, statements, targetId, 'replaced', () => `${playerMarker(targetId)} was replaced by a bot.`))
      break
    }

    case 'take_seat_back': {
      const callerId = String(user.user_id)
      if (playerRow.stand_in !== 'replaced') return err('You have no replaced seat to take back.', 400)
      const other = await DB.prepare(
        `SELECT 1 AS found FROM game_players gp
         JOIN games g ON g.id = gp.game_id
         WHERE gp.user_id = ? AND gp.game_id != ? AND g.status IN ('waiting', 'active') AND gp.stand_in IS NULL`
      ).bind(user.user_id, gameId).first()
      if (other) return err('You are already in another game.', 409)
      statements.push(
        DB.prepare("UPDATE game_players SET stand_in = NULL, last_seen_at = datetime('now'), turn_reset_at = datetime('now') WHERE game_id = ? AND user_id = ?")
          .bind(gameId, user.user_id)
      )
      state = { ...state, log: [...state.log, `${playerMarker(callerId)} is back.`] }
      seatOverridesForBots = new Map([[callerId, { stand_in: null }]])
      break
    }

    default:
      return err(`Unknown action type: ${type}`)
  }

  const skipsBots = type === 'at_table' || type === 'play_card' || type === 'rewind_play' || type === 'rewind_trick'
  // Seat changes never advance a bot, except those that hand a seat to a bot or take it back.
  const seatAdvancesBots = type === 'leave_now' || type === 'replace_with_bot' || type === 'take_seat_back'
  const advancesBots = !SEAT_ACTIONS.has(type) || (seatAdvancesBots && !gameEnded)
  if (advancesBots && (!skipsBots || state.phase !== 'playing')) {
    state = await processBotTurns(state, gameId, DB, game, statements, {
      allowTrick1Lead: type === 'bot_play',
      seatOverrides: seatOverridesForBots,
    })
  }

  await commitGame(DB, gameId, loaded.version, state, statements)

  return json({ ok: true })
}
