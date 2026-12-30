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
    expect(status(new FakeGame({ deal: PICK_DEAL }))).toEqual(mine('Pick or pass?'))
    expect(status(new FakeGame({ deal: PICK_DEAL }).act('pass', 1))).toEqual(theirs("Emma's turn"))
  })

  test('after a Doubler it says so while others decide', () => {
    const game = new FakeGame({ deal: PICK_DEAL, dealerSeat: 0, multiplier: 2 })
    expect(status(game)).toEqual(theirs("Everyone passed. Stakes are now ×2. Emma's turn"))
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
    expect(status(following)).toEqual(mine('Your turn: follow hearts'))
    const none = new FakeGame({ deal: PICK_DEAL, dealerSeat: 3 }).act('pass', 5).act('pick', 1).act('bury', 1, { cardIds: ['10S', 'KS'] }).act('call_ace', 1, { suit: 'C' })
    none.act('play_card', 5, { cardId: '7S' })
    expect(status(none)).toEqual(mine('Your turn: no spades to follow'))
  })

  test('trump is a suit to follow', () => {
    const game = new FakeGame({ deal: PICK_DEAL, dealerSeat: 3 }).act('pass', 5).act('pick', 1).act('bury', 1, { cardIds: ['10S', 'KS'] }).act('call_ace', 1, { suit: 'C' })
    game.act('play_card', 5, { cardId: 'JH' })
    expect(status(game)).toEqual(mine('Your turn: follow trump'))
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

  test('news before the first card: leaster and crack', () => {
    const leaster = new FakeGame({ deal: PICK_DEAL, settings: { no_pick_variant: 'leasters' } })
    for (const id of [1, 2, 3, 4, 5]) leaster.act('pass', id)
    expect(status(leaster)).toEqual(mine('Leaster: fewest points wins. Your lead'))
    const cracked = calledClubs().act('crack', 2)
    expect(status(cracked)).toEqual(mine('Emma cracked. Stakes are now ×2. Your lead'))
    cracked.act('recrack', 1)
    expect(status(cracked)).toEqual(mine('You recracked. Stakes are now ×4. Your lead'))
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
  expect(s).toEqual(mine('Acting for Emma: follow trump'))
})
