import { describe, test, expect } from 'vitest'
import { awaitsCrackChance, callChoices, crackChoice } from './decisions.js'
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

describe('awaitsCrackChance', () => {
  // Seat order is 1 to 5, and everyone is a person unless a test says otherwise.
  const seat = (id, extra = {}) => ({ user_id: id, seat: id - 1, is_bot: 0, stand_in: null, ...extra })
  const game = (state = {}, players = {}) => ({
    players: [1, 2, 3, 4, 5].map(id => seat(id, players[id])),
    state: {
      phase: 'picking', isLeaster: false, picker: null, partner: null, crackState: null,
      pickOrder: ['1', '2', '3', '4', '5'], pickIndex: 0, tricks: [], currentTrick: [], currentLeader: '1', ...state,
    },
  })
  const burying = { phase: 'burying', picker: '1' }
  const leading = { phase: 'playing', picker: '2', pickIndex: 1 }

  test('yes while another person decides before the viewer had a turn', () => {
    expect(awaitsCrackChance(game(), '3')).toBe(true)
    expect(awaitsCrackChance(game(burying), '3')).toBe(true)
    expect(awaitsCrackChance(game({ phase: 'calling', picker: '1' }), '3')).toBe(true)
    expect(awaitsCrackChance(game(leading), '3')).toBe(true)
  })

  test('no on the viewer\'s own turn, or once they passed or picked', () => {
    expect(awaitsCrackChance(game(), '1')).toBe(false)
    expect(awaitsCrackChance(game({ pickIndex: 1 }), '1')).toBe(false)
    expect(awaitsCrackChance(game({ ...leading, currentLeader: '3' }), '2')).toBe(false)
  })

  test('no while a bot or a stand-in is next', () => {
    expect(awaitsCrackChance(game(leading, { 1: { is_bot: 1, bot_type: 'play' } }), '3')).toBe(false)
    expect(awaitsCrackChance(game({}, { 1: { stand_in: 'left' } }), '3')).toBe(false)
  })

  test('yes on a misdeal while another person could deal again', () => {
    const misdeal = { phase: 'misdeal', misdeal: { userId: '4' } }
    const bot = { is_bot: 1, bot_type: 'play' }
    expect(awaitsCrackChance(game(misdeal), '3')).toBe(true)
    expect(awaitsCrackChance(game(misdeal, { 1: bot, 2: bot, 4: bot, 5: { stand_in: 'left' } }), '3')).toBe(false)
    expect(awaitsCrackChance(game(misdeal), '9')).toBe(false)
  })

  test('no once a card is played', () => {
    expect(awaitsCrackChance(game({ ...leading, currentTrick: [{ userId: '1' }] }), '3')).toBe(false)
    expect(awaitsCrackChance(game({ ...leading, tricks: [{}] }), '3')).toBe(false)
  })

  test('no in a leaster, for a spectator, or without a hand', () => {
    expect(awaitsCrackChance(game({ ...leading, picker: null, isLeaster: true }), '3')).toBe(false)
    expect(awaitsCrackChance(game(), '9')).toBe(false)
    expect(awaitsCrackChance({ players: [], state: null }, '3')).toBe(false)
  })
})
