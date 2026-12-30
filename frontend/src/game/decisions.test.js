import { describe, test, expect } from 'vitest'
import { callChoices, crackChoice } from './decisions.js'
import { FakeGame, PICK_DEAL, UNDER_DEAL, TEN_DEAL, KING_DEAL } from './testGames.js'

function choices(deal, bury) {
  const { state } = new FakeGame({ deal }).act('pick', 1).act('bury', 1, { cardIds: bury }).response('1')
  return callChoices(state, state.hands['1'])
}

describe('callChoices', () => {
  test('ace: only suits the picker still holds a fail card of', () => {
    expect(choices(PICK_DEAL, ['10S', 'KS'])).toEqual({ mode: 'ace', cardIds: ['AC', 'AH'], underSuits: [] })
  })
  test('under: only when no normal call exists', () => {
    expect(choices(UNDER_DEAL, ['10S', 'KS'])).toEqual({ mode: 'ace', cardIds: [], underSuits: ['C', 'S', 'H'] })
  })
  test('ten and king, never one the picker holds or buried', () => {
    expect(choices(TEN_DEAL, ['KS', '9H'])).toEqual({ mode: 'ten', cardIds: ['10C', '10S', '10H'], underSuits: [] })
    expect(choices(KING_DEAL, ['QH', '7C'])).toEqual({ mode: 'king', cardIds: ['KC', 'KS', 'KH'], underSuits: [] })
  })
})

describe('crackChoice', () => {
  // Seat 0 passes, seat 1 picks and calls; seat 0 leads.
  const game = () => new FakeGame({ deal: PICK_DEAL }).act('pass', 1).act('pick', 2).stepUntil(g => g.state.phase === 'playing')
  const ask = (g, id) => crackChoice(g.response(id).state, id)

  test('an opponent who did not pass may crack once', () => {
    const g = game()
    const { picker, partner } = g.state
    const eligible = g.ids.filter(id => id !== picker && id !== partner && !g.state.pickOrder.slice(0, g.state.pickIndex).includes(id))
    expect(eligible.length).toBeGreaterThan(0)
    expect(ask(g, eligible[0])).toBe('crack')
    expect(ask(g, '1')).toBeNull()
    expect(ask(g, picker)).toBeNull()
    g.act('crack', eligible[0])
    expect(ask(g, eligible[0])).toBeNull()
  })

  test('a picker who leads the first trick may recrack, until a card is played', () => {
    const g = new FakeGame({ deal: PICK_DEAL }).act('pick', 1).act('bury', 1, { cardIds: ['10S', 'KS'] }).act('call_ace', 1, { suit: 'C' }).act('crack', 2)
    expect(g.actor).toBe('1')
    expect(ask(g, '1')).toBe('recrack')
    expect(ask(g, '3')).toBe('recrack')
    g.act('play_card', 1, { cardId: 'AD' })
    expect(ask(g, '1')).toBeNull()
  })

  test('nobody cracks a leaster', () => {
    const g = new FakeGame({ deal: PICK_DEAL, settings: { no_pick_variant: 'leasters' } })
    for (const id of [1, 2, 3, 4, 5]) g.act('pass', id)
    expect(ask(g, '1')).toBeNull()
  })
})
