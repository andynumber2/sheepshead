import { createDeck } from '../../shared/gameEngine.js'
import { vi } from 'vitest'

// Seat 1 holds six 7s, 8s, and 9s of Clubs and Spades: a misdeal.
export const MISDEAL_DEAL = {
  blind: ['10D', 'KD'],
  hands: [
    ['QC', 'QS', 'QH', 'QD', 'JC', 'JS'],
    ['7C', '8C', '9C', '7S', '8S', '9S'],
    ['JH', 'JD', 'AD', '9D', '8D', '7D'],
    ['AC', '10C', 'KC', 'AS', '10S', 'KS'],
    ['AH', '10H', 'KH', '9H', '8H', '7H'],
  ],
}

// MISDEAL_DEAL with seat 1's 9S swapped for seat 3's KS, so no seat qualifies.
export const PLAIN_DEAL = {
  blind: ['10D', 'KD'],
  hands: [
    ['QC', 'QS', 'QH', 'QD', 'JC', 'JS'],
    ['7C', '8C', '9C', '7S', '8S', 'KS'],
    ['JH', 'JD', 'AD', '9D', '8D', '7D'],
    ['AC', '10C', 'KC', 'AS', '10S', '9S'],
    ['AH', '10H', 'KH', '9H', '8H', '7H'],
  ],
}

// The Math.random values that make the engine's shuffle of createDeck() give
// `deal` (blind first, then each seat's six cards). Position i is final once
// step i swaps the target card into it, so each step picks that card's index.
function shuffleValuesFor(deal) {
  const target = [...deal.blind, ...deal.hands.flat()]
  const deck = createDeck().map(card => card.id)
  const values = []
  for (let i = deck.length - 1; i > 0; i--) {
    const j = deck.indexOf(target[i])
    if (j < 0 || j > i) throw new Error(`rigDeals: card ${target[i]} cannot reach position ${i}`)
    values.push((j + 0.5) / (i + 1))
    ;[deck[i], deck[j]] = [deck[j], deck[i]]
  }
  return values
}

// Makes the next shuffles deal `deals` in order. A null deal is a real random
// deal. Once the rigged deals are used up, Math.random is real again.
// Returns the spy; call mockRestore() on it when the test ends.
// The shuffle must be the only Math.random caller while deals are rigged, so
// tests/functions/helpers.js names users and sessions with crypto.randomUUID().
export function rigDeals(...deals) {
  const realRandom = Math.random
  const queue = []
  for (const deal of deals) {
    if (deal === null) {
      for (let i = 0; i < 31; i++) queue.push(null)
    } else {
      queue.push(...shuffleValuesFor(deal))
    }
  }
  return vi.spyOn(Math, 'random').mockImplementation(() => {
    const value = queue.shift()
    if (value === undefined || value === null) return realRandom()
    return value
  })
}
