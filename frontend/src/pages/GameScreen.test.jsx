// The whole game screen, played through the real engine by a fake server.
import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, act, within } from '@testing-library/react'

vi.mock('../lib/api.js', () => ({
  api: {
    games: Object.fromEntries(['get', 'action', 'end', 'makeAdmin', 'leave', 'updateSettings', 'fillWithBots', 'sendFeedback'].map(k => [k, vi.fn()])),
    recap: { getDigest: vi.fn(), listHands: vi.fn(), getActions: vi.fn() },
  },
}))

import GamePage from './GamePage.jsx'
import { api } from '../lib/api.js'
import { FakeGame, PICK_DEAL, UNDER_DEAL } from '../game/testGames.js'

globalThis.__GIT_HASH__ = 'abc1234'

let game
let user
const nav = vi.fn()
// In small steps, so the page reacts between timers as it would in a browser.
async function wait(ms) {
  for (let left = ms; left > 0; left -= 100) await act(() => vi.advanceTimersByTimeAsync(Math.min(100, left)))
}
const poll = () => wait(2000)
const status = () => screen.getByRole('status').textContent.replace(/\uFE0E/g, '')
const button = name => screen.getByRole('button', { name })
const press = async target => { await act(async () => { fireEvent.click(typeof target === 'object' && 'nodeType' in target ? target : button(target)) }) }
const sent = type => api.games.action.mock.calls.filter(call => call[1] === type)
const seat = name => screen.getByRole('group', { name })

async function open(options = {}, as = { id: 1, username: 'Andy' }) {
  game = options instanceof FakeGame ? options : new FakeGame({ deal: PICK_DEAL, ...options })
  game.alwaysPicks ??= 1
  user = as
  const isAdmin = !!user.is_admin
  api.games.get.mockImplementation(async () => game.response(user.id, { isAdmin }))
  api.games.action.mockImplementation(async (id, type, payload, actAs) => {
    if (type === 'bot_play') game.step()
    else if (type === 'at_table') game.atTable()
    else if (type === 'redeal') game.redeal()
    else if (!['leave_now', 'take_seat_back', 'leave_after_hand', 'replace_with_bot', 'rewind_play', 'rewind_trick'].includes(type)) game.act(type, actAs ?? user.id, payload)
  })
  api.recap.getDigest.mockImplementation(async (id, n) => game.digest(n))
  api.recap.listHands.mockImplementation(async () => game.history())
  api.games.updateSettings.mockImplementation(async (id, { log_change, ...changed }) => ({ settings: { ...game.settings, ...changed } }))
  const view = render(<GamePage gameId="7" user={user} onNavigate={nav} />)
  await act(async () => {})
  return view
}
const calledClubs = (options = {}) => new FakeGame({ deal: PICK_DEAL, ...options }).act('pick', 1).act('bury', 1, { cardIds: ['10S', 'KS'] }).act('call_ace', 1, { suit: 'C' })

beforeEach(() => {
  vi.useFakeTimers()
  nav.mockReset()
  for (const group of Object.values(api)) for (const fn of Object.values(group)) fn.mockReset()
  localStorage.clear()
})
afterEach(() => { vi.useRealTimers() })

