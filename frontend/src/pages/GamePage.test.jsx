import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, act, within } from '@testing-library/react'

vi.mock('../lib/api.js', () => ({
  api: { games: { get: vi.fn(), action: vi.fn(), end: vi.fn(), makeAdmin: vi.fn(), leave: vi.fn(), updateSettings: vi.fn() }, recap: { getDigest: vi.fn(), listHands: vi.fn() } },
}))
vi.mock('../hooks/useGameState.js', () => ({ useGameState: vi.fn() }))

import GamePage from './GamePage.jsx'
import { api } from '../lib/api.js'
import { useGameState } from '../hooks/useGameState.js'
import { getPlayerView } from '@shared/gameEngine.js'

const click = async (name, within_ = screen) => { await act(async () => { fireEvent.click(within_.getByRole('button', { name })) }) }
// Playing a card takes two taps: one to lift it, one to play it.
const playUnderCard = async () => { await click('Under card'); await click('Under card') }
const openMenu = () => click('Menu')
const openAdmin = async () => { await openMenu(); await click('Admin') }
const optionValue = name => screen.getAllByText(name)[0].closest('.option-row').querySelector('b').textContent

const c = (rank, suit) => ({ id: `${rank}${suit}`, rank, suit })

// Last trick of the example hand in issue #226. User 5 (the picker) has only the
// under card left, and a suit other than the called suit was led.
function stuckGame() {
  const state = {
    phase: 'playing',
    handNumber: 1,
    pickOrder: ['1', '2', '3', '4', '5'],
    pickIndex: 4,
    currentLeader: '2',
    picker: '5',
    partner: '3',
    partnerRevealed: false,
    goingAlone: false,
    calledSuit: 'C',
    calledAce: { aceId: 'AC', suit: 'C', under: true },
    calledTen: null,
    calledKing: null,
    pickerForcedPlays: [],
    underCard: { id: '7D', suit: 'D', rank: '7', ownerId: '5', played: false },
    hands: { 1: [c('8', 'H')], 2: [], 3: [], 4: [], 5: [] },
    currentTrick: [
      { userId: '2', card: c('7', 'H') },
      { userId: '3', card: c('A', 'C') },
      { userId: '4', card: c('9', 'S') },
    ],
    tricks: ['5', '5', '2', '5', '2'].map(winner => ({ leader: winner, plays: [], winner })),
    lastTrick: [],
    blind: [],
    buried: [],
    blitzes: [],
    log: [],
    crackState: null,
    doublerMultiplier: 1,
    handCrackMultiplier: 1,
  }
  return {
    id: 7,
    status: 'active',
    settings: { is_test_mode: false },
    players: [1, 2, 3, 4, 5].map(id => ({ user_id: id, username: `Player ${id}`, seat: id - 1 })),
    state: getPlayerView(state, '5'),
  }
}

describe('GamePage: the under card is the picker\'s only card left', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    api.games.action.mockReset().mockResolvedValue({})
    useGameState.mockReturnValue({ game: stuckGame(), error: null, refresh: vi.fn().mockResolvedValue() })
  })
  afterEach(() => { vi.useRealTimers() })

  const { state } = stuckGame()
  const underCard = { cardId: 'UNDER_CARD', hand_number: state.handNumber, tricks: state.tricks.length, cards: state.currentTrick.length }
  const renderPage = () => render(<GamePage gameId={7} user={{ id: 5, username: 'Player 5' }} onNavigate={() => {}} />)

  test('auto-plays it for a human picker', async () => {
    renderPage()
    expect(api.games.action).not.toHaveBeenCalled()
    await act(() => vi.advanceTimersByTimeAsync(500))
    expect(api.games.action).toHaveBeenCalledWith(7, 'play_card', underCard, null)
  })

  test('tapping it twice plays it', async () => {
    renderPage()
    await playUnderCard()
    expect(api.games.action).toHaveBeenCalledWith(7, 'play_card', underCard, null)
  })

  test('a second click while the first play is being sent is ignored', async () => {
    let finish
    api.games.action.mockReturnValue(new Promise(resolve => { finish = resolve }))
    renderPage()
    await playUnderCard()
    await playUnderCard()
    expect(api.games.action).toHaveBeenCalledTimes(1)
    await act(async () => { finish({}) })
  })

  test('a rejected play refreshes and shows the reason', async () => {
    const refresh = vi.fn().mockResolvedValue()
    useGameState.mockReturnValue({ game: stuckGame(), error: null, refresh })
    api.games.action.mockRejectedValue(new Error('Not your turn.'))
    renderPage()
    await playUnderCard()
    expect(refresh).toHaveBeenCalled()
    expect(screen.getByRole('status').textContent).toBe('Not your turn.')
  })
})

