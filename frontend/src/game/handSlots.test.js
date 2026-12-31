import { test, expect } from 'vitest'
import { nextSlots } from './handSlots.js'

const cards = text => text.split(' ').map(id => {
  if (id === 'UNDER_CARD') return { id, hidden: true }
  return { id, rank: id.slice(0, -1), suit: id.slice(-1) }
})
const show = slots => slots.cards.map(id => id ?? '-').join(' ')
const at = (previous, phase, text, handNumber = 1) => nextSlots(previous, { handNumber, phase, cards: text ? cards(text) : [] })

test('a played card leaves a gap and the others stay put', () => {
  let slots = at(null, 'picking', '9H AS QC JD 10S KS')
  expect(show(slots)).toBe('QC JD AS 10S KS 9H')
  slots = at(slots, 'playing', '9H AS QC 10S KS')
  expect(show(slots)).toBe('QC - AS 10S KS 9H')
})

test('an undone play returns to its own place', () => {
  let slots = at(null, 'playing', 'QC JD AS 10S KS 9H')
  slots = at(slots, 'playing', 'QC JD AS KS 9H')
  slots = at(slots, 'playing', '10S QC JD AS KS 9H')
  expect(show(slots)).toBe('QC JD AS 10S KS 9H')
})

test('sorts again after picking up the blind and after burying', () => {
  let slots = at(null, 'picking', 'QC JD AS 10S KS 9H')
  slots = at(slots, 'burying', 'QC JD AS 10S KS 9H QH 7C')
  expect(show(slots)).toBe('QC QH JD AS 10S KS 9H 7C')
  slots = at(slots, 'calling', 'QC JD AS 9H QH 7C')
  expect(show(slots)).toBe('QC QH JD AS 9H 7C')
})

test('the under card goes to the end of the hand', () => {
  let slots = at(null, 'calling', 'QC QH JD AD 10D 9D')
  slots = at(slots, 'playing', 'QC QH JD AD 10D UNDER_CARD')
  expect(show(slots)).toBe('QC QH JD AD 10D UNDER_CARD')
})

test('opening the page in the middle of a hand still leaves room for six', () => {
  expect(show(at(null, 'playing', 'QC 9H'))).toBe('QC 9H - - - -')
})

test('a new hand starts over', () => {
  const slots = at(at(null, 'playing', 'QC'), 'picking', 'JD AS 10S KS 9H 7C', 2)
  expect(show(slots)).toBe('JD AS 10S KS 9H 7C')
})

test('a card played before the next poll still leaves its gap', () => {
  let slots = at(null, 'picking', '9H AS QC JD 10S KS')
  slots = at(slots, 'playing', '9H AS QC 10S KS')
  expect(show(slots)).toBe('QC - AS 10S KS 9H')
})