describe('playing a card', () => {
  test('the first tap lifts, the second plays, and another card switches', async () => {
    await open(calledClubs())
    await press('Ace of diamonds')
    expect(button('Ace of diamonds')).toHaveAttribute('aria-pressed', 'true')
    expect(sent('play_card')).toHaveLength(0)
    await press('Jack of diamonds')
    expect(button('Ace of diamonds')).toHaveAttribute('aria-pressed', 'false')
    await press('Jack of diamonds')
    expect(sent('play_card')).toEqual([['7', 'play_card', { cardId: 'JD', hand_number: 1, tricks: 0, cards: 0 }, null]])
    expect(within(seat('Andy')).getByRole('img', { name: /Jack of diamonds/ })).toBeInTheDocument()
  })

  test('cards that cannot be played are dimmed and do nothing', async () => {
    const g = new FakeGame({ deal: PICK_DEAL, dealerSeat: 3 }).act('pass', 5).act('pick', 1).act('bury', 1, { cardIds: ['10S', 'KS'] }).act('call_ace', 1, { suit: 'C' })
    await open(g.act('play_card', 5, { cardId: '10H' }))
    expect(status()).toBe('Your turn')
    expect(button('Queen of clubs')).toHaveAttribute('aria-disabled', 'true')
    await press('Queen of clubs')
    await press('Queen of clubs')
    expect(sent('play_card')).toHaveLength(0)
  })

  test('a poll with the same turn keeps the lifted card; a new turn puts it back', async () => {
    await open(calledClubs())
    await press('Ace of diamonds')
    await poll()
    expect(button('Ace of diamonds')).toHaveAttribute('aria-pressed', 'true')
    game.act('play_card', 1, { cardId: 'JD' })
    await poll()
    expect(screen.queryByRole('button', { name: 'Ace of diamonds' })).toBeNull()
    expect(document.querySelector('.is-lifted')).toBeNull()
  })

  test('while a play is being sent, no other card can be played', async () => {
    await open(calledClubs())
    let finish
    api.games.action.mockReturnValue(new Promise(resolve => { finish = resolve }))
    await press('Ace of diamonds')
    await press('Ace of diamonds')
    await press('Jack of diamonds')
    await press('Jack of diamonds')
    expect(sent('play_card')).toHaveLength(1)
    await act(async () => finish())
  })

  test('a failed play returns the card and says why, until the player acts again', async () => {
    await open(calledClubs())
    api.games.action.mockRejectedValueOnce(Object.assign(new Error('The game changed. Please try again.'), { status: 409 }))
    await press('Ace of diamonds')
    await press('Ace of diamonds')
    expect(status()).toBe('The game changed. Please try again.')
    expect(button('Ace of diamonds')).toHaveAttribute('aria-pressed', 'false')
    await press('Ace of diamonds')
    expect(status()).toBe('Your lead')
  })

  test('played cards leave a gap; the others stay in place', async () => {
    const { container } = await open(calledClubs())
    const places = () => [...container.querySelectorAll('.hand > *')].map(el => el.dataset.card ?? null)
    const before = places()
    await press('Ace of diamonds')
    await press('Ace of diamonds')
    expect(places()).toEqual(before.map(id => (id === 'AD' ? null : id)))
  })

  test('the last card plays itself, after the trick before it has cleared', async () => {
    await open(calledClubs().stepUntil(g => g.state.tricks.length === 4 && g.state.currentTrick.length === 4))
    game.step()
    game.stepUntil(g => g.actor === '1')
    expect(game.state.tricks).toHaveLength(5)
    await poll()
    await wait(1700)
    expect(sent('play_card')).toHaveLength(0)
    const cards = game.state.currentTrick.length
    await wait(500)
    expect(sent('play_card')).toHaveLength(1)
    // Says which card it is, so the server can ignore it if another screen was first.
    expect(sent('play_card')[0][2]).toMatchObject({ hand_number: 1, tricks: 5, cards })
  })
})

test('the top corner names who plays alone', async () => {
  const alone = () => new FakeGame({ deal: PICK_DEAL, dealerSeat: 0 }).act('pick', 2).act('bury', 2, { cardIds: ['KC', '8H'] }).act('go_alone', 2)
  const { container, unmount } = await open(alone())
  expect(container.querySelector('.top')).toHaveTextContent('Emma is alone')
  unmount()
  const { container: own } = await open(alone(), { id: 2, username: 'Emma' })
  expect(own.querySelector('.top')).toHaveTextContent('You are alone')
})

describe('the blind', () => {
  const blind = () => screen.queryByRole('group', { name: 'Blind' })

  test('lies face down in the middle until someone picks it up', async () => {
    await open()
    const cards = within(blind()).getAllByRole('img', { name: 'Hidden card' })
    expect(cards.map(card => card.dataset.card)).toEqual(['HIDDEN', 'HIDDEN'])
    game.act('pass', 1)
    await poll()
    expect(blind()).toBeInTheDocument()
    game.act('pick', 2)
    await poll()
    expect(blind()).toBeNull()
  })

  test('is face down even for an admin in a test game, who can see every hand', async () => {
    await open({ settings: { is_test_mode: true } }, { id: 1, username: 'Andy', is_admin: 1 })
    expect(within(blind()).getAllByRole('img', { name: 'Hidden card' })).toHaveLength(2)
  })
})

