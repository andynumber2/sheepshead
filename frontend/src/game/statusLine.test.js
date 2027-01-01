import { describe, test, expect } from 'vitest'
import { statusFor } from './statusLine.js'
import { FakeGame, PICK_DEAL, UNDER_DEAL } from './testGames.js'

const plain = text => text.replace(/\uFE0E/g, '')
function status(game, extra = {}) {
  const g = game.response('1')
  const s = statusFor({ state: g.state, players: g.players, actorId: '1', viewerId: '1', ...extra })
  return { ...s, text: plain(s.text) }
}
const mine = text => ({ text, urgent: true, error: false })
const theirs = text => ({ text, urgent: false, error: false })
const calledClubs = () => new FakeGame({ deal: PICK_DEAL }).act('pick', 1).act('bury', 1, { cardIds: ['10S', 'KS'] }).act('call_ace', 1, { suit: 'C' })

describe('before play', () => {
  test('picking', () => {
    expect(status(new FakeGame({ deal: PICK_DEAL }))).toEqual(mine('Pick the blind?'))
    expect(status(new FakeGame({ deal: PICK_DEAL }).act('pass', 1))).toEqual(theirs("Emma's turn"))
  })

  test('after a Doubler it says only whose turn it is: a panel announced the stakes', () => {
    const game = new FakeGame({ deal: PICK_DEAL, dealerSeat: 0, multiplier: 2 })
    expect(status(game)).toEqual(theirs("Emma's turn"))
  })

  test('burying and calling', () => {
    const game = new FakeGame({ deal: PICK_DEAL }).act('pick', 1)
    expect(status(game)).toEqual(mine('Tap 2 cards to bury'))
    game.act('bury', 1, { cardIds: ['10S', 'KS'] })
    expect(status(game)).toEqual(mine('Call your partner'))
    const other = new FakeGame({ deal: PICK_DEAL }).act('pass', 1).act('pick', 2)
    expect(status(other)).toEqual(theirs("Emma's turn"))
  })

  test('an under call has its own two steps', () => {
    const game = new FakeGame({ deal: UNDER_DEAL }).act('pick', 1).act('bury', 1, { cardIds: ['10S', 'KS'] })
    expect(status(game)).toEqual(mine('Call an ace'))
    expect(status(game, { underSuit: 'C' })).toEqual(mine('Place an under card for A♣ Under'))
  })
})

describe('playing', () => {
  test('leading, following, and having nothing to follow with', () => {
    const game = calledClubs()
    expect(status(game)).toEqual(mine('Your lead'))
    game.act('play_card', 1, { cardId: 'AD' })
    expect(status(game)).toEqual(theirs("Emma's turn"))
    const following = new FakeGame({ deal: PICK_DEAL, dealerSeat: 3 }).act('pass', 5).act('pick', 1).act('bury', 1, { cardIds: ['10S', 'KS'] }).act('call_ace', 1, { suit: 'C' })
    following.act('play_card', 5, { cardId: '10H' })
    expect(status(following)).toEqual(mine('Your turn'))
    const none = new FakeGame({ deal: PICK_DEAL, dealerSeat: 3 }).act('pass', 5).act('pick', 1).act('bury', 1, { cardIds: ['10S', 'KS'] }).act('call_ace', 1, { suit: 'C' })
    none.act('play_card', 5, { cardId: '7S' })
    expect(status(none)).toEqual(mine('Your turn'))
  })

  test('it does not name the suit when trump is led either', () => {
    const game = new FakeGame({ deal: PICK_DEAL, dealerSeat: 3 }).act('pass', 5).act('pick', 1).act('bury', 1, { cardIds: ['10S', 'KS'] }).act('call_ace', 1, { suit: 'C' })
    game.act('play_card', 5, { cardId: 'JH' })
    expect(status(game)).toEqual(mine('Your turn'))
  })

  test('a held trick names the winner, the card, and the points', () => {
    const game = calledClubs()
    expect(status(game, { hold: { winnerId: '2', cardId: 'QS', points: 26 } })).toEqual(theirs('Emma takes it with Q♠, 26 points'))
    expect(status(game, { hold: { winnerId: '1', cardId: 'QC', points: 8 } })).toEqual(theirs('You take it with Q♣, 8 points'))
    expect(status(game, { hold: { winnerId: '2', cardId: 'QS', points: null } })).toEqual(theirs('Emma takes it with Q♠'))
  })

  test('the winner who leads next still sees what they took', () => {
    const game = calledClubs().act('play_card', 1, { cardId: 'QC' })
    game.stepUntil(g => g.state.tricks.length === 1)
    expect(status(game).text).toMatch(/^You took \d+ points\. Your lead$/)
  })

  test('news before the first card: a crack, but not a Leaster, which has a panel', () => {
    const leaster = new FakeGame({ deal: PICK_DEAL, settings: { no_pick_variant: 'leasters' } })
    for (const id of [1, 2, 3, 4, 5]) leaster.act('pass', id)
    expect(status(leaster)).toEqual(mine('Your lead'))
    const cracked = calledClubs().act('crack', 2)
    expect(status(cracked)).toEqual(mine('Emma cracked. Your lead'))
    cracked.act('recrack', 1)
    expect(status(cracked)).toEqual(mine('You recracked. Your lead'))
  })
})

