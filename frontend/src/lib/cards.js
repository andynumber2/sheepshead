import { isTrump, trumpRank, suitRank } from '@shared/gameEngine.js'
import { words } from './wording.js'

// U+FE0E asks for the plain text form of a suit. Without it phones draw emoji.
export const SUIT_MARK = { C: '♣\uFE0E', S: '♠\uFE0E', H: '♥\uFE0E', D: '♦\uFE0E' }
const RANK_NAME = { A: 'Ace', K: 'King', Q: 'Queen', J: 'Jack' }
const SUIT_ORDER = { S: 0, H: 1, C: 2 }
const RANKS = ['A', 'K', 'Q', 'J', '10', '9', '8', '7']

export const UNDER_CARD_ID = 'UNDER_CARD'

export const rankOf = id => id.slice(0, -1)
export const suitOf = id => id.slice(-1)
export const toCard = id => ({ id, rank: rankOf(id), suit: suitOf(id) })
export const isRedSuit = id => id !== UNDER_CARD_ID && 'HD'.includes(suitOf(id))

// "10♠", for the screen.
export function cardLabel(id) {
  if (id === UNDER_CARD_ID) return words.underCard
  return rankOf(id) + SUIT_MARK[suitOf(id)]
}

// "10 of spades", for screen readers.
export function cardName(id) {
  if (id === UNDER_CARD_ID) return words.underCard
  if (id === 'HIDDEN') return words.hiddenCard
  return `${RANK_NAME[rankOf(id)] ?? rankOf(id)} of ${words.suits[suitOf(id)]}`
}

export function cardImage(id) {
  if (id === UNDER_CARD_ID || id === 'HIDDEN') return '/cards/small/back.webp'
  return `/cards/small/${id}.webp`
}

// Trump first in trump order, then spades, hearts, and clubs by rank. Cards
// with no face to sort by (the under card) go last.
export function sortCards(cards) {
  const place = card => {
    if (card.hidden) return 1000
    if (isTrump(card)) return trumpRank(card)
    return 100 + SUIT_ORDER[card.suit] * 10 + suitRank(card)
  }
  return [...cards].sort((a, b) => place(a) - place(b))
}

// Loads every card image before the first hand, so a card never appears blank.
export function preloadCards() {
  const ids = [UNDER_CARD_ID, ...Object.keys(SUIT_MARK).flatMap(suit => RANKS.map(rank => rank + suit))]
  return ids.map(id => {
    const image = new Image()
    image.src = cardImage(id)
    return image
  })
}
