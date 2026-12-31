import { describe, test, expect } from 'vitest'
import { arrangeSeats, seatMarks, stakesOf, calledText, phaseText, buildSeats, lastTrickOf, trickPoints } from './tableModel.js'
import { FakeGame, PICK_DEAL, UNDER_DEAL } from './testGames.js'

const plain = text => text?.replace(/\uFE0E/g, '')
const kinds = (game, seat, viewerId = '1') => {
  const g = game.response(viewerId)
  return seatMarks(g.state, g.players[seat], { viewerId, adminUserId: g.admin_user_id }).map(m => m.kind)
}

describe('arrangeSeats', () => {
  const players = [0, 1, 2, 3, 4].map(seat => ({ seat, user_id: seat + 1 }))
  const ids = list => list.map(p => p?.user_id ?? null)

  test('puts the viewer first and the others clockwise', () => {
    expect(ids(arrangeSeats(players, '1'))).toEqual([1, 2, 3, 4, 5])
    expect(ids(arrangeSeats(players, '4'))).toEqual([4, 5, 1, 2, 3])
  })

  test('someone without a seat sees seat 0 first', () => {
    expect(ids(arrangeSeats(players, '99'))).toEqual([1, 2, 3, 4, 5])
    expect(ids(arrangeSeats([...players, { seat: null, user_id: 99 }], '99'))).toEqual([1, 2, 3, 4, 5])
    expect(ids(arrangeSeats(players, null))).toEqual([1, 2, 3, 4, 5])
  })

  test('keeps open seats in their place', () => {
    expect(ids(arrangeSeats([players[1], players[3]], '4'))).toEqual([4, null, null, 2, null])
  })
})

describe('seatMarks', () => {
  test('shows everything that applies at once', () => {
    const game = new FakeGame({ deal: PICK_DEAL, dealerSeat: 4 })
    expect(kinds(game, 0)).toEqual(['admin'])
    game.act('pass', 1)
    expect(kinds(game, 0)).toEqual(['passed', 'admin'])
    expect(kinds(game, 4)).toEqual(['dealer'])
    game.act('pick', 2)
    expect(kinds(game, 0)).toEqual(['admin'])
    expect(kinds(game, 1)).toEqual(['picker'])
  })

  test('alone replaces picker', () => {
    const game = new FakeGame({ deal: PICK_DEAL }).act('pick', 1).act('bury', 1, { cardIds: ['10S', 'KS'] }).act('go_alone', 1)
    expect(kinds(game, 0)).toEqual(['alone', 'admin'])
  })

  function called(reveal_partner) {
    return new FakeGame({ deal: PICK_DEAL, settings: { reveal_partner } }).act('pick', 1).act('bury', 1, { cardIds: ['10S', 'KS'] }).act('call_ace', 1, { suit: 'C' })
  }

  test('the partner sees their own role; nobody else does before it is revealed', () => {
    const game = called(true)
    expect(kinds(game, 2, '3')).toContain('partner')
    expect(kinds(game, 2, '2')).not.toContain('partner')
  })

  test("the picker's screen never marks the partner early, although the server sends it", () => {
    const game = called(true)
    expect(game.response('1').state.partner).toBe('3')
    expect(kinds(game, 2, '1')).not.toContain('partner')
  })

  test.each([[true, true], [false, false]])('once revealed, others see it only with the option on (%s)', (option, shown) => {
    const game = called(option).stepUntil(g => g.state.partnerRevealed)
    expect(kinds(game, 2, '2').includes('partner')).toBe(shown)
    expect(kinds(game, 2, '1').includes('partner')).toBe(shown)
  })

  test('names the blitz at the picker, and marks a player who can be replaced as away', () => {
    const deal = { ...PICK_DEAL, blind: '10S 7C', hands: ['QC QS AD QH KS 9H', 'JD JC 10D 9D KC 8H', ...PICK_DEAL.hands.slice(2)] }
    const game = new FakeGame({ deal, players: { 2: { can_be_replaced: true } } }).act('blitz', 1, { type: 'black' })
    const g = game.response('1')
    expect(seatMarks(g.state, g.players[0], { viewerId: '1', adminUserId: 1 }).map(m => m.label)).toEqual(['Picker', 'Black Blitz', 'Admin'])
    expect(kinds(game, 2)).toEqual(['away'])
  })
})

