import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, fireEvent, act } from '@testing-library/react'

vi.mock('../lib/api.js', () => ({
  api: { games: { get: vi.fn(), action: vi.fn() } },
}))
vi.mock('../hooks/useGameState.js', () => ({ useGameState: vi.fn() }))

import GamePage from './GamePage.jsx'
import { api } from '../lib/api.js'
import { useGameState } from '../hooks/useGameState.js'
import { getPlayerView } from '@shared/gameEngine.js'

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

  const renderPage = () => render(<GamePage gameId={7} user={{ id: 5, username: 'Player 5' }} onNavigate={() => {}} />)

  test('auto-plays it for a human picker', async () => {
    renderPage()
    expect(api.games.action).not.toHaveBeenCalled()
    await act(() => vi.advanceTimersByTimeAsync(500))
    expect(api.games.action).toHaveBeenCalledWith(7, 'play_card', { cardId: 'UNDER_CARD' }, null)
  })

  test('clicking it plays it', async () => {
    const { container } = renderPage()
    const cards = container.querySelectorAll('.seat-bottom .mini-card')
    expect(cards).toHaveLength(1)
    await act(async () => { fireEvent.click(cards[0]) })
    expect(api.games.action).toHaveBeenCalledWith(7, 'play_card', { cardId: 'UNDER_CARD' }, null)
  })
})
