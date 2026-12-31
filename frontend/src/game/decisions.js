import { effectiveSuit } from '@shared/gameEngine.js'
import { currentTurnPlayer } from './turns.js'

const FAIL_SUITS = ['C', 'S', 'H']
const CALLED_RANK = { ace: 'A', ten: '10', king: 'K' }

/**
 * Which cards the picker may call: { mode, cardIds, underSuits }. An under call
 * is offered only when no normal call exists. The server checks every call; this
 * decides which buttons to show, as the old screen did.
 */
export function callChoices(state, hand) {
  const mode = state.callMode ?? 'ace'
  const rank = CALLED_RANK[mode]
  const gone = new Set([...hand, ...(state.buried ?? [])].map(c => c.id))
  const open = FAIL_SUITS.filter(suit => !gone.has(rank + suit))
  if (mode !== 'ace') return { mode, cardIds: open.map(suit => rank + suit), underSuits: [] }
  const holds = suit => hand.some(c => !c.hidden && effectiveSuit(c) === suit)
  const normal = open.filter(holds)
  let underSuits = []
  if (normal.length === 0) underSuits = open
  return { mode, cardIds: normal.map(suit => rank + suit), underSuits }
}

// 'crack', 'recrack', or null: what this player may do before the first card.
export function crackChoice(state, userId) {
  if (state.phase !== 'playing' || state.isLeaster) return null
  if (state.tricks.length > 0 || state.currentTrick.length > 0) return null
  const pickerSide = userId === state.picker || userId === state.partner
  if (pickerSide && state.crackState === 'cracked') return 'recrack'
  const passed = state.pickOrder.slice(0, state.pickIndex).includes(userId)
  if (!pickerSide && !passed && state.crackState === null) return 'crack'
  return null
}

/**
 * Whether the table waits for another person while this player may still get to
 * crack. A bot can lead 5 seconds after the call, so a page that polls slowly
 * would miss the chance. Can go once the server holds the first card (#257).
 */
export function awaitsCrackChance(game, userId) {
  const { state, players } = game
  if (!state || state.isLeaster) return false
  const isOtherPerson = p => String(p.user_id) !== userId && !p.is_bot && !p.stand_in
  if (state.tricks?.length > 0 || state.currentTrick?.length > 0) return false
  const place = state.pickOrder?.indexOf(userId) ?? -1
  if (place === -1) return false
  // Anyone may deal again after a misdeal, and bots can then pick and call at once.
  if (state.phase === 'misdeal') return players.some(isOtherPerson)

  const hadTurn = place < state.pickIndex || userId === state.picker
  if (hadTurn) return false
  const next = players.find(p => String(p.user_id) === currentTurnPlayer(state))
  return !!next && isOtherPerson(next)
}
