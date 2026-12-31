import { describe, test, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, act, within } from '@testing-library/react'

vi.mock('../lib/api.js', () => ({
  api: { games: { list: vi.fn(), end: vi.fn(), create: vi.fn(), join: vi.fn() } },
}))

import LobbyPage from './LobbyPage.jsx'
import { api } from '../lib/api.js'
import { DEFAULT_SETTINGS } from '../options/optionInfo.js'

globalThis.__GIT_HASH__ = 'abc1234'

const game = patch => ({ id: 12, name: 'Second', status: 'waiting', player_count: 2, is_member: false, my_seat_replaced: false, created_by_username: 'b', settings: DEFAULT_SETTINGS, ...patch })
const active = game({ id: 11, name: 'First', status: 'active', player_count: 5, created_by_username: 'a' })
const nav = vi.fn()
const signOut = vi.fn()
const click = async (name, scope = screen) => { await act(async () => { fireEvent.click(scope.getByRole('button', { name })) }) }
const cardOf = name => within(screen.getByRole('heading', { name }).closest('li'))

async function open(games, { isAdmin = false } = {}) {
  if (games instanceof Error) api.games.list.mockRejectedValue(games)
  else api.games.list.mockResolvedValue(games)
  render(<LobbyPage user={{ id: 1, username: 'Andy', is_admin: isAdmin }} onNavigate={nav} onLogout={signOut} />)
  await act(async () => {})
}

beforeEach(() => {
  nav.mockReset()
  signOut.mockReset()
  for (const fn of Object.values(api.games)) fn.mockReset().mockResolvedValue({})
})

describe('the games list', () => {
  test('each game has one main action: Join, Watch, or Rejoin', async () => {
    await open([game(), active])
    expect(cardOf('Second').getByRole('button', { name: 'Join' })).toBeEnabled()
    expect(cardOf('First').getByRole('button', { name: 'Watch' })).toBeInTheDocument()
    await click('Watch')
    expect(nav).toHaveBeenCalledWith('/game/11')
    await click('Join')
    expect(api.games.join).toHaveBeenCalledWith(12)
    expect(nav).toHaveBeenCalledWith('/game/12')
  })

  test('shows who made it, how many are in, and only the options that differ', async () => {
    await open([game({ settings: { ...DEFAULT_SETTINGS, no_pick_variant: 'leasters', johnny_blitz: true, brent_rule: false } }), active])
    const second = screen.getByRole('heading', { name: 'Second' }).closest('li')
    expect(second).toHaveTextContent('by b')
    expect(second).toHaveTextContent('2/5 players')
    expect(second).toHaveTextContent('Open')
    expect(second).toHaveTextContent('Leasters, Johnny Blitz, Brent rule: Off')
    expect(screen.getByRole('heading', { name: 'First' }).closest('li')).not.toHaveTextContent('Doublers')
  })

  test('the reason a game cannot be joined is on the card, not in a tooltip', async () => {
    await open([game({ id: 13, name: 'Mine', is_member: true }), game(), game({ id: 14, name: 'Packed', player_count: 5 })])
    expect(cardOf('Second').getByRole('button', { name: 'Join' })).toBeDisabled()
    expect(cardOf('Second').getByText('Leave your current game first')).toBeInTheDocument()
    expect(cardOf('Packed').getByRole('button', { name: 'Full' })).toBeDisabled()
  })

  test('a user whose only seat is run by a bot can still join a waiting game', async () => {
    await open([{ ...active, my_seat_replaced: true }, game()])
    expect(cardOf('Second').getByRole('button', { name: 'Join' })).toBeEnabled()
  })
})

