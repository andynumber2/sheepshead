// How long a bot waits before it leads the first card of a hand (docs/TABLE.md).
//
// Bots can pick and call while a person still reads the last result. Once a card
// is led nobody can crack, so a bot waits for the people who have not had a turn
// in this hand. A person never waits: leading fast to stop a crack is part of the
// game.
//
// The wait must not depend on who the partner is, because acting on it would
// point to them. So the partner is waited for like anyone else, and the time to
// recrack is given whoever is playing.
import { currentPlayer } from '../../shared/gameEngine.js'
import { isPlayingHuman, isBotDriven } from './_seats.js'

export const TABLE_WAIT_MS = 10000     // from the moment a player can see the table
export const SUMMARY_WAIT_MS = 30000   // for a player who has not reached it yet

// What the game state keeps, all in server time:
//   firstLead: { since, seen: { userId: time }, crackedAt }
const withFirstLead = (state, patch) => ({ ...state, firstLead: { ...state.firstLead, ...patch } })

export function noteWaitStart(state, now) {
  if (state.firstLead?.since) return state
  return withFirstLead(state, { since: now })
}

// Only the first report counts, so nobody can stretch the wait by repeating it.
export function noteAtTable(state, userId, now) {
  const seen = state.firstLead?.seen ?? {}
  if (seen[userId]) return state
  return withFirstLead(state, { seen: { ...seen, [userId]: now } })
}

export function noteCrack(state, now) {
  return withFirstLead(state, { crackedAt: now })
}

// Returns null when there is nothing to wait for. Otherwise msLeft, which is 0
// once the time is up, and the ids of those who have not reached the table.
// seats: rows with user_id, is_bot, bot_type, and stand_in, read at this moment.
export function firstLeadWait(state, seats, now, isTestMode) {
  const { firstLead, crackState } = state
  if (isTestMode || !firstLead?.since || state.phase !== 'playing') return null
  if (state.isLeaster || crackState === 'recracked') return null
  if (state.tricks.length > 0 || state.currentTrick.length > 0) return null

  const idOf = seat => String(seat.user_id)
  const leader = seats.find(seat => idOf(seat) === currentPlayer(state))
  if (!leader || !isBotDriven(leader)) return null

  const isCracked = crackState === 'cracked'
  const others = seats.filter(isPlayingHuman).map(idOf).filter(id => !isCracked || id !== state.crackerId)
  if (isCracked && others.length === 0) return null   // bots never recrack

  const hadTurn = new Set([...state.pickOrder.slice(0, state.pickIndex), state.picker])
  const seen = firstLead.seen ?? {}
  const waitedFor = others.filter(id => !hadTurn.has(id))
  const unseen = waitedFor.filter(id => !seen[id])

  const ends = waitedFor.filter(id => seen[id]).map(id => seen[id] + TABLE_WAIT_MS)
  if (unseen.length > 0) ends.push(firstLead.since + SUMMARY_WAIT_MS)
  if (isCracked && firstLead.crackedAt) ends.push(firstLead.crackedAt + TABLE_WAIT_MS)
  if (ends.length === 0) return null
  return { msLeft: Math.max(0, Math.max(...ends) - now), unseen }
}

// What one player is told. It never says who else has reached the table.
export function firstLeadView(state, seats, userId, now, isTestMode) {
  const wait = firstLeadWait(state, seats, now, isTestMode)
  if (!wait) return null
  return { msLeft: wait.msLeft, waitsForYou: wait.unseen.includes(userId) }
}