describe('a player who may crack is asked', () => {
  // Emma (2) picks first, so Andy (1) never had to pick or pass.
  const emmaPicks = (options = {}) => new FakeGame({ deal: PICK_DEAL, dealerSeat: 0, ...options }).act('pick', 2)
  const buryAny = game => game.act('bury', 2, { cardIds: ['KC', '8H'] })

  test('with what the picker did', () => {
    expect(status(buryAny(emmaPicks()).act('call_ace', 2, { suit: 'C' }))).toEqual(mine('Emma picked and called A♣. Crack?'))
    expect(status(buryAny(emmaPicks()).act('go_alone', 2))).toEqual(mine('Emma picked and is playing alone. Crack?'))
  })

  test('and with the blitz, if there was one', () => {
    const deal = { blind: '7D 8D', hands: ['10D 9D KC 8H 7H AC', 'QC QS JD 7C 10H 9S', 'QD QH AH 9C KH 8S', 'JS JH JC 10C KS AS', 'AD KD 10S 9H 8C 7S'] }
    const game = new FakeGame({ deal, dealerSeat: 0 }).act('blitz', 2, { type: 'black' }).act('bury', 2, { cardIds: ['10H', '9S'] }).act('call_ace', 2, { suit: 'C' })
    // Andy holds the called ace here, so he is the partner and is not asked.
    expect(status(game)).toEqual(theirs("Emma's turn"))
    const g = game.response('5')
    const s = statusFor({ state: g.state, players: g.players, actorId: '5', viewerId: '5' })
    expect(plain(s.text)).toBe('Emma picked with a Black Blitz and called A♣. Crack?')
    expect(s.urgent).toBe(true)
    const alone = new FakeGame({ deal, dealerSeat: 0 }).act('blitz', 2, { type: 'black' }).act('bury', 2, { cardIds: ['10H', '9S'] }).act('go_alone', 2)
    expect(status(alone)).toEqual(mine('Emma picked alone with a Black Blitz. Crack?'))
  })

  test('but not once someone cracked, a card was led, or they passed', () => {
    const game = buryAny(emmaPicks()).act('call_ace', 2, { suit: 'C' })
    const cracked = buryAny(emmaPicks()).act('call_ace', 2, { suit: 'C' }).act('crack', 4)
    expect(status(cracked).text).toBe("Sam cracked. Emma's turn")
    game.step()
    expect(status(game).text).toBe("Oliver's turn")
    const passed = new FakeGame({ deal: PICK_DEAL }).act('pass', 1).act('pick', 2).act('bury', 2, { cardIds: ['KC', '8H'] }).act('call_ace', 2, { suit: 'C' })
    expect(status(passed).text).not.toContain('Crack')
  })

  test('a very long name is shortened, so the question always fits', () => {
    const game = buryAny(emmaPicks({ players: { 1: { username: 'Bartholomew_Featherstonehaugh_Jr' } } })).act('call_ace', 2, { suit: 'C' })
    expect(status(game).text).toBe('Bartholomew… picked and called A♣. Crack?')
  })
})

