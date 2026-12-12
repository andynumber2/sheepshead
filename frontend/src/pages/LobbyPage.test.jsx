import { describe, test, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'

vi.mock('../lib/api.js', () => ({
  api: { games: { list: vi.fn(), end: vi.fn() } },
}))

import LobbyPage from './LobbyPage.jsx'
import { api } from '../lib/api.js'

globalThis.__GIT_HASH__ = 'test'

const games = [
  { id: 11, name: 'First', status: 'active', player_count: 5, is_member: false, created_by_username: 'a', settings: { no_pick_variant: 'doublers' } },
  { id: 12, name: 'Second', status: 'waiting', player_count: 2, is_member: false, created_by_username: 'b', settings: { no_pick_variant: 'doublers' } },
]

describe('LobbyPage: End button', () => {
  beforeEach(() => {
    api.games.list.mockReset().mockResolvedValue(games)
    api.games.end.mockReset().mockResolvedValue({})
  })
  afterEach(() => { vi.restoreAllMocks() })

  const renderAs = (isAdmin) =>
    render(<LobbyPage user={{ id: 1, username: 'u', is_admin: isAdmin }} onNavigate={() => {}} onLogout={() => {}} />)

  test('a site admin sees End per game and it ends the game after confirming', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    renderAs(true)
    const buttons = await screen.findAllByText('End')
    expect(buttons).toHaveLength(2)
    await act(async () => { fireEvent.click(buttons[0]) })
    expect(window.confirm).toHaveBeenCalledWith('End this game for everyone?')
    expect(api.games.end).toHaveBeenCalledWith(11)
    expect(api.games.list).toHaveBeenCalledTimes(2)
  })

  test('a non-admin sees no End button', async () => {
    renderAs(false)
    await screen.findByText('First')
    expect(screen.queryByText('End')).toBeNull()
  })
})

describe('LobbyPage: stand-in membership', () => {
  test('a user whose only membership is a stand-in seat can join a waiting game', async () => {
    api.games.list.mockReset().mockResolvedValue(games)
    render(<LobbyPage user={{ id: 1, username: 'u', is_admin: false }} onNavigate={() => {}} onLogout={() => {}} />)
    const join = await screen.findByText('Join')
    expect(join.disabled).toBe(false)
  })
})

describe('LobbyPage: replaced seat banner', () => {
  const renderLobby = (onNavigate) =>
    render(<LobbyPage user={{ id: 1, username: 'u', is_admin: false }} onNavigate={onNavigate} onLogout={() => {}} />)

  test('shows the banner for a replaced seat and navigates to the game', async () => {
    api.games.list.mockReset().mockResolvedValue([{ ...games[0], my_seat_replaced: true }, games[1]])
    const onNavigate = vi.fn()
    renderLobby(onNavigate)
    await screen.findByText(/A bot is playing your seat in/)
    expect(screen.getByText(/A bot is playing your seat in/).textContent).toContain('First')
    fireEvent.click(screen.getByText('Take it back →'))
    expect(onNavigate).toHaveBeenCalledWith('/game/11')
  })

  test('shows no banner when no seat was replaced', async () => {
    api.games.list.mockReset().mockResolvedValue(games)
    renderLobby(() => {})
    await screen.findByText('First')
    expect(screen.queryByText(/A bot is playing your seat/)).toBeNull()
  })
})