// ── Leave, replace, admin, and end controls ───────────────────────────────────
describe('GamePage: leave, replace, admin, and end controls', () => {
  const nav = vi.fn()
  const renderAs = (game, userId = 5, isAdmin = false) => {
    useGameState.mockReturnValue({ game, error: null, refresh: vi.fn().mockResolvedValue() })
    return render(<GamePage gameId={7} user={{ id: userId, username: `Player ${userId}`, is_admin: isAdmin }} onNavigate={nav} />)
  }
  // Player 1 leads, so the viewer (5) has no auto-play and no bot trigger fires.
  const gameWith = (patch = {}, playerPatch = {}) => {
    const g = stuckGame()
    g.state = { ...g.state, currentTrick: [] }
    g.players = g.players.map(p => ({ stand_in: null, leave_after_hand: false, can_be_replaced: false, is_bot: false, ...p, ...(playerPatch[p.user_id] ?? {}) }))
    return { ...g, is_admin: false, admin_user_id: 1, ...patch }
  }

  beforeEach(() => {
    vi.useFakeTimers()
    nav.mockReset()
    api.games.action.mockReset().mockResolvedValue({})
    api.games.end.mockReset().mockResolvedValue({})
    api.games.makeAdmin.mockReset().mockResolvedValue({})
  })
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

  test('shows the johnny setting from the game', () => {
    renderAs(gameWith({ settings: { is_test_mode: false, johnny_blitz: true } }))
    expect(optionValue('Johnny Blitz')).toBe('On')
  })

  test('shows the misdeal and Brent rule settings from the game', () => {
    renderAs(gameWith({ settings: { is_test_mode: false, misdeal: false } }))
    expect(optionValue('Misdeal')).toBe('Off')
    expect(optionValue('Brent rule')).toBe('On')
  })

  test('Leave now asks with the exact copy and sends leave_now on yes', async () => {
    renderAs(gameWith())
    await openMenu()
    await click('Leave now')
    const question = screen.getByRole('alertdialog', { name: 'Leave now? A bot will finish this hand for you, and its result counts toward your score.' })
    expect(api.games.action).not.toHaveBeenCalled()
    await click('Leave now', within(question))
    expect(api.games.action).toHaveBeenCalledWith(7, 'leave_now', {}, null)
    expect(nav).toHaveBeenCalledWith('/lobby')
  })

  test('Leave now says the game ends when no other human is playing', async () => {
    renderAs(gameWith({}, { 1: { is_bot: true }, 2: { is_bot: true }, 3: { is_bot: true }, 4: { stand_in: 'left' } }))
    await openMenu()
    await click('Leave now')
    const question = screen.getByRole('alertdialog', { name: "Leave now? You're the last player, so the game will end and this hand won't count." })
    await click('Cancel', within(question))
    expect(api.games.action).not.toHaveBeenCalled()
  })

  test('the leave after this hand toggle sends the new value', async () => {
    renderAs(gameWith())
    await openMenu()
    await click('Leave after this hand')
    expect(api.games.action).toHaveBeenCalledWith(7, 'leave_after_hand', { on: true }, null)
  })

  test('the toggle reads Stay after this hand when on', async () => {
    renderAs(gameWith({}, { 5: { leave_after_hand: true } }))
    await openMenu()
    await click('Stay after this hand')
    expect(api.games.action).toHaveBeenCalledWith(7, 'leave_after_hand', { on: false }, null)
  })

  test('Replace button appears only for replaceable players', async () => {
    renderAs(gameWith({}, { 2: { can_be_replaced: true } }))
    expect(screen.getAllByText(/^Replace .* with bot$/)).toHaveLength(1)
    await click('Replace Player 2 with bot')
    expect(api.games.action).toHaveBeenCalledWith(7, 'replace_with_bot', { user_id: 2 }, null)
  })

  test('a replaced viewer sees Take my seat back', async () => {
    renderAs(gameWith({}, { 5: { stand_in: 'replaced' } }))
    expect(screen.getByRole('status').textContent).toBe('A bot is playing for you')
    await click('Take my seat back')
    expect(api.games.action).toHaveBeenCalledWith(7, 'take_seat_back', {}, null)
  })

  test('a viewer who left is watching', () => {
    renderAs(gameWith({}, { 5: { stand_in: 'left' } }))
    expect(screen.getByText('You are watching')).toBeTruthy()
  })

  test('the bot-play trigger runs for a stand-in seat', async () => {
    const g = gameWith({}, { 2: { stand_in: 'left' } })
    renderAs(g)
    await act(() => vi.advanceTimersByTimeAsync(700))
    expect(api.games.action).toHaveBeenCalledWith(7, 'bot_play', { hand_number: g.state.handNumber, tricks: g.state.tricks.length, cards: g.state.currentTrick.length })
  })

  test('Game Over shows the new text and every player passed in, including ones with no seat', () => {
    const g = gameWith({ status: 'complete' })
    g.players = [...g.players, { user_id: 9, username: 'Departed Dan', seat: null, score: 3 }]
    renderAs(g)
    expect(screen.getByText('This game has ended')).toBeTruthy()
    expect(screen.getByText('Departed Dan')).toBeTruthy()
  })

  test('End game on a waiting game confirms without the hand-count note', async () => {
    renderAs(gameWith({ is_admin: true, admin_user_id: 5, status: 'waiting' }))
    await click('End game')
    expect(screen.getByRole('alertdialog', { name: 'End this game for everyone?' })).toBeTruthy()
  })

  test('only the admin sees Make admin and End game', async () => {
    const { unmount } = renderAs(gameWith({ is_admin: true, admin_user_id: 5 }))
    await openMenu()
    expect(screen.queryByText(/^Make admin/)).toBeNull()
    expect(screen.queryByText('End game')).toBeNull()
    await click('Admin')
    expect(screen.getAllByText(/^Make admin/).length).toBeGreaterThan(0)
    await click('End game')
    await click('End game', within(screen.getByRole('alertdialog', { name: "End this game for everyone? The current hand won't count." })))
    expect(api.games.end).toHaveBeenCalledWith(7)
    unmount()
    renderAs(gameWith())
    await openMenu()
    expect(screen.queryByRole('button', { name: 'Admin' })).toBeNull()
    expect(screen.queryByText(/^Make admin/)).toBeNull()
    expect(screen.queryByText('End game')).toBeNull()
  })

  test('the admin can make another human the admin', async () => {
    renderAs(gameWith({ is_admin: true, admin_user_id: 5 }))
    await openAdmin()
    await click('Make admin (Player 1)')
    expect(api.games.makeAdmin).toHaveBeenCalledWith(7, 1)
  })

  test('the admin toggles a bot seat with user_id', async () => {
    renderAs(gameWith({ is_admin: true, admin_user_id: 5 }, { 3: { is_bot: true } }))
    await openAdmin()
    await click('Remove after this hand (Player 3)')
    expect(api.games.action).toHaveBeenCalledWith(7, 'leave_after_hand', { on: true, user_id: 3 }, null)
  })

  test('a stand-in viewer on their turn cannot play a card', async () => {
    const g = stuckGame()
    g.players = g.players.map(p => ({ ...p, stand_in: p.user_id === 5 ? 'replaced' : null }))
    renderAs(g)
    expect(screen.queryByRole('button', { name: 'Under card' })).toBeNull()
    await act(async () => { fireEvent.click(screen.getByRole('img', { name: 'Under card' })) })
    expect(api.games.action.mock.calls.filter(call => call[1] === 'play_card')).toHaveLength(0)
  })

  test('a stand-in viewer sees no pick controls on their turn', () => {
    const g = gameWith({}, { 5: { stand_in: 'left' } })
    g.state = { ...g.state, phase: 'picking', pickIndex: 4, pickOrder: ['1', '2', '3', '4', '5'] }
    renderAs(g)
    expect(screen.queryByText('Pick')).toBeNull()
    expect(screen.queryByText('Pass')).toBeNull()
  })

  test('the admin sees End game in a waiting game', () => {
    const g = gameWith({ status: 'waiting', is_admin: true, admin_user_id: 5 })
    renderAs(g)
    expect(screen.getByText('End game')).toBeTruthy()
  })
  test('a waiting game with the viewer unseated says so and offers the lobby', () => {
    const g = gameWith({ status: 'waiting' })
    g.players = g.players.filter(p => p.user_id !== 5)
    renderAs(g)
    expect(nav).not.toHaveBeenCalled()
    expect(screen.getByText('You are not in this game')).toBeTruthy()
    fireEvent.click(screen.getByText('Back to lobby'))
    expect(nav).toHaveBeenCalledWith('/lobby')
  })

  test('a waiting game with the viewer seated shows the waiting screen', () => {
    renderAs(gameWith({ status: 'waiting' }))
    expect(nav).not.toHaveBeenCalled()
    expect(screen.getByText(/Waiting for players/)).toBeTruthy()
  })

  test('a viewer who left gets the spectator view: no hand, no leave controls', async () => {
    renderAs(gameWith({}, { 5: { stand_in: 'left' } }))
    await openMenu()
    expect(screen.queryByLabelText('Under card')).toBeNull()
    expect(screen.queryByText('Leave now')).toBeNull()
    expect(screen.queryByText('Leave after this hand')).toBeNull()
    expect(screen.queryByText('Stay after this hand')).toBeNull()
    expect(screen.queryByText('Take my seat back')).toBeNull()
  })

  test('a replaced viewer still sees their seat', () => {
    renderAs(gameWith({}, { 5: { stand_in: 'replaced' } }))
    expect(screen.getByRole('img', { name: 'Under card' })).toBeTruthy()
    expect(screen.getByText('Take my seat back')).toBeTruthy()
  })
})

