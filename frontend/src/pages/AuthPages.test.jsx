import { describe, test, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, act } from '@testing-library/react'

vi.mock('../lib/api.js', () => ({ api: { auth: { login: vi.fn(), register: vi.fn() } } }))

import LoginPage from './LoginPage.jsx'
import RegisterPage from './RegisterPage.jsx'
import { api } from '../lib/api.js'

const type = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
const submit = async name => { await act(async () => { fireEvent.click(screen.getByRole('button', { name })) }) }
beforeEach(() => { api.auth.login.mockReset(); api.auth.register.mockReset() })

describe('signing in', () => {
  test('hands the user over', async () => {
    const onLogin = vi.fn()
    api.auth.login.mockResolvedValue({ id: 1, username: 'Andy' })
    render(<LoginPage onLogin={onLogin} />)
    type('Username', 'Andy')
    type('Password', 'secret1')
    await submit('Sign in')
    expect(api.auth.login).toHaveBeenCalledWith('Andy', 'secret1')
    expect(onLogin).toHaveBeenCalledWith({ id: 1, username: 'Andy' })
  })

  test('a refusal shows next to the password', async () => {
    api.auth.login.mockRejectedValue(new Error('Invalid username or password.'))
    render(<LoginPage onLogin={vi.fn()} />)
    type('Username', 'Andy')
    type('Password', 'nope123')
    await submit('Sign in')
    expect(screen.getByLabelText('Password')).toHaveAccessibleDescription('Invalid username or password.')
  })

  test('there is no Google button until it works', () => {
    render(<LoginPage onLogin={vi.fn()} />)
    expect(screen.queryByText(/Google/)).toBeNull()
    expect(screen.getByRole('link', { name: 'Create one' })).toHaveAttribute('href', '#/register')
  })
})

describe('registering', () => {
  const fill = (name, password, confirm) => { type('Username', name); type('Password', password); type('Confirm password', confirm) }

  test('passwords that differ are caught at the second one, before anything is sent', async () => {
    render(<RegisterPage onLogin={vi.fn()} />)
    fill('Andy', 'secret1', 'secret2')
    await submit('Create account')
    expect(screen.getByLabelText('Confirm password')).toHaveAccessibleDescription('Passwords do not match.')
    expect(api.auth.register).not.toHaveBeenCalled()
  })

  test.each([
    ['Username already taken.', 'Username'],
    ['Password must be at least 6 characters.', 'Password'],
  ])('"%s" shows at %s', async (message, label) => {
    api.auth.register.mockRejectedValue(new Error(message))
    render(<RegisterPage onLogin={vi.fn()} />)
    fill('Andy', 'secret1', 'secret1')
    await submit('Create account')
    expect(screen.getByLabelText(label).getAttribute('aria-invalid')).toBe('true')
    expect(screen.getByRole('alert')).toHaveTextContent(message)
  })
})
