// Seat helpers shared by the join, fill, leave, presence, and action handlers
// and by startGame.
import { getNextActor } from './_botHelpers.js'

// Reads the seats of a game. seatOverrides is a Map<string userId, { stand_in?, leave_after_hand? }>
// applied over the stored rows, so a request can see changes it has queued but not committed.
// An entry { added: { seat, is_bot, bot_type } } is a seat the request will insert: it is
// returned as a normal seat even though no row exists yet.
export async function loadSeats(DB, gameId, seatOverrides = new Map()) {
  const stored = await loadStoredSeats(DB, gameId, seatOverrides)
  const storedIds = new Set(stored.map(seat => seat.user_id))
  const added = []
  for (const [user_id, override] of seatOverrides) {
    if (!override.added || storedIds.has(user_id)) continue
    added.push({
      user_id,
      seat: override.added.seat,
      is_bot: !!override.added.is_bot,
      bot_type: override.added.bot_type,
      stand_in: null,
      leave_after_hand: false,
      joined_at: null,
    })
  }
  if (added.length === 0) return stored
  return [...stored, ...added].sort((a, b) => a.seat - b.seat)
}

// True when the stored (user_id, seat) pairs of a game differ from seatsBefore,
// a list of { user_id, seat } read earlier.
export async function seatsChanged(DB, gameId, seatsBefore) {
  const { results } = await DB.prepare(
    'SELECT user_id, seat FROM game_players WHERE game_id = ? ORDER BY seat'
  ).bind(gameId).all()
  const pairs = rows => rows.map(row => `${row.seat}:${row.user_id}`).sort().join(',')
  return pairs(results) !== pairs(seatsBefore)
}

async function loadStoredSeats(DB, gameId, seatOverrides) {
  const { results } = await DB.prepare(
    `SELECT gp.user_id, gp.seat, gp.stand_in, gp.leave_after_hand, gp.joined_at, u.is_bot, u.bot_type
     FROM game_players gp
     JOIN users u ON u.id = gp.user_id
     WHERE gp.game_id = ?
     ORDER BY gp.seat`
  ).bind(gameId).all()
  return results.map(row => {
    const user_id = String(row.user_id)
    const override = seatOverrides.get(user_id) || {}
    const stand_in = override.stand_in !== undefined ? override.stand_in : row.stand_in
    const leave_after_hand = override.leave_after_hand !== undefined
      ? override.leave_after_hand
      : !!row.leave_after_hand
    return {
      user_id,
      seat: row.seat,
      is_bot: !!row.is_bot,
      bot_type: row.bot_type,
      stand_in: stand_in === undefined ? null : stand_in,
      leave_after_hand,
      joined_at: row.joined_at,
    }
  })
}

export function isPlayingHuman(seat) {
  return !seat.is_bot && seat.stand_in === null
}

export function isBotDriven(seat) {
  return seat.bot_type === 'play' || seat.stand_in !== null
}

// One UPDATE: if the current admin is not a seated playing human, hand the role to the
// seated playing human who joined earliest (tie: lowest game_players.id), or NULL.
// Push it after the seat writes in the batch so it sees them.
export function reassignAdminStatement(DB, gameId) {
  return DB.prepare(
    `UPDATE games SET admin_user_id = (
       SELECT gp.user_id FROM game_players gp
       JOIN users u ON u.id = gp.user_id
       WHERE gp.game_id = ?1 AND u.is_bot = 0 AND gp.stand_in IS NULL
       ORDER BY gp.joined_at ASC, gp.id ASC LIMIT 1)
     WHERE id = ?1 AND (admin_user_id IS NULL OR admin_user_id NOT IN (
       SELECT gp.user_id FROM game_players gp
       JOIN users u ON u.id = gp.user_id
       WHERE gp.game_id = ?1 AND u.is_bot = 0 AND gp.stand_in IS NULL))`
  ).bind(gameId)
}

// Put first in a batch that changes the seats of a waiting game. Unless the game
// is still waiting, it sets the NOT NULL status to NULL, so the batch fails and
// D1 rolls it back. Check isWaiting after such a failure to tell a conflict apart.
export function stillWaitingGuard(DB, gameId) {
  return DB.prepare(
    "UPDATE games SET status = CASE WHEN status = 'waiting' THEN status ELSE NULL END WHERE id = ?"
  ).bind(gameId)
}