describe('decisions', () => {
  test('burying uses the hand: two cards are lifted and named on the button', async () => {
    await open()
    await press('Pick')
    expect(status()).toBe('Tap 2 cards to bury')
    await press('10 of spades')
    await press('King of spades')
    await press(/^Bury 10♠.? and K♠.?$/)
    expect(sent('bury')[0][2]).toEqual({ cardIds: ['10S', 'KS'] })
    expect(status()).toBe('Call your partner')
    await press('Call Ace of clubs')
    expect(game.state.calledSuit).toBe('C')
    expect(screen.getByText('Called:')).toHaveTextContent(/A♣/)
  })

  test('the under card is chosen from the hand, then waits face down at the end of it', async () => {
    const { container } = await open(new FakeGame({ deal: UNDER_DEAL }).act('pick', 1).act('bury', 1, { cardIds: ['10S', 'KS'] }))
    await press('Call Ace of clubs Under')
    expect(status()).toBe('Place an under card for A♣ Under')
    await press('9 of diamonds')
    await press('Confirm')
    expect(sent('call_ace_under')[0][2]).toEqual({ suit: 'C', underCardId: '9D' })
    expect([...container.querySelectorAll('.hand > *')].map(el => el.dataset.card).at(-1)).toBe('UNDER_CARD')
    await press('Under card')
    await press('Under card')
    expect(sent('play_card')[0][2]).toMatchObject({ cardId: 'UNDER_CARD' })
  })

  test('a picker who leads the first trick can recrack, or simply play', async () => {
    await open(calledClubs().act('crack', 2))
    expect(button('Recrack (×4)')).toBeEnabled()
    expect(button('Ace of diamonds')).not.toHaveAttribute('aria-disabled')
    await press('Recrack (×4)')
    expect(game.state.crackState).toBe('recracked')
    expect(button(/Stakes ×4/)).toBeInTheDocument()
  })

  test('the bot suggestion marks one card, in words', async () => {
    localStorage.setItem('sheepshead:showBotSuggestion', 'true')
    await open(calledClubs())
    expect(screen.getAllByText('Suggested')).toHaveLength(1)
  })

  test.each([
    ['pick or pass', () => new FakeGame({ deal: PICK_DEAL }), 'SuggestedPass'],
    ['the call', () => new FakeGame({ deal: PICK_DEAL }).act('pick', 1).act('bury', 1, { cardIds: ['10S', 'KS'] }), 'SuggestedA♣'],
  ])('the bot suggestion marks a button, too: %s', async (_, start, expected) => {
    localStorage.setItem('sheepshead:showBotSuggestion', 'true')
    await open(start())
    const suggested = () => screen.getAllByText('Suggested').map(mark => mark.closest('button').textContent.replace(/\uFE0E/g, ''))
    expect(suggested()).toHaveLength(1)
    expect(suggested()[0]).toContain(expected)
  })
})