describe('while a bot waits before the first lead', () => {
  // Kim leads, and Andy picked, so Andy is not asked to crack.
  const kimLeads = (options = {}) => new FakeGame({ deal: PICK_DEAL, dealerSeat: 3, ...options })
    .act('pass', 5).act('pick', 1).act('bury', 1, { cardIds: ['10S', 'KS'] }).act('call_ace', 1, { suit: 'C' })

  test('the line counts down, and a screen reader hears only whose turn it is', () => {
    expect(status(kimLeads(), { leadSeconds: 8 })).toEqual({ ...theirs('Kim leads in 8 seconds'), spoken: "Kim's turn" })
    expect(status(kimLeads(), { leadSeconds: 1 }).text).toBe('Kim leads in 1 second')
    expect(status(kimLeads(), { leadSeconds: 0 })).toEqual(theirs("Kim's turn"))
  })

  test('after a crack it says so first', () => {
    const shown = status(kimLeads().act('crack', 2), { leadSeconds: 8 })
    expect(shown.text).toBe('Emma cracked. Kim leads in 8 seconds')
    expect(shown.spoken).toBe("Emma cracked. Kim's turn")
  })

  test('names over 12 characters are shortened, and only where there are two', () => {
    const players = { 1: { username: 'Bartholomew_Featherstonehaugh_Jr' }, 4: { username: 'Maximiliana_Featherstonehaugh_Sr' } }
    expect(status(kimLeads({ players }), { leadSeconds: 8 }).text).toBe('Maximiliana_Featherstonehaugh_Sr leads in 8 seconds')
    const cracked = status(kimLeads({ players }).act('crack', 2), { leadSeconds: 8 })
    expect(cracked.text).toBe('Bartholomew… cracked. Maximiliana… leads in 8 seconds')
    expect(cracked.spoken).toBe("Bartholomew_Featherstonehaugh_Jr cracked. Maximiliana_Featherstonehaugh_Sr's turn")
    expect(status(kimLeads({ players }).act('crack', 2)).text).toBe("Bartholomew… cracked. Maximiliana…'s turn")
    const ordinary = { 1: { username: 'Christopher' } }
    expect(status(kimLeads({ players: ordinary }).act('crack', 2), { leadSeconds: 8 }).text).toBe('Christopher cracked. Kim leads in 8 seconds')
  })

  test('a player who may crack is still asked', () => {
    const game = new FakeGame({ deal: PICK_DEAL, dealerSeat: 0 }).act('pick', 2).act('bury', 2, { cardIds: ['KC', '8H'] }).act('call_ace', 2, { suit: 'C' })
    expect(status(game, { leadSeconds: 8 })).toEqual(mine('Emma picked and called A♣. Crack?'))
  })

  test('nothing is counted down once a card is led', () => {
    expect(status(calledClubs().act('play_card', 1, { cardId: 'AD' }), { leadSeconds: 8 })).toEqual(theirs("Emma's turn"))
  })
})

describe('anything that goes wrong shows here', () => {
  test('a lost connection comes first, then a failed action', () => {
    const game = calledClubs()
    expect(status(game, { offline: true, failure: 'Not your turn.' })).toEqual({ text: 'Connection lost. Trying again', urgent: false, error: true })
    expect(status(game, { failure: 'Not your turn.' })).toEqual({ text: 'Not your turn.', urgent: false, error: true })
  })
})

test('a spectator is never told it is their turn', () => {
  const g = calledClubs().response('99')
  expect(statusFor({ state: g.state, players: g.players, actorId: null, viewerId: null })).toEqual(theirs("Andy's turn"))
})

test('test mode names the player the admin acts for', () => {
  const game = calledClubs().act('play_card', 1, { cardId: 'AD' })
  const g = game.response('1')
  g.state.hands['2'] = game.state.hands['2']
  const s = statusFor({ state: g.state, players: g.players, actorId: '2', viewerId: '1' })
  expect(s).toEqual(mine('Acting for Emma'))
})
