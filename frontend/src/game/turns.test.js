import { describe, test, expect } from 'vitest'
import { currentTurnPlayer, legalCardIds, withUnderCard } from './turns.js'

const order = ['1', '2', '3', '4', '5']
const card = id => ({ id, rank: id.slice(0, -1), suit: id.slice(-1) })

describe('currentTurnPlayer', () => {
  test('picking: the player at pickIndex', () => {
    expect(currentTurnPlayer({ phase: 'picking', pickOrder: order, pickIndex: 2 })).toBe('3')
  })

  test.each(['burying', 'calling'])('%s: the picker', phase => {
    expect(currentTurnPlayer({ phase, pickOrder: order, picker: '4' })).toBe('4')
  })

  test('playing: the first player after the leader who has not played', () => {
    const state = { phase: 'playing', pickOrder: order, currentLeader: '4', currentTrick: [{ userId: '4' }, { userId: '5' }] }
    expect(currentTurnPlayer(state)).toBe('1')
  })

  test('playing: nobody once all five have played', () => {
    const currentTrick = order.map(userId => ({ userId }))
    expect(currentTurnPlayer({ phase: 'playing', pickOrder: order, currentLeader: '1', currentTrick })).toBeNull()
  })

  test('misdeal and no state: nobody', () => {
    expect(currentTurnPlayer({ phase: 'misdeal', pickOrder: order })).toBeNull()
    expect(currentTurnPlayer(null)).toBeNull()
  })
})

describe('withUnderCard', () => {
  const hand = [card('7H')]

  test('adds the under card to the hand of the picker while it is unplayed', () => {
    const state = { picker: '5', underCard: { id: '7D', played: false } }
    expect(withUnderCard(state, '5', hand).map(c => c.id)).toEqual(['7H', 'UNDER_CARD'])
    expect(withUnderCard(state, '4', hand)).toEqual(hand)
  })

  test('adds nothing once it is played, or when there is none', () => {
    expect(withUnderCard({ picker: '5', underCard: { id: '7D', played: true } }, '5', hand)).toEqual(hand)
    expect(withUnderCard({ picker: '5', underCard: null }, '5', hand)).toEqual(hand)
  })
})

test('legalCardIds asks the engine: a player must follow the led suit', () => {
  const state = {
    phase: 'playing', pickOrder: order, currentLeader: '1', picker: '3', partner: null, calledSuit: null,
    pickerForcedPlays: [], underCard: null, tricks: [], isLeaster: false,
    hands: { 1: [], 2: [card('7H'), card('AS')], 3: [], 4: [], 5: [] },
    currentTrick: [{ userId: '1', card: card('9H') }],
  }
  expect(legalCardIds(state, '2')).toEqual(['7H'])
})
