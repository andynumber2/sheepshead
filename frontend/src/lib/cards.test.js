import { describe, test, expect } from 'vitest'
import { cardLabel, cardName, isRedSuit, sortCards, cardImage } from './cards.js'

const card = id => ({ id, rank: id.slice(0, -1), suit: id.slice(-1) })
const plain = text => text.replace(/\uFE0E/g, '')

describe('card text', () => {
  test.each([
    ['10S', '10♠', '10 of spades', false],
    ['AC', 'A♣', 'Ace of clubs', false],
    ['QH', 'Q♥', 'Queen of hearts', true],
    ['7D', '7♦', '7 of diamonds', true],
  ])('%s reads %s and is said as %s', (id, label, name, red) => {
    expect(plain(cardLabel(id))).toBe(label)
    expect(cardName(id)).toBe(name)
    expect(isRedSuit(id)).toBe(red)
  })

  test('suit marks are always drawn as text, never as emoji', () => {
    expect(cardLabel('QH')).toBe('Q♥\uFE0E')
  })

  test('the under card is said as Under card and shows a card back', () => {
    expect(cardName('UNDER_CARD')).toBe('Under card')
    expect(cardImage('UNDER_CARD')).toBe('/cards/small/back.webp')
    expect(cardImage('10S')).toBe('/cards/small/10S.webp')
  })
})

test('sortCards puts trump first in trump order, then suits by rank, and the under card last', () => {
  const hand = [{ id: 'UNDER_CARD', hidden: true }, ...['7H', 'AS', 'JD', '10S', 'QC', '9C', 'AD'].map(card)]
  expect(sortCards(hand).map(c => c.id)).toEqual(['QC', 'JD', 'AD', 'AS', '10S', '7H', '9C', 'UNDER_CARD'])
})
