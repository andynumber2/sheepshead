import { dealForGame } from './_deal.js'
import { processBotTurns } from './_botHelpers.js'
import { loadGameState, commitGame, ConflictError } from './_gameWrites.js'
import { seatsChanged, isWaiting } from './_seats.js'

// Starts a game whose five seats are all filled, or resumes one that paused
// after a hand because a human left. A game with no game_state row gets hand 1
// at dealer seat 0. A game whose state has phase 'paused' gets the next hand,
// the dealer it paused with (the next seat, or the same one after a misdeal),
// and the doubled multiplier it paused with.
// newSeats ([{ userId, seat, isBot, botType }]) are the seats that complete the
// game. isBot and botType must match the user's users.is_bot and users.bot_type:
// the bots that run during the start read them from here, not from the database.
// They are inserted in the start batch, so the game is either full and
// started or unchanged. Throws ConflictError if the seats or the game changed
// under the request.
// Returns the state that was stored (bots have already played their turns).
export async function startGame(DB, gameId, game, newSeats = []) {
  const { results: storedSeats } = await DB.prepare(
    'SELECT seat, user_id FROM game_players WHERE game_id = ? ORDER BY seat'
  ).bind(gameId).all()
  const allSeats = [
    ...storedSeats.map(row => ({ seat: row.seat, userId: String(row.user_id) })),
    ...newSeats.map(seat => ({ seat: seat.seat, userId: String(seat.userId) })),
  ].sort((a, b) => a.seat - b.seat)
  if (!isFullTable(allSeats)) throw new ConflictError()
  const playerIds = allSeats.map(seat => seat.userId)
  const settings = JSON.parse(game.settings_json)

  const loaded = await loadGameState(DB, gameId)
  const paused = loaded && loaded.state.phase === 'paused' ? loaded.state : null

  let handNumber = 1
  let dealerSeat = 0
  let multiplier = 1
  if (paused) {
    handNumber = paused.handNumber + 1
    // Games paused before nextDealerSeat existed move the deal to the next seat.
    dealerSeat = paused.nextDealerSeat ?? (paused.dealerSeat + 1) % 5
    multiplier = settings.doubler_multiplier ?? 1
  }

  let carried = {}
  if (paused) carried = { log: paused.log, lastTrick: paused.lastTrick }
  const dealt = dealForGame(playerIds, dealerSeat, handNumber, multiplier, settings, carried)
  const { rewindHistory: _dropped, ...dealtToStore } = dealt

  // The new seats go in first. The games update after them is also the seat
  // guard: unless the game is still waiting and game_players holds exactly the
  // dealt seats, it sets the NOT NULL status to NULL and the batch rolls back.
  const statements = [
    ...newSeats.map(seat => seatInsert(DB, gameId, seat)),
    startGuard(DB, gameId, handNumber, playerIds),
    DB.prepare('INSERT INTO hands (game_id, hand_number) VALUES (?, ?)')
      .bind(gameId, handNumber),
    DB.prepare(
      'INSERT INTO hand_actions (game_id, hand_number, seq, type, user_id, payload_json) VALUES (?, ?, 0, ?, NULL, ?)'
    ).bind(gameId, handNumber, 'deal', JSON.stringify(dealtToStore)),
    DB.prepare(
      `INSERT INTO hand_players (game_id, hand_number, seat, user_id)
       SELECT ?, ?, seat, user_id FROM game_players WHERE game_id = ?`
    ).bind(gameId, handNumber, gameId),
  ]

  // Bots run on top of the dealt state; their writes join the start batch so
  // the game starts with its final state and nothing can interleave. The new
  // seats have no rows until the batch runs, so they reach every seat read
  // through seatOverrides.
  const seatOverrides = new Map(newSeats.map(seat => [
    String(seat.userId),
    { added: { seat: seat.seat, is_bot: seat.isBot, bot_type: seat.botType } },
  ]))
  const state = await processBotTurns(dealtToStore, gameId, DB, game, statements, { seatOverrides })
  const { rewindHistory: _final, ...stateToStore } = state

  try {
    if (paused) {
      await commitGame(DB, gameId, loaded.version, stateToStore, statements)
    } else {
      await DB.batch([
        DB.prepare("INSERT INTO game_state (game_id, state_json, updated_at) VALUES (?, ?, datetime('now'))")
          .bind(gameId, JSON.stringify(stateToStore)),
        ...statements,
        DB.prepare("UPDATE games SET updated_at = datetime('now') WHERE id = ?").bind(gameId),
      ])
    }
  } catch (e) {
    if (e instanceof ConflictError) throw e
    if (!(await isWaiting(DB, gameId))) throw new ConflictError()
    if (await seatsChanged(DB, gameId, storedSeats)) throw new ConflictError()
    throw e
  }
  return stateToStore
}

// Exactly five different users in seats 0 to 4. `seats` is sorted by seat.
function isFullTable(seats) {
  if (seats.length !== 5) return false
  if (new Set(seats.map(seat => seat.userId)).size !== 5) return false
  return seats.every((seat, index) => seat.seat === index)
}

function seatInsert(DB, gameId, { userId, seat, isBot }) {
  if (isBot) {
    return DB.prepare('INSERT INTO game_players (game_id, user_id, seat) VALUES (?, ?, ?)')
      .bind(gameId, userId, seat)
  }
  return DB.prepare(
    "INSERT INTO game_players (game_id, user_id, seat, last_seen_at) VALUES (?, ?, ?, datetime('now'))"
  ).bind(gameId, userId, seat)
}

// Sets status 'active' only if the game is waiting and game_players holds the
// five dealt (seat, user_id) pairs and nothing else; otherwise NULL. playerIds
// is in seat order.
function startGuard(DB, gameId, handNumber, playerIds) {
  return DB.prepare(
    `UPDATE games SET current_hand = ?2, status = CASE
       WHEN status = 'waiting'
        AND (SELECT COUNT(*) FROM game_players WHERE game_id = ?1) = 5
        AND (SELECT COUNT(*) FROM game_players WHERE game_id = ?1 AND (
              (seat = 0 AND user_id = ?3) OR (seat = 1 AND user_id = ?4) OR
              (seat = 2 AND user_id = ?5) OR (seat = 3 AND user_id = ?6) OR
              (seat = 4 AND user_id = ?7))) = 5
       THEN 'active' ELSE NULL END
     WHERE id = ?1`
  ).bind(gameId, handNumber, ...playerIds.map(Number))
}