describe('stakes, call, and phase', () => {
  test('one number for everything that raised the stakes, with the reasons', () => {
    expect(stakesOf({ doublerMultiplier: 1, handCrackMultiplier: 1, blitzes: [], crackState: null })).toEqual({ total: 1, reasons: [] })
    expect(stakesOf({ doublerMultiplier: 4, handCrackMultiplier: 4, blitzes: [{ type: 'red' }], crackState: 'recracked' })).toEqual({
      total: 32, reasons: [{ kind: 'doubler', times: 4 }, { kind: 'recrack', times: 4 }, { kind: 'blitz', times: 2 }],
    })
  })

  test('says what was called', () => {
    expect(calledText({})).toBeNull()
    expect(plain(calledText({ calledAce: { aceId: 'AC' } }).card)).toBe('A♣')
    const under = calledText({ calledAce: { aceId: 'AC', under: true } })
    expect([plain(under.card), under.under]).toEqual(['A♣', true])
    expect(plain(calledText({ calledTen: { tenId: '10S' } }).card)).toBe('10♠')
    expect(plain(calledText({ calledKing: { kingId: 'KH' } }).card)).toBe('K♥')
    const players = [{ userId: '2', username: 'Emma' }]
    const nameOf = id => players.find(p => p.userId === id).username
    expect(calledText({ goingAlone: true, picker: '2' }, nameOf, '1')).toEqual({ name: 'Emma', text: 'is alone' })
    expect(calledText({ goingAlone: true, picker: '2' }, nameOf, '2')).toEqual({ name: 'You', text: 'are alone' })
    expect(calledText({ isLeaster: true }).text).toBe('Leaster')
  })

  test('counts the trick being played, and the finished one while it is held', () => {
    const state = { phase: 'playing', tricks: [{}, {}] }
    expect(phaseText(state, false)).toBe('Trick 3 of 6')
    expect(phaseText(state, true)).toBe('Trick 2 of 6')
    expect(phaseText({ phase: 'picking', tricks: [] }, false)).toBe('Picking')
  })
})

describe('buildSeats', () => {
  test('puts each played card at its player and marks the one that is winning', () => {
    const game = new FakeGame({ deal: PICK_DEAL }).act('pick', 1).act('bury', 1, { cardIds: ['10S', 'KS'] }).act('call_ace', 1, { suit: 'C' })
    game.act('play_card', 1, { cardId: 'AD' }).act('play_card', 2, { cardId: 'QS' })
    const g = game.response('1')
    const seats = buildSeats({ players: g.players, state: g.state, viewerId: '1', adminUserId: 1, trick: g.state.currentTrick, turnUserId: '3' })
    expect(seats.map(s => s.card)).toEqual(['AD', 'QS', null, null, null])
    expect(seats.map(s => s.winning)).toEqual([false, true, false, false, false])
    expect(seats.map(s => s.turn)).toEqual([false, false, true, false, false])
    expect(seats[1]).toMatchObject({ name: 'Emma', today: -3, lifetime: -15, bot: false })
  })

  test('a seat run by a stand-in counts as a bot, and an open seat has no player', () => {
    const game = new FakeGame({ players: { 1: { stand_in: 'left' }, 2: { is_bot: 1, bot_type: 'play' } } })
    const g = game.response('1')
    const seats = buildSeats({ players: g.players.filter(p => p.seat !== 4), state: g.state, viewerId: '1', adminUserId: 1, trick: [], turnUserId: null })
    expect(seats.map(s => s.bot)).toEqual([false, true, true, false, false])
    expect(seats[4]).toMatchObject({ open: true, name: null })
  })

  test('the under card is always face down, even to the picker, and never wins', () => {
    const game = new FakeGame({ deal: UNDER_DEAL }).act('pick', 1).act('bury', 1, { cardIds: ['10S', 'KS'] }).act('call_ace_under', 1, { suit: 'C', underCardId: 'QH' })
    game.act('play_card', 1, { cardId: 'UNDER_CARD' }).act('play_card', 2, { cardId: '7C' })
    for (const viewerId of ['1', '2']) {
      const g = game.response(viewerId)
      const seats = buildSeats({ players: g.players, state: g.state, viewerId: '1', adminUserId: 1, trick: g.state.currentTrick, turnUserId: null })
      expect(seats[0].card).toBe('UNDER_CARD')
      expect(seats[1].winning).toBe(true)
    }
  })
})

