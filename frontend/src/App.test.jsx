import { describe, test, expect, beforeEach, vi } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { StrictMode } from 'react'

vi.mock('./lib/api.js', () => ({
  api: { auth: { me: vi.fn(), logout: vi.fn() } },
}))
vi.mock('./pages/LoginPage.jsx', () => ({
  default: ({ onLogin }) => (
    <div>
      <span>login page</span>
      <a href="#/register">to register</a>
      <button onClick={() => onLogin({ id: 1, username: 'a' })}>do login</button>
    </div>
  ),
}))
vi.mock('./pages/RegisterPage.jsx', () => ({
  default: ({ onLogin }) => (
    <div>
      <span>register page</span>
      <a href="#/login">to login</a>
      <button onClick={() => onLogin({ id: 1, username: 'a' })}>do register</button>
    </div>
  ),
}))
vi.mock('./pages/LobbyPage.jsx', () => ({
  default: ({ onLogout }) => <div>lobby page<button onClick={onLogout}>do logout</button></div>,
}))
vi.mock('./pages/GamePage.jsx', () => ({ default: () => <div>game page</div> }))
vi.mock('./pages/AccountManagementPage.jsx', () => ({ default: () => <div /> }))
vi.mock('./pages/AdminPanelPage.jsx', () => ({ default: () => <div /> }))
vi.mock('./pages/RecapPage.jsx', () => ({ default: () => <div>recap page</div> }))
vi.mock('./pages/RulesPage.jsx', () => ({ default: ({ ruleId }) => <div>rules page {ruleId}</div> }))
vi.mock('./pages/DetailedReplayPage.jsx', () => ({
  default: ({ startSeq }) => <div>replay page seq={startSeq}</div>,
}))

import App from './App.jsx'
import { api } from './lib/api.js'

function renderApp() {
  return render(<StrictMode><App /></StrictMode>)
}

describe('App recap auth', () => {
  beforeEach(() => {
    api.auth.me.mockReset()
    api.auth.me.mockRejectedValue(new Error('Not authenticated.'))
    window.location.hash = ''
  })

  test('logged out visitor on a recap route sees login, not the recap', async () => {
    window.location.hash = '#/recap/12/1'
    renderApp()
    expect(await screen.findByText('login page')).toBeInTheDocument()
    expect(screen.queryByText('recap page')).not.toBeInTheDocument()
  })

  test('login returns the visitor to the recap they asked for', async () => {
    window.location.hash = '#/recap/12/1'
    renderApp()
    fireEvent.click(await screen.findByText('do login'))
    expect(await screen.findByText('recap page')).toBeInTheDocument()
    expect(window.location.hash).toBe('#/recap/12/1')
  })

  test('route survives a trip through register, query string intact', async () => {
    window.location.hash = '#/recap/12/1/replay?seq=7'
    renderApp()
    await screen.findByText('login page')
    fireEvent.click(screen.getByText('to register'))
    await screen.findByText('register page')
    fireEvent.click(screen.getByText('do register'))
    expect(await screen.findByText('replay page seq=7')).toBeInTheDocument()
    expect(window.location.hash).toBe('#/recap/12/1/replay?seq=7')
  })

  test('a normal login lands on the lobby', async () => {
    window.location.hash = '#/login'
    renderApp()
    fireEvent.click(await screen.findByText('do login'))
    await waitFor(() => expect(screen.getByText('lobby page')).toBeInTheDocument())
    expect(window.location.hash).toBe('#/lobby')
  })

  test('leaving the recap for another page forgets the remembered route', async () => {
    window.location.hash = '#/recap/12/1'
    renderApp()
    await screen.findByText('login page')
    window.location.hash = '#/lobby'
    window.dispatchEvent(new HashChangeEvent('hashchange'))
    fireEvent.click(await screen.findByText('do login'))
    await waitFor(() => expect(screen.getByText('lobby page')).toBeInTheDocument())
    expect(window.location.hash).toBe('#/lobby')
  })

  test('the remembered route is used once, then a later login lands on the lobby', async () => {
    window.location.hash = '#/recap/12/1'
    api.auth.logout.mockResolvedValue({})
    renderApp()
    fireEvent.click(await screen.findByText('do login'))
    await screen.findByText('recap page')
    window.location.hash = '#/lobby'
    fireEvent.click(await screen.findByText('do logout'))
    fireEvent.click(await screen.findByText('do login'))
    await waitFor(() => expect(screen.getByText('lobby page')).toBeInTheDocument())
    expect(window.location.hash).toBe('#/lobby')
  })
})

describe('App rules page', () => {
  test.each([['#/rules', 'rules page'], ['#/rules/brent-rule', 'rules page brent-rule']])('%s opens the rules', async (hash, text) => {
    api.auth.me.mockReset().mockResolvedValue({ id: 1, username: 'a' })
    window.location.hash = hash
    renderApp()
    expect(await screen.findByText(text)).toBeInTheDocument()
  })
})