describe('the end of a hand', () => {
  async function finishHand() {
    await open(calledClubs().stepUntil(g => g.state.tricks.length === 5))
    game.stepUntil(g => g.lastHand === 1)
    await poll()
    await wait(1700)
  }

  test('the result panel waits for the player and shows each score change', async () => {
    await finishHand()
    expect(screen.getByRole('heading', { name: / won with \d+ points$/ })).toBeInTheDocument()
    for (const name of ['You', 'Emma', 'Oliver', 'Sam', 'Kim']) expect(screen.getByTestId(`change-${name}`)).toHaveTextContent(/[+-]?\d+/)
    await wait(30_000)
    expect(screen.getByRole('heading', { name: / won with / })).toBeInTheDocument()
    await press(/^Next hand/)
    expect(screen.queryByRole('heading', { name: / won with / })).toBeNull()
  })

  test('its button says when it is this player\'s turn', async () => {
    await finishHand()
    expect(button('Next hand')).toBeInTheDocument()
    while (game.actor !== '1') game.act('pass', game.actor)
    await poll()
    expect(button('Next hand: your turn')).toBeInTheDocument()
  })

  test('no bot card is played while it is open', async () => {
    await open(calledClubs({ players: { 1: { is_bot: 1, bot_type: 'play' }, 2: { is_bot: 1, bot_type: 'play' }, 3: { is_bot: 1, bot_type: 'play' }, 4: { is_bot: 1, bot_type: 'play' } } }).stepUntil(g => g.state.tricks.length === 5))
    game.alwaysPicks = 2
    game.stepUntil(g => g.lastHand === 1)
    game.stepUntil(g => g.state.phase === 'playing' && g.actor !== '1')
    await poll()
    await wait(1700)
    api.games.action.mockClear()
    await wait(20_000)
    expect(sent('bot_play')).toHaveLength(0)
    await press(/^Next hand/)
    await wait(5000)
    expect(sent('bot_play').length).toBeGreaterThan(0)
  })

  test('is shown before a misdeal, when the next hand is one', async () => {
    await open(calledClubs().stepUntil(g => g.state.tricks.length === 5))
    game.nextDeal = { blind: '10D KD', hands: ['QC QS QH QD JC JS', '7C 8C 9C 7S 8S 9S', 'JH JD AD 9D 8D 7D', 'AC 10C KC AS 10S KS', 'AH 10H KH 9H 8H 7H'] }
    game.stepUntil(g => g.lastHand === 1)
    await poll()
    await wait(1700)
    expect(screen.getByRole('heading', { name: / won with / })).toBeInTheDocument()
    await press(/^Next hand/)
    expect(screen.getByRole('heading', { name: /^Misdeal: Emma/ })).toBeInTheDocument()
    expect(button('Deal again')).toBeEnabled()
  })

  test('while it is open on your turn, the status line speaks to you', async () => {
    await finishHand()
    while (game.actor !== '1') game.act('pass', game.actor)
    await poll()
    expect(status()).toBe('Pick the blind?')
  })

  test('the whole hand opens over the table', async () => {
    await finishHand()
    await press('See the whole hand')
    expect(screen.getByRole('dialog', { name: 'Hand 1 Recap' })).toBeInTheDocument()
    expect(nav).not.toHaveBeenCalled()
  })

  test("a Schwanzer lists everyone's points, highest first", async () => {
    await open({ settings: { no_pick_variant: 'schwanzers' } })
    for (let i = 0; i < 5; i++) game.act('pass', game.actor)
    await poll()
    expect(screen.getByRole('heading', { name: /loses? the Schwanzer with \d+ points/ })).toBeInTheDocument()
    expect(screen.getByText('Everyone passed')).toBeInTheDocument()
    const points = screen.getAllByTestId(/^schwanzer-/).map(el => Number(el.textContent.match(/(\d+)$/)[1]))
    expect(points).toHaveLength(5)
    expect(points).toEqual([...points].sort((a, b) => b - a))
  })

  test('a Doubler is announced over the old hand, and the new one waits for the player', async () => {
    const { container } = await open()
    game.nextDeal = { blind: '7D 8D', hands: ['7C 8C 9C 10C KC AC', 'QC QS QH QD JC JS', 'JH JD AD 9D 10D KD', '7S 8S 9S 10S KS AS', '7H 8H 9H 10H KH AH'] }
    const cards = () => [...container.querySelectorAll('.hand > *')].map(el => el.dataset.card)
    const old = cards()
    for (let i = 0; i < 5; i++) game.act('pass', game.actor)
    await poll()
    expect(screen.getByRole('heading', { name: 'Everyone passed' })).toBeInTheDocument()
    expect(screen.getByText('The next hand is a doubler: stakes ×2')).toBeInTheDocument()
    expect(cards()).toEqual(old)
    // The old hand has no turn left in it.
    expect(status()).toBe('')
    expect(container.querySelector('.plate.is-turn')).toBeNull()
    await press('Next hand')
    expect(cards()).not.toEqual(old)
    expect(status()).toBe("Emma's turn")
    expect(button(/Stakes ×2/)).toBeInTheDocument()
  })

  test('a Leaster is announced before anyone plays', async () => {
    await open({ settings: { no_pick_variant: 'leasters' } })
    for (let i = 0; i < 5; i++) game.act('pass', game.actor)
    await poll()
    expect(screen.getByRole('heading', { name: 'Everyone passed' })).toBeInTheDocument()
    expect(screen.getByText('Leaster: fewest points wins')).toBeInTheDocument()
    await press('Done')
    expect(screen.queryByRole('heading', { name: 'Everyone passed' })).toBeNull()
    expect(status()).toBe('Your lead')
  })
})