export async function isWaiting(DB, gameId) {
  const row = await DB.prepare('SELECT status FROM games WHERE id = ?').bind(gameId).first()
  return !!row && row.status === 'waiting'
}

// Ends the game if no seated playing human remains. Push it after the seat
// writes in the batch: it decides from the rows as they are then, so two
// humans leaving at once cannot both miss that the game is empty.
export function endIfNoPlayingHumanStatement(DB, gameId) {
  return DB.prepare(
    `UPDATE games SET status = 'complete', updated_at = datetime('now')
     WHERE id = ?1 AND NOT EXISTS (
       SELECT 1 FROM game_players gp
       JOIN users u ON u.id = gp.user_id
       WHERE gp.game_id = ?1 AND u.is_bot = 0 AND gp.stand_in IS NULL)`
  ).bind(gameId)
}

export function endGameStatement(DB, gameId) {
  return DB.prepare(
    "UPDATE games SET status = 'complete', updated_at = datetime('now') WHERE id = ?"
  ).bind(gameId)
}

// Records that a seated human is polling. Writes at most every 30 seconds per seat.
export function touchPresenceStatement(DB, gameId, userId) {
  return DB.prepare(
    `UPDATE game_players SET last_seen_at = datetime('now')
     WHERE game_id = ? AND user_id = ?
       AND (last_seen_at IS NULL OR last_seen_at < datetime('now', '-30 seconds'))`
  ).bind(gameId, userId)
}

// Seated playing humans another player may replace with a bot: absent for 2 minutes,
// or on turn with no hand action for 60 seconds. Time is compared in SQL.
export async function replaceableUserIds(DB, gameId, state) {
  const { results: absent } = await DB.prepare(
    `SELECT gp.user_id FROM game_players gp
     JOIN users u ON u.id = gp.user_id
     WHERE gp.game_id = ? AND u.is_bot = 0 AND gp.stand_in IS NULL
       AND gp.last_seen_at IS NOT NULL AND gp.last_seen_at < datetime('now', '-2 minutes')`
  ).bind(gameId).all()
  const ids = new Set(absent.map(row => String(row.user_id)))

  const actor = state ? getNextActor(state) : null
  if (actor) {
    const idle = await DB.prepare(
      `SELECT 1 AS idle FROM game_players gp
       JOIN users u ON u.id = gp.user_id
       WHERE gp.game_id = ?1 AND gp.user_id = ?2 AND u.is_bot = 0 AND gp.stand_in IS NULL
         AND (SELECT MAX(created_at) FROM hand_actions WHERE game_id = ?1 AND hand_number = ?3)
             < datetime('now', '-60 seconds')
         AND (gp.turn_reset_at IS NULL OR gp.turn_reset_at < datetime('now', '-60 seconds'))`
    ).bind(gameId, Number(actor), state.handNumber).first()
    if (idle) ids.add(String(actor))
  }
  return ids
}

// Same rule as replaceableUserIds, computed from rows the game GET already loaded.
// players: rows with user_id, is_bot, stand_in, is_absent (last seen over 2 minutes ago)
// and turn_reset_stale (turn_reset_at empty or over 60 seconds ago). actionsIdle: the
// newest action of the current hand is over 60 seconds old. Time is compared in SQL.
export function replaceableFromRows(players, state, actionsIdle) {
  const playing = players.filter(p => p.seat !== null && p.seat !== undefined && !p.is_bot && p.stand_in === null)
  const ids = new Set(playing.filter(p => p.is_absent).map(p => String(p.user_id)))
  const actor = state ? getNextActor(state) : null
  if (actor && actionsIdle) {
    const actorRow = playing.find(p => String(p.user_id) === String(actor))
    if (actorRow && actorRow.turn_reset_stale) ids.add(String(actor))
  }
  return ids
}

// Completes games with no committed action for 2 hours. Presence writes touch only
// game_players, so polling never keeps a game alive. gameId limits it to one game.
export async function sweepStaleGames(DB, gameId = null) {
  if (gameId === null) {
    await DB.prepare(
      `UPDATE games SET status = 'complete'
       WHERE status IN ('waiting', 'active') AND updated_at < datetime('now', '-2 hours')`
    ).run()
    return
  }
  await DB.prepare(
    `UPDATE games SET status = 'complete'
     WHERE id = ? AND status IN ('waiting', 'active') AND updated_at < datetime('now', '-2 hours')`
  ).bind(gameId).run()
}
