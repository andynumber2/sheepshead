import { getLegalCards } from '@shared/gameEngine.js'

const UNDER_CARD = { id: 'UNDER_CARD', hidden: true, isUnderCard: true, faceDown: true }

// The user id of the player who must act next, or null when nobody must.
export function currentTurnPlayer(state) {
  if (!state) return null
  const { phase, pickOrder, pickIndex, currentTrick, currentLeader } = state
  if (phase === 'picking') return pickOrder?.[pickIndex] ?? null
  if (phase === 'burying' || phase === 'calling') return state.picker
  if (phase === 'playing') {
    const played = (currentTrick ?? []).map(p => p.userId)
    const leaderIdx = pickOrder.indexOf(currentLeader)
    for (let i = 0; i < pickOrder.length; i++) {
      const uid = pickOrder[(leaderIdx + i) % pickOrder.length]
      if (!played.includes(uid)) return uid
    }
  }
  return null
}

// Legal plays (the engine owns the rules).
export function legalCardIds(state, userId) {
  return getLegalCards(state, userId).map(c => c.id)
}

// The picker's unplayed under card is stored apart from the hand. This adds it
// at the end, so it can be shown and played like any other card.
export function withUnderCard(state, userId, hand) {
  if (userId !== state.picker || !state.underCard || state.underCard.played) return hand
  return [...hand, UNDER_CARD]
}