describe('the wait before a bot leads the first card', () => {
  const bot = { is_bot: 1, bot_type: 'play' }
  // Kim, a bot, leads. Andy picked.
  const kimLeads = () => new FakeGame({ deal: PICK_DEAL, dealerSeat: 3, players: { 4: bot } })
    .act('pass', 5).act('pick', 1).act('bury', 1, { cardIds: ['10S', 'KS'] }).act('call_ace', 1, { suit: 'C' })
  const openWaiting = (ms, options) => open(kimLeads().waitForFirstLead(ms, options))

  test('the card is asked for when the time is up', async () => {
    await openWaiting(8000)
    await wait(7000)
    expect(sent('bot_play')).toHaveLength(0)
    await wait(1500)
    expect(sent('bot_play')).toEqual([['7', 'bot_play', { hand_number: 1, tricks: 0, cards: 0 }]])
  })

  test('a longer time replaces the one it was waiting for', async () => {
    await openWaiting(8000)
    await wait(5000)
    game.waitForFirstLead(10000)
    await wait(4000)
    expect(sent('bot_play')).toHaveLength(0)
    await wait(6500)
    expect(sent('bot_play')).toHaveLength(1)
  })

  test('the card is asked for soon when the wait ends early', async () => {
    await openWaiting(30000)
    await wait(1000)
    game.firstLead = null
    await wait(3000)
    expect(sent('bot_play')).toHaveLength(1)
  })

  test('without a wait the bot leads after its usual pause', async () => {
    await open(kimLeads())
    await wait(600)
    expect(sent('bot_play')).toHaveLength(0)
    await wait(200)
    expect(sent('bot_play')).toHaveLength(1)
  })

  test('a refused card is asked for again', async () => {
    await open(kimLeads())
    api.games.action.mockRejectedValueOnce(new Error('It is too early for the first card.'))
    await wait(1000)
    expect(sent('bot_play')).toHaveLength(1)
    await wait(3000)
    expect(sent('bot_play')).toHaveLength(2)
  })

  test('no card is asked for before the server knows this player is at the table', async () => {
    const g = kimLeads().waitForFirstLead(0, { waitsForYou: true })
    const answer = { works: false }
    await open(g)
    const act = api.games.action.getMockImplementation()
    api.games.action.mockImplementation(async (...args) => {
      if (args[1] === 'at_table' && !answer.works) throw new Error('offline')
      return act(...args)
    })
    game.waitForFirstLead(0, { waitsForYou: true })
    await wait(6000)
    expect(sent('bot_play')).toHaveLength(0)
    answer.works = true
    await wait(8000)
    expect(sent('bot_play')).toHaveLength(0)
    await wait(5000)
    expect(sent('bot_play')).toHaveLength(1)
  })

  const shownStatus = () => screen.getByRole('status').querySelector('[aria-hidden]')?.textContent

  test('everyone sees the time run down, and go up when it does', async () => {
    await openWaiting(8000)
    expect(shownStatus()).toBe('Kim leads in 8 seconds')
    await wait(3000)
    expect(shownStatus()).toBe('Kim leads in 5 seconds')
    game.waitForFirstLead(10000)
    await wait(1000)
    expect(shownStatus()).toBe('Kim leads in 9 seconds')
  })

  test('a player who may crack sees how long they have', async () => {
    const g = new FakeGame({ deal: PICK_DEAL, dealerSeat: 0, players: { 1: bot } }).act('pick', 2).act('bury', 2, { cardIds: ['KC', '8H'] }).act('call_ace', 2, { suit: 'C' })
    await open(g.waitForFirstLead(8000))
    expect(button('Crack (×2)')).toBeEnabled()
    expect(screen.getByText('8 seconds left')).toBeInTheDocument()
    await wait(7000)
    expect(screen.getByText('1 second left')).toBeInTheDocument()
  })

  describe('when the time to crack is up', () => {
    const mayCrack = () => new FakeGame({ deal: PICK_DEAL, dealerSeat: 0, players: { 1: bot } })
      .act('pick', 2).act('bury', 2, { cardIds: ['KC', '8H'] }).act('call_ace', 2, { suit: 'C' })
    const crackButton = () => screen.queryByRole('button', { name: 'Crack (×2)' })
    // The server takes `ms` to answer, as a real one does.
    const answerActionsAfter = ms => {
      const act = api.games.action.getMockImplementation()
      api.games.action.mockImplementation(async (...args) => {
        await new Promise(done => setTimeout(done, ms))
        return act(...args)
      })
    }

    test('the button and the question go with the number, however slow the server is', async () => {
      await open(mayCrack().waitForFirstLead(3000))
      answerActionsAfter(3000)
      await wait(2900)
      expect(screen.getByText('1 second left')).toBeInTheDocument()
      expect(crackButton()).toBeInTheDocument()
      await wait(400)
      expect(game.state.currentTrick).toHaveLength(0)
      expect(screen.queryByText(/left$/)).toBeNull()
      expect(crackButton()).toBeNull()
      expect(status()).toBe("Emma's turn")
    })

    test('they come back if the time goes up', async () => {
      await open(mayCrack().waitForFirstLead(3000))
      answerActionsAfter(20000)
      await wait(3400)
      expect(crackButton()).toBeNull()
      game.waitForFirstLead(10000)
      await wait(1000)
      expect(crackButton()).toBeInTheDocument()
      expect(screen.getByText('10 seconds left')).toBeInTheDocument()
    })

    test('a player who arrives after that keeps the button while the server gives them time', async () => {
      await open(mayCrack().waitForFirstLead(5000))
      answerActionsAfter(1000)
      game.waitForFirstLead(0, { waitsForYou: true })
      await wait(2200)
      expect(crackButton()).toBeInTheDocument()
      await wait(1000)
      expect(screen.getByText('10 seconds left')).toBeInTheDocument()
    })

    test('the card is asked for on time, also when a poll just before moves the end a little', async () => {
      await open(mayCrack().waitForFirstLead(8500))
      await wait(7000)
      game.waitForFirstLead(1400)
      await wait(1200)
      expect(sent('bot_play')).toHaveLength(0)
      await wait(300)
      expect(sent('bot_play')).toHaveLength(1)
    })
  })

  describe('after a hand', () => {
    const leadsNext = { players: { 1: bot } }
    // The next hand is dealt, and Emma, a bot, has picked and called before Andy had a turn.
    async function endHand({ failures = 0 } = {}) {
      await open(calledClubs(leadsNext).stepUntil(g => g.state.tricks.length === 5))
      for (let i = 0; i < failures; i++) api.recap.getDigest.mockRejectedValueOnce(new Error('offline'))
      game.alwaysPicks = 2
      game.stepUntil(g => g.lastHand === 1)
      game.stepUntil(g => g.state.phase === 'playing')
      game.waitForFirstLead(30000, { waitsForYou: true })
      await poll()
    }

    test('the player is reported at the table once the summary is closed, and only once', async () => {
      await endHand()
      await wait(20_000)
      expect(screen.getByRole('heading', { name: / won with / })).toBeInTheDocument()
      expect(sent('at_table')).toHaveLength(0)
      await press(/^Next hand/)
      expect(sent('at_table')).toEqual([['7', 'at_table', { hand_number: 2 }]])
      await wait(6000)
      expect(sent('at_table')).toHaveLength(1)
    })

    test('not while the summary cannot be loaded yet', async () => {
      await endHand({ failures: 2 })
      await wait(1000)
      expect(screen.queryByRole('heading', { name: / won with / })).toBeNull()
      expect(sent('at_table')).toHaveLength(0)
      await wait(8000)
      expect(screen.getByRole('heading', { name: / won with / })).toBeInTheDocument()
      expect(sent('at_table')).toHaveLength(0)
      await press(/^Next hand/)
      expect(sent('at_table')).toHaveLength(1)
    })
  })
})

