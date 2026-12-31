import { describe, test, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, act, within } from '@testing-library/react'

vi.mock('../lib/api.js', () => ({
  api: { admin: Object.fromEntries(['listUsers', 'updateUser', 'deleteUser', 'adjustScore', 'getConfig', 'updateConfig'].map(k => [k, vi.fn()])) },
}))

import AccountManagementPage from './AccountManagementPage.jsx'
import AdminPanelPage from './AdminPanelPage.jsx'
import { api } from '../lib/api.js'

const users = [
  { id: 1, username: 'Andy', is_admin: 1, is_bot: 0, created_at: '2026-01-02 00:00:00', day_score: 3, lifetime_score: 42 },
  { id: 2, username: 'emma', is_admin: 0, is_bot: 0, created_at: '2026-02-02 00:00:00', day_score: -1, lifetime_score: -15 },
  { id: 3, username: 'Tester', is_admin: 0, is_bot: 1, created_at: '2026-03-02 00:00:00', day_score: 0, lifetime_score: 0 },
]
const nav = vi.fn()
const click = async (name, scope = screen) => { await act(async () => { fireEvent.click(scope.getByRole('button', { name })) }) }
const account = name => within(screen.getByRole('listitem', { name }))
async function open() {
  api.admin.listUsers.mockResolvedValue(users)
  render(<AccountManagementPage currentUser={{ id: 1 }} onNavigate={nav} />)
  await act(async () => {})
}
beforeEach(() => { nav.mockReset(); for (const fn of Object.values(api.admin)) fn.mockReset() })

describe('accounts', () => {
  test('lists each account; the day score is labelled Today', async () => {
    await open()
    expect(screen.getByRole('listitem', { name: 'emma' })).toHaveTextContent('Today -1')
    expect(screen.getByRole('listitem', { name: 'emma' })).toHaveTextContent('Lifetime -15')
    expect(screen.queryByText('Day')).toBeNull()
  })

  test('sorts by any column, both ways', async () => {
    await open()
    const names = () => screen.getAllByRole('listitem').map(li => li.getAttribute('aria-label'))
    fireEvent.change(screen.getByLabelText('Sort by'), { target: { value: 'lifetime_score' } })
    expect(names()).toEqual(['emma', 'Tester', 'Andy'])
    await click('Reverse order')
    expect(names()).toEqual(['Andy', 'Tester', 'emma'])
  })

  test('saves only a changed lifetime score as an adjustment', async () => {
    await open()
    api.admin.updateUser.mockResolvedValue({ id: 2, username: 'Emma' })
    api.admin.adjustScore.mockResolvedValue({ lifetime_score: 5 })
    await click('Edit', account('emma'))
    fireEvent.change(account('emma').getByLabelText('Username'), { target: { value: 'Emma' } })
    fireEvent.change(account('emma').getByLabelText('Lifetime'), { target: { value: '5' } })
    await click('Save', account('emma'))
    expect(api.admin.updateUser).toHaveBeenCalledWith(2, { username: 'Emma', is_admin: false, is_bot: false })
    expect(api.admin.adjustScore).toHaveBeenCalledWith(2, 5)
    expect(screen.getByRole('listitem', { name: 'Emma' })).toHaveTextContent('Lifetime +5')
  })

  test('deleting asks first, in the page, and is not offered for yourself', async () => {
    await open()
    expect(account('Andy').getByRole('button', { name: 'Delete' })).toBeDisabled()
    expect(account('Andy').getByText('You cannot delete your own account')).toBeInTheDocument()
    await click('Delete', account('emma'))
    const question = within(screen.getByRole('alertdialog', { name: 'Delete account "emma"? This cannot be undone.' }))
    await click('Delete account', question)
    expect(api.admin.deleteUser).toHaveBeenCalledWith(2)
    expect(screen.queryByRole('listitem', { name: 'emma' })).toBeNull()
  })

  test('removing your own admin access asks first and then leaves the page', async () => {
    await open()
    api.admin.updateUser.mockResolvedValue({ id: 1, is_admin: 0, removedOwnAdmin: true })
    await click('Edit', account('Andy'))
    fireEvent.click(account('Andy').getByLabelText('Admin'))
    await click('Save', account('Andy'))
    expect(api.admin.updateUser).not.toHaveBeenCalled()
    await click('Remove my admin access', within(screen.getByRole('alertdialog')))
    expect(api.admin.updateUser).toHaveBeenCalled()
    expect(nav).toHaveBeenCalledWith('/lobby')
  })
})

describe('site settings', () => {
  test('the game limit is checked before it is sent', async () => {
    api.admin.getConfig.mockResolvedValue({ max_active_games: 5 })
    api.admin.updateConfig.mockResolvedValue({ max_active_games: 8 })
    render(<AdminPanelPage onNavigate={nav} />)
    await act(async () => {})
    await click('Edit')
    const limit = screen.getByLabelText('Max active games')
    fireEvent.change(limit, { target: { value: '101' } })
    await click('Save')
    expect(limit).toHaveAccessibleDescription(/Must be a number between 1 and 100\./)
    expect(api.admin.updateConfig).not.toHaveBeenCalled()
    fireEvent.change(limit, { target: { value: '8' } })
    await click('Save')
    expect(api.admin.updateConfig).toHaveBeenCalledWith({ max_active_games: 8 })
    expect(screen.getByText('8')).toBeInTheDocument()
  })
})