// ── Recap of the hand that just ended ─────────────────────────────────────────
describe('GamePage: recap after someone leaves', () => {
  const nav = vi.fn()
  const page = () => <GamePage gameId="7" user={{ id: 5, username: 'Player 5' }} onNavigate={nav} />
  const show = (game) => useGameState.mockReturnValue({ game, error: null, refresh: vi.fn().mockResolvedValue() })
  const seated = (patch = {}, myPatch = {}) => {
    const g = stuckGame()
    g.state = { ...g.state, currentTrick: [] }
    g.players = g.players.map(p => {
      const base = { stand_in: null, leave_after_hand: false, is_bot: false, score: 0, ...p }
      if (p.user_id === 5) return { ...base, ...myPatch }
      return base
    })
    return { ...g, last_hand_number: 2, ...patch }
  }
  const withoutMe = (patch) => {
    const g = seated(patch)
    return { ...g, players: g.players.filter(p => p.user_id !== 5) }
  }
  const digest = {
    gameId: 7, handNumber: 3, variant: 'normal', callMode: 'ace', completedAt: null,
    players: [1, 2, 3, 4, 5].map(id => ({ userId: String(id), username: `Player ${id}`, seat: id - 1, isBot: false })),
    dealt: {}, blind: ['AC', '7D'], picker: { userId: '1' }, partner: null, calledCard: null, pickerBuried: ['10H', 'KS'],
    tricks: [{ trickNumber: 1, leaderUserId: '1', winnerUserId: '1', cardPoints: 11, plays: [{ userId: '1', card: 'AS', seq: 5 }] }],
    scores: [{ userId: '1', cardPoints: 70, scoreDelta: 2 }],
  }
  const settle = () => act(async () => {})

  beforeEach(() => {
    nav.mockReset()
    api.recap.getDigest.mockReset().mockResolvedValue(digest)
  })
  afterEach(() => { vi.restoreAllMocks() })

  async function leaveAfterHand(next, myPatch = { leave_after_hand: true }) {
    show(seated({}, myPatch))
    const view = render(page())
    show(next)
    view.rerender(page())
    await settle()
    return view
  }

  test('a player who leaves after the hand sees the recap until they go to the lobby', async () => {
    await leaveAfterHand(withoutMe({ status: 'waiting', state: null, last_hand_number: 3 }))
    expect(screen.getByText('You left the game')).toBeTruthy()
    expect(screen.getByText('Hand 3 Recap')).toBeTruthy()
    expect(api.recap.getDigest).toHaveBeenCalledWith(7, 3)
    expect(nav).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText('Back to lobby'))
    expect(nav).toHaveBeenCalledWith('/lobby')
  })

  test('the recap stays on their last hand when the game moves on or ends', async () => {
    const view = await leaveAfterHand(withoutMe({ status: 'waiting', state: null, last_hand_number: 3 }))
    show(withoutMe({ last_hand_number: 4 }))
    view.rerender(page())
    await settle()
    const ended = seated({ status: 'complete', state: null, last_hand_number: 4 }, { seat: null })
    show(ended)
    view.rerender(page())
    await settle()
    expect(screen.getByText('You left the game')).toBeTruthy()
    expect(screen.queryByText('Game Over')).toBeNull()
    expect(screen.getByText('Hand 3 Recap')).toBeTruthy()
  })

  test('the recap still shows when the seat was refilled before the next poll', async () => {
    await leaveAfterHand(withoutMe({ last_hand_number: 3 }))
    expect(screen.getByText('You left the game')).toBeTruthy()
    expect(screen.getByText('Hand 3 Recap')).toBeTruthy()
  })

  test('a replaced player whose seat opens sees the recap with their own heading', async () => {
    await leaveAfterHand(withoutMe({ status: 'waiting', state: null, last_hand_number: 3 }), { stand_in: 'replaced' })
    expect(screen.getByText('A bot took your seat')).toBeTruthy()
    expect(screen.getByText('Hand 3 Recap')).toBeTruthy()
  })

  test('a player who chose Leave now and is watching is told the game paused', async () => {
    await leaveAfterHand(withoutMe({ status: 'waiting', state: null, last_hand_number: 3 }), { stand_in: 'left' })
    expect(screen.getByText('The game is paused until all five seats are taken')).toBeTruthy()
    expect(screen.queryByText('You left the game')).toBeNull()
  })

  test('opening a paused game without a seat says so', async () => {
    show(withoutMe({ status: 'waiting', state: null, last_hand_number: 3 }))
    render(page())
    await settle()
    expect(screen.getByText('The game is paused until all five seats are taken')).toBeTruthy()
    expect(nav).not.toHaveBeenCalled()
  })

  test('players who stay can open the last hand from the waiting screen', async () => {
    show(seated({ status: 'waiting', state: null, last_hand_number: 3 }))
    render(page())
    await settle()
    expect(screen.getByText(/Waiting for players/)).toBeTruthy()
    await click('Last hand')
    expect(screen.getByRole('dialog', { name: 'Hand 3 Recap' })).toBeTruthy()
  })

  test('a new game waiting for players has no recap', async () => {
    show(seated({ status: 'waiting', state: null, last_hand_number: null }))
    render(page())
    await settle()
    expect(api.recap.getDigest).not.toHaveBeenCalled()
    expect(screen.queryByText('Last hand')).toBeNull()
  })

  test('the last human to leave sees Game Over with the recap', async () => {
    await leaveAfterHand(seated({ status: 'complete', state: null, last_hand_number: 3 }, { seat: null }))
    expect(screen.getByText('Game Over')).toBeTruthy()
    expect(screen.getByText('Hand 3 Recap')).toBeTruthy()
  })

  test('a recap card opens the replay over the page, so the player stays in the game', async () => {
    api.recap.getActions = vi.fn().mockResolvedValue({ actions: [] })
    show(seated({ status: 'waiting', state: null, last_hand_number: 3 }))
    render(page())
    await settle()
    await click('Last hand')
    await click(/Ace of spades/)
    expect(api.recap.getActions).toHaveBeenCalledWith(7, 3)
    expect(screen.getByRole('dialog', { name: /Hand 3/ })).toBeTruthy()
    expect(nav).not.toHaveBeenCalled()
  })
})