describe('the menu', () => {
  test('starts with the game, hand, and trick, to quote when something goes wrong', async () => {
    await open(calledClubs({ handNumber: 8 }).stepUntil(g => g.state.tricks.length === 1))
    await press('Menu')
    expect(screen.getByRole('dialog', { name: 'Menu' })).toHaveTextContent("Andy's game" + 'Game 7, hand 8, trick 2')
  })

  test('leaves out the trick before cards are played', async () => {
    await open({ handNumber: 8 })
    await press('Menu')
    expect(screen.getByText('Game 7, hand 8')).toBeInTheDocument()
  })

  test('has everything in order, and always a way back', async () => {
    await open({ players: { 1: { is_bot: 1, bot_type: 'play' } } })
    await press('Menu')
    const menu = screen.getByRole('dialog', { name: 'Menu' })
    const order = ['Game options', 'Scores', 'Hand history', 'Rules', 'Send feedback', 'My settings', 'Leave after this hand', 'Leave now', 'Admin']
    const text = menu.textContent
    const found = order.map(label => text.indexOf(label))
    expect(found.every(i => i >= 0)).toBe(true)
    expect(found).toEqual([...found].sort((a, b) => a - b))
    expect(within(menu).getByText('Emma (bot)')).toBeInTheDocument()
    await press('Back to the table')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  test('hand history lists this hand without card plays, then finished hands', async () => {
    await open(calledClubs().stepUntil(g => g.lastHand === 1))
    game.act('pass', game.actor)
    await poll()
    await press('Menu')
    await press('Hand history')
    const dialog = screen.getByRole('dialog', { name: 'Hand history' })
    expect(dialog).toHaveTextContent('Emma passed.')
    expect(dialog).not.toHaveTextContent('played')
    expect(dialog).not.toHaveTextContent('won the trick')
    await press(/^Hand 1: /)
    expect(screen.getByRole('dialog', { name: 'Hand 1 Recap' })).toBeInTheDocument()
  })

  test('the bot suggestion setting is kept on this device', async () => {
    await open()
    await press('Menu')
    await act(async () => { fireEvent.click(screen.getByLabelText(/Show Bot Suggestion/)) })
    expect(localStorage.getItem('sheepshead:showBotSuggestion')).toBe('true')
  })
})

describe('sending feedback', () => {
  const box = () => screen.getByLabelText('Found a problem, or have an idea?')
  const write = async message => { await act(async () => { fireEvent.change(box(), { target: { value: message } }) }) }
  const openForm = async () => { await press('Menu'); await press('Send feedback') }

  test('goes with the hand on the screen and the time since the form was opened', async () => {
    await open(calledClubs({ handNumber: 8 }))
    await openForm()
    await wait(30000)
    await write('The bots play too fast')
    await press('Send')
    expect(api.games.sendFeedback.mock.calls).toEqual([[7, {
      message: 'The bots play too fast', hand_number: 8, seconds_ago: 30,
      screen: `${window.innerWidth}x${window.innerHeight}`, build: 'abc1234',
    }]])
    expect(screen.getByText('Thank you! Your feedback was sent.')).toBeInTheDocument()
    await press('Back to the table')
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  test('an empty message cannot be sent', async () => {
    await open()
    await openForm()
    expect(button('Send')).toBeDisabled()
    await write('   ')
    expect(button('Send')).toBeDisabled()
  })

  test('a message that is not sent yet is still there after the form was closed', async () => {
    await open()
    await openForm()
    await write('Half a thou')
    await press('Back to the table')
    await openForm()
    expect(box()).toHaveValue('Half a thou')
  })

  test('a refused message stays, with the reason, and can be sent again', async () => {
    await open()
    await openForm()
    await write('One more thing')
    api.games.sendFeedback.mockRejectedValueOnce(new Error('You have sent 10 messages today. Please try again tomorrow.'))
    await press('Send')
    expect(screen.getByRole('alert')).toHaveTextContent('You have sent 10 messages today. Please try again tomorrow.')
    expect(box()).toHaveValue('One more thing')
    await press('Send')
    expect(screen.getByText('Thank you! Your feedback was sent.')).toBeInTheDocument()
  })
})

describe('someone is missing', () => {
  test('a player a bot covers sees so, cannot act, and can take the seat back', async () => {
    await open(calledClubs({ players: { 0: { stand_in: 'replaced' } } }))
    expect(status()).toBe('A bot is playing for you')
    expect(screen.queryByRole('button', { name: 'Ace of diamonds' })).toBeNull()
    expect(screen.getByRole('img', { name: 'Ace of diamonds' })).toBeInTheDocument()
    await press('Take my seat back')
    expect(sent('take_seat_back')).toHaveLength(1)
  })

  test('taking the seat back stays possible after it failed once', async () => {
    await open(calledClubs({ players: { 0: { stand_in: 'replaced' } } }))
    api.games.action.mockRejectedValueOnce(new Error('The game changed. Please try again.'))
    await press('Take my seat back')
    expect(status()).toBe('The game changed. Please try again.')
    expect(button('Take my seat back')).toBeEnabled()
  })

  test('an absent player is marked Away, with the Replace button at their seat', async () => {
    const g = calledClubs({ players: { 1: { can_be_replaced: true } } })
    await open(g.act('play_card', 1, { cardId: 'AD' }))
    expect(within(seat('Emma')).getByText('Away')).toBeInTheDocument()
    await press(within(seat('Emma')).getByRole('button', { name: 'Replace Emma with bot' }))
    expect(sent('replace_with_bot')[0][2]).toEqual({ user_id: 2 })
  })
})

describe('watching', () => {
  const watcher = { id: 99, username: 'Pat' }

  test('all five seats, seat 0 at the bottom, no hand and no controls', async () => {
    const { container } = await open(calledClubs().act('play_card', 1, { cardId: 'AD' }), watcher)
    expect(screen.getAllByRole('group').map(s => s.getAttribute('aria-label'))).toEqual(['Andy', 'Emma', 'Oliver', 'Sam', 'Kim'])
    expect(screen.getByText('You are watching')).toBeInTheDocument()
    expect(container.querySelector('.hand')).toBeNull()
    expect(status()).toBe("Emma's turn")
    await press('Menu')
    for (const name of ['Leave now', 'Leave after this hand', 'End game', 'My settings']) expect(screen.queryByText(name)).toBeNull()
    await press('Back to the table')
    await press('Back to lobby')
    expect(nav).toHaveBeenCalledWith('/lobby')
  })

  test('someone who chose Leave now and comes back gets the same view, without their cards', async () => {
    const { container } = await open(calledClubs({ players: { 0: { stand_in: 'left' } } }))
    expect(screen.getByText('You are watching')).toBeInTheDocument()
    expect(container.querySelector('.hand')).toBeNull()
    expect(screen.queryByRole('img', { name: 'Queen of clubs' })).toBeNull()
  })

  test('the result panel appears for them too', async () => {
    await open(calledClubs().stepUntil(g => g.state.tricks.length === 5), watcher)
    game.stepUntil(g => g.lastHand === 1)
    await poll()
    await wait(1700)
    expect(screen.getByRole('heading', { name: / won with / })).toBeInTheDocument()
  })

  test('when the game pauses they are told, with a way back', async () => {
    await open(calledClubs().stepUntil(g => g.state.tricks.length === 5), watcher)
    game.pauseAfterHand = true
    game.stepUntil(g => g.lastHand === 1)
    await poll()
    await wait(1700)
    expect(screen.getByText('Hand 1 Recap')).toBeInTheDocument()
    expect(screen.getByText('The game is paused until all five seats are taken')).toBeInTheDocument()
    await press('Back to lobby')
    expect(nav).toHaveBeenCalledWith('/lobby')
  })
})

describe('when something goes wrong', () => {
  test('a lost connection keeps the table and recovers by itself', async () => {
    await open(calledClubs())
    api.games.get.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await poll()
    expect(status()).toBe('Connection lost. Trying again')
    expect(seat('Emma')).toBeInTheDocument()
    await poll()
    expect(status()).toBe('Your lead')
  })

  test("a bot's card that fails to send is asked for again, so the game never stalls", async () => {
    await open(calledClubs({ players: { 1: { is_bot: 1, bot_type: 'play' } } }).act('play_card', 1, { cardId: 'AD' }))
    api.games.action.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await wait(700)
    expect(sent('bot_play')).toHaveLength(1)
    expect(game.actor).toBe('2')
    await wait(3000)
    expect(sent('bot_play')).toHaveLength(2)
    expect(game.actor).toBe('3')
  })

  test('tapping the last card before it plays itself sends it once, with no error', async () => {
    const g = calledClubs()
    await open(g.stepUntil(x => x.state.tricks.length === 5 && x.actor === '1' && x.state.currentTrick.length < 4))
    await wait(100)
    const last = document.querySelector('.hand button')
    await press(last)
    await press(document.querySelector('.hand button'))
    await wait(1000)
    expect(sent('play_card')).toHaveLength(1)
    expect(status()).not.toMatch(/Not your turn/)
  })

  test('the last card is sent again if the first try fails', async () => {
    const g = calledClubs()
    await open(g.stepUntil(x => x.state.tricks.length === 5 && x.actor === '1'))
    api.games.action.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await wait(500)
    expect(sent('play_card')).toHaveLength(1)
    await wait(3000)
    expect(sent('play_card').length).toBeGreaterThan(1)
  })

  test('a game that does not exist says so', async () => {
    api.games.get.mockRejectedValue(Object.assign(new Error('Game not found.'), { status: 404 }))
    render(<GamePage gameId="7" user={{ id: 1, username: 'Andy' }} onNavigate={nav} />)
    await act(async () => {})
    expect(screen.getByText('Game not found')).toBeInTheDocument()
    await press('Back to lobby')
    expect(nav).toHaveBeenCalledWith('/lobby')
  })

  test('a failed menu action shows in the status line, not in place of the table', async () => {
    await open(calledClubs())
    api.games.action.mockRejectedValueOnce(new Error('Try that later.'))
    await press('Menu')
    await press('Leave after this hand')
    await press('Back to the table')
    expect(status()).toBe('Try that later.')
    expect(seat('Emma')).toBeInTheDocument()
  })
})

describe('test mode', () => {
  const admin = { id: 1, username: 'Andy', is_admin: 1 }
  const testGame = () => calledClubs({ settings: { is_test_mode: true } })

  test('the admin plays for whoever has the turn', async () => {
    await open(testGame().act('play_card', 1, { cardId: 'AD' }), admin)
    expect(status()).toBe('Acting for Emma')
    await press('Queen of spades')
    await press('Queen of spades')
    expect(sent('play_card')).toEqual([['7', 'play_card', { cardId: 'QS', hand_number: 1, tricks: 0, cards: 1 }, '2']])
  })

  test('a card or a whole trick can be undone, and every hand is listed', async () => {
    await open(testGame().act('play_card', 1, { cardId: 'AD' }), admin)
    await press('Menu')
    const menu = screen.getByRole('dialog')
    expect(within(menu).getByText('All hands')).toBeInTheDocument()
    await press(within(menu).getByRole('button', { name: 'Undo card' }))
    expect(sent('rewind_play')).toHaveLength(1)
    await press(within(menu).getByRole('button', { name: 'Undo trick' }))
    expect(sent('rewind_trick')).toHaveLength(1)
  })

  test('the admin can crack for an opponent from that seat', async () => {
    await open(testGame(), admin)
    await press(within(seat('Emma')).getByRole('button', { name: 'Crack (×2)' }))
    expect(sent('crack')[0][3]).toBe('2')
  })

  test('nobody else sees the test controls', async () => {
    await open(testGame())
    await press('Menu')
    expect(screen.queryByText('Undo card')).toBeNull()
  })
})

describe('polling a game where nothing happens', () => {
  const pollsIn = async ms => {
    const before = api.games.get.mock.calls.length
    await wait(ms)
    return api.games.get.mock.calls.length - before
  }
  const FOUR_MINUTES = 240000

  test('slows down on the viewer\'s own turn', async () => {
    await open()
    expect(game.actor).toBe('1')
    await act(() => vi.advanceTimersByTimeAsync(FOUR_MINUTES))
    expect(await pollsIn(10000)).toBe(1)
  })
})
