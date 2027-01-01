import { effectiveSuit } from '@shared/gameEngine.js'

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