// ── Settings summary ──────────────────────────────────────────────────────────
describe('GamePage: settings summary', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    api.games.action.mockReset().mockResolvedValue({})
  })
  afterEach(() => { vi.useRealTimers() })

  test('shows the values from the settings PATCH response of the options panel', async () => {
    const game = { ...stuckGame(), is_admin: true, admin_user_id: 5 }
    useGameState.mockReturnValue({ game, error: null, refresh: vi.fn().mockResolvedValue() })
    const stored = {
      no_pick_variant: 'leasters', reveal_partner: false, double_on_bump: true,
      johnny_blitz: false, misdeal: true, brent_rule: true,
    }
    game.settings = { ...game.settings, ...stored }
    // The server's answer also carries a change the form did not make.
    api.games.updateSettings.mockReset().mockResolvedValue({
      settings: { ...stored, brent_rule: false, johnny_blitz: true },
    })
    render(<GamePage gameId={7} user={{ id: 5, username: 'Player 5' }} onNavigate={() => {}} />)
    expect(optionValue('Brent rule')).toBe('On')

    await click(/^Brent rule/)
    await click('Done')

    expect(api.games.updateSettings).toHaveBeenCalledWith(7, { brent_rule: false, log_change: true })
    expect(optionValue('Brent rule')).toBe('Off')
    expect(optionValue('Johnny Blitz')).toBe('On')
  })
})