test('trick points are left out when a card in the trick is hidden from the viewer', () => {
  const card = (id, extra) => ({ card: { id, rank: id.slice(0, -1), suit: id.slice(-1), ...extra } })
  expect(trickPoints([card('AC'), card('10C'), card('KC')])).toBe(25)
  expect(trickPoints([card('AC'), { faceDown: true, card: { id: 'UNDER_CARD', hidden: true } }])).toBeNull()
})

describe('the last trick', () => {
  const start = (settings = { reveal_partner: true }) => new FakeGame({ deal: PICK_DEAL, settings }).act('pick', 1).act('bury', 1, { cardIds: ['10S', 'KS'] }).act('call_ace', 1, { suit: 'C' })
  const lastTrick = (game, viewerId = '2') => {
    const g = game.response(viewerId)
    return lastTrickOf(g.state, g.players, viewerId)
  }
  const roles = trick => Object.fromEntries(trick.plays.filter(p => p.role).map(p => [p.name, p.role]))
  const play = (game, ...plays) => { for (const [id, cardId] of plays) game.act('play_card', id, { cardId }); return game }
  const trumpTrick = game => play(game, [1, 'QC'], [2, '9D'], [3, '7D'], [4, '8D'], [5, 'KD'])
  // Oliver (3) holds the called ace, and shows it when clubs is led.
  const partnerShows = game => play(game, [1, '7C'], [2, 'KC'], [3, 'AC'], [4, '10C'], [5, '8C'])

  test('names who led and with what, and who took it', () => {
    const trick = lastTrick(partnerShows(start()))
    expect(trick).toMatchObject({ leaderName: 'Andy', ledCardId: '7C', winnerName: 'Oliver', cardId: 'AC', points: 25 })
  })

  test('marks the picker always, and the partner once they were revealed', () => {
    const game = trumpTrick(start())
    expect(roles(lastTrick(game))).toEqual({ Andy: 'picker' })
    partnerShows(game)
    expect(roles(lastTrick(game))).toEqual({ Andy: 'picker', Oliver: 'partner' })
  })

  test('a partner revealed in the trick being played is not marked in the one before it', () => {
    const game = play(trumpTrick(start()), [1, '7C'], [2, 'KC'], [3, 'AC'])
    expect(game.state.partnerRevealed).toBe(true)
    expect(roles(lastTrick(game))).toEqual({ Andy: 'picker' })
  })

  test('the partner stays unmarked when the option is off, except to themselves', () => {
    const game = partnerShows(start({ reveal_partner: false }))
    expect(roles(lastTrick(game))).toEqual({ Andy: 'picker' })
    expect(roles(lastTrick(game, '3'))).toEqual({ Andy: 'picker', Oliver: 'partner' })
  })

  test('a picker who plays alone is marked Alone', () => {
    const game = new FakeGame({ deal: PICK_DEAL }).act('pick', 1).act('bury', 1, { cardIds: ['10S', 'KS'] }).act('go_alone', 1)
    expect(roles(lastTrick(trumpTrick(game)))).toEqual({ Andy: 'alone' })
  })
})