describe('your own game comes first', () => {
  test('Rejoin is above the list', async () => {
    await open([game(), game({ id: 13, name: 'Mine', is_member: true })])
    const banner = screen.getByText('You are in Mine')
    expect(banner.compareDocumentPosition(screen.getByRole('heading', { name: 'Games' })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    await click('Rejoin', within(banner.closest('section')))
    expect(nav).toHaveBeenCalledWith('/game/13')
  })

  test('a seat a bot took can be taken back', async () => {
    await open([{ ...active, my_seat_replaced: true }])
    expect(screen.getByText('A bot is playing your seat in First')).toBeInTheDocument()
    await click('Take it back')
    expect(nav).toHaveBeenCalledWith('/game/11')
  })
})

describe('loading, empty, and failed', () => {
  test('says when there are no games', async () => {
    await open([])
    expect(screen.getByText('No open games. Create one!')).toBeInTheDocument()
  })

  test('a failed load says so, does not claim the list is empty, and can be retried', async () => {
    await open(new Error('Down'))
    expect(screen.getByText('Could not load games')).toBeInTheDocument()
    expect(screen.queryByText('No open games. Create one!')).toBeNull()
    api.games.list.mockResolvedValue([game()])
    await click('Try again')
    expect(screen.getByRole('heading', { name: 'Second' })).toBeInTheDocument()
    expect(screen.queryByText('Could not load games')).toBeNull()
  })

  test('a failed join says why', async () => {
    await open([game()])
    api.games.join.mockRejectedValue(new Error('This game is full.'))
    await click('Join')
    expect(screen.getByRole('alert')).toHaveTextContent('This game is full.')
    expect(nav).not.toHaveBeenCalled()
  })
})

describe('ending a game', () => {
  test('a site admin ends any game from its own small menu, after a question', async () => {
    await open([active, game()], { isAdmin: true })
    expect(screen.queryByRole('button', { name: 'End game' })).toBeNull()
    await click('More for First')
    await click('End game')
    await click('End game', within(screen.getByRole('alertdialog', { name: 'End this game for everyone?' })))
    expect(api.games.end).toHaveBeenCalledWith(11)
    expect(api.games.list).toHaveBeenCalledTimes(2)
  })

  test('nobody else has that menu', async () => {
    await open([active])
    expect(screen.queryByRole('button', { name: /More for/ })).toBeNull()
  })
})

describe('creating a game', () => {
  const submit = () => click('Create')
  const sent = () => api.games.create.mock.calls[0]
  const create = async options => {
    await open([], options)
    api.games.create.mockResolvedValue({ id: 99 })
    await click('New game')
  }
  const choose = (group, value) => fireEvent.click(within(screen.getByRole('group', { name: new RegExp(`^${group}`) })).getByLabelText(value))

  test('works without touching an option, with the same defaults as before', async () => {
    await create()
    expect(screen.getByLabelText('Game name')).toHaveValue("Andy's game")
    await submit()
    expect(sent()).toEqual(["Andy's game", { ...DEFAULT_SETTINGS, is_test_mode: false }])
    expect(nav).toHaveBeenCalledWith('/game/99')
  })

  test('house rules are closed, with a count of what was changed', async () => {
    await create()
    const house = screen.getByText('House rules').closest('details')
    expect(house.open).toBe(false)
    fireEvent.click(screen.getByText('House rules'))
    choose('Johnny Blitz', 'On')
    choose('Brent rule', 'Off')
    expect(within(house).getByText('2 changed')).toBeInTheDocument()
    choose('When everyone passes', 'Leasters')
    await submit()
    expect(sent()[1]).toMatchObject({ johnny_blitz: true, brent_rule: false, misdeal: true, no_pick_variant: 'leasters' })
  })

  test('every option is described and links to its rule, and defaults can be restored', async () => {
    await create()
    expect(screen.getByText("If the picker's team loses, the stakes double.")).toBeInTheDocument()
    choose('When everyone passes', 'Schwanzers')
    expect(screen.getByText('No cards are played. The hand with the most Schwanzer points loses.')).toBeInTheDocument()
    await click('Reset to defaults')
    await click('Learn more about Brent rule')
    expect(screen.getByRole('dialog', { name: 'Rules' })).toBeInTheDocument()
    await click('Back')
    await submit()
    expect(sent()[1].no_pick_variant).toBe('doublers')
  })

  test('test mode is offered to site admins only', async () => {
    await create({ isAdmin: true })
    fireEvent.click(screen.getByLabelText(/^Test mode/))
    await submit()
    expect(sent()[1].is_test_mode).toBe(true)
  })

  test('other users never see test mode', async () => {
    await create()
    expect(screen.queryByLabelText(/^Test mode/)).toBeNull()
  })

  test('is not offered while in a game, and says why', async () => {
    await open([game({ is_member: true })])
    expect(screen.getByRole('button', { name: 'New game' })).toBeDisabled()
    expect(screen.getAllByText('Leave your current game first').length).toBeGreaterThan(0)
  })
})

describe('the account menu', () => {
  test('holds the name, sign out, and the build number; site admin only for admins', async () => {
    await open([])
    await click('Account')
    const menu = within(screen.getByRole('dialog', { name: 'Andy' }))
    expect(menu.getByText('Build abc1234')).toBeInTheDocument()
    expect(menu.queryByRole('button', { name: 'Site admin' })).toBeNull()
    await click('Sign out')
    expect(signOut).toHaveBeenCalled()
  })

  test('takes an admin to the admin pages', async () => {
    await open([], { isAdmin: true })
    await click('Account')
    await click('Site admin')
    expect(nav).toHaveBeenCalledWith('/admin')
  })
})