// ── Misdeal ───────────────────────────────────────────────────────────────────
describe('GamePage: misdeal', () => {
  let refresh
  const renderAs = (game) => {
    useGameState.mockReturnValue({ game, error: null, refresh })
    return render(<GamePage gameId={7} user={{ id: 5, username: 'Player 5' }} onNavigate={() => {}} />)
  }
  const misdealGame = (secondsLeft = 0) => {
    const g = stuckGame()
    const hands = {}
    for (const id of ['1', '2', '3', '4', '5']) hands[id] = [c('7', 'C'), c('8', 'C'), c('9', 'S'), c('7', 'H'), c('8', 'H'), c('9', 'H')].map(card => ({ ...card, id: `${card.id}-${id}` }))
    g.state = { ...g.state, phase: 'misdeal', picker: null, underCard: null, currentTrick: [], tricks: [], hands, blind: [c('10', 'D'), c('7', 'S')], misdeal: { userId: '3', secondsLeft } }
    g.players = g.players.map(p => ({ stand_in: null, leave_after_hand: false, can_be_replaced: false, is_bot: false, ...p }))
    return { ...g, is_admin: false, admin_user_id: 1 }
  }

  beforeEach(() => {
    vi.useFakeTimers()
    refresh = vi.fn().mockResolvedValue()
    api.games.action.mockReset().mockResolvedValue({})
  })
  afterEach(() => { vi.useRealTimers() })

  test('shows the hands in place of the table, and keeps the menu', async () => {
    const { container } = renderAs(misdealGame(10))
    expect(screen.getByRole('heading', { name: 'Misdeal: Player 3 has no face, no ace, no trump, no points' })).toBeTruthy()
    expect(container.querySelector('.table')).toBeNull()
    expect(container.querySelector('.hand')).toBeNull()
    await openMenu()
    expect(screen.getByText('Leave now')).toBeTruthy()
    expect(screen.getByText('Hand history')).toBeTruthy()
    expect(screen.getAllByText('Game options').length).toBeGreaterThan(0)
  })

  test('Deal again sends redeal with the hand number, then refreshes', async () => {
    renderAs(misdealGame())
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Deal again' })) })
    expect(api.games.action).toHaveBeenCalledWith(7, 'redeal', { hand_number: 1 }, null)
    expect(refresh).toHaveBeenCalled()
  })

  test('a failed redeal refreshes and keeps the page usable', async () => {
    api.games.action.mockRejectedValue(new Error('Too early'))
    renderAs(misdealGame())
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Deal again' })) })
    expect(refresh).toHaveBeenCalled()
    expect(screen.queryByText(/Error:/)).toBeNull()
    expect(screen.getByRole('button', { name: 'Deal again' }).disabled).toBe(false)
  })

  const failWith = (status, message) => Object.assign(new Error(message), { status, data: { error: message } })

  test('a failed redeal shows the server message in the panel until the next press', async () => {
    api.games.action.mockRejectedValueOnce(failWith(500, 'Something broke.'))
    const { container } = renderAs(misdealGame())
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Deal again' })) })
    expect(container.querySelector('.misdeal').textContent).toContain('Something broke.')

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Deal again' })) })
    expect(screen.queryByText('Something broke.')).toBeNull()
  })

  test('a failed redeal message clears on a new hand', async () => {
    api.games.action.mockRejectedValueOnce(failWith(500, 'Something broke.'))
    const { rerender } = renderAs(misdealGame())
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Deal again' })) })
    expect(screen.getByText('Something broke.')).toBeTruthy()

    const next = misdealGame()
    next.state = { ...next.state, handNumber: 2 }
    useGameState.mockReturnValue({ game: next, error: null, refresh })
    rerender(<GamePage gameId={7} user={{ id: 5, username: 'Player 5' }} onNavigate={() => {}} />)
    expect(screen.queryByText('Something broke.')).toBeNull()
  })

  test('a conflict or too-early rejection shows no message', async () => {
    api.games.action
      .mockRejectedValueOnce(failWith(409, 'The game changed. Please try again.'))
      .mockRejectedValueOnce(failWith(400, 'You can deal again in 3 seconds.'))
    renderAs(misdealGame())
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Deal again' })) })
    expect(screen.queryByText('The game changed. Please try again.')).toBeNull()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Deal again' })) })
    expect(screen.queryByText('You can deal again in 3 seconds.')).toBeNull()
    expect(refresh).toHaveBeenCalledTimes(2)
  })

  test('a stood-in viewer gets no button', () => {
    const g = misdealGame()
    g.players = g.players.map(p => ({ ...p, stand_in: p.user_id === 5 ? 'replaced' : null }))
    renderAs(g)
    expect(screen.queryByRole('button', { name: 'Deal again' })).toBeNull()
    expect(screen.getByText('Waiting for a player to deal again')).toBeTruthy()
  })

  test('no auto-play or bot-play timer fires', async () => {
    const g = misdealGame(10)
    g.players = g.players.map(p => ({ ...p, bot_type: p.user_id === 5 ? null : 'play' }))
    renderAs(g)
    await act(() => vi.advanceTimersByTimeAsync(15000))
    expect(api.games.action).not.toHaveBeenCalled()
  })
})
