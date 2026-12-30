import { sortCards } from '../lib/cards.js'

const HAND_SIZE = 6

// Where each card of the hand sits. A played card leaves a gap, so the others
// never slide over, and an undone play returns to its place. The hand is sorted
// again only when it changes as a whole: a new deal, the blind, or the bury.
export function nextSlots(previous, { handNumber, phase, cards }) {
  const ids = cards.map(c => c.id)
  let order = sortCards(cards).map(c => c.id)
  const sameHand = previous?.handNumber === handNumber && ids.every(id => previous.order.includes(id))
  const wasBuried = sameHand && previous.phase !== phase && previous.order.length > HAND_SIZE
  if (sameHand && !wasBuried) order = previous.order

  const shown = order.map(id => (ids.includes(id) ? id : null))
  while (shown.length < HAND_SIZE) shown.push(null)
  return { handNumber, phase, order, cards: shown }
}
