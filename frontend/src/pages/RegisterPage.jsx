import { useState } from 'react'
import './auth.css'
import Field from '../ui/Field.jsx'
import Button from '../ui/Button.jsx'
import { api } from '../lib/api.js'
import { words } from '../lib/wording.js'

const w = words.auth

// The server answers with one sentence; it names the field it is about.
function fieldOf(message) {
  if (/^password/i.test(message)) return 'password'
  return 'username'
}

export default function RegisterPage({ onLogin }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState(null)   // { field, message }
  const [busy, setBusy] = useState(false)
  const errorAt = field => (error?.field === field ? error.message : null)

  async function submit(e) {
    e.preventDefault()
    setError(null)
    if (password !== confirm) return setError({ field: 'confirm', message: w.mismatch })
    setBusy(true)
    try {
      onLogin(await api.auth.register(username, password))
    } catch (err) {
      setError({ field: fieldOf(err.message), message: err.message })
      setBusy(false)
    }
  }

  return (
    <main className="auth">
      <header><h1>{w.name}</h1><p>{w.createTitle}</p></header>
      <form onSubmit={submit}>
        <Field label={w.username} hint={w.usernameHint} value={username} onChange={e => setUsername(e.target.value)} autoComplete="username" autoCapitalize="none" required minLength={2} maxLength={32} error={errorAt('username')} />
        <Field label={w.password} type="password" value={password} onChange={e => setPassword(e.target.value)} autoComplete="new-password" required minLength={6} error={errorAt('password')} />
        <Field label={w.confirmPassword} type="password" value={confirm} onChange={e => setConfirm(e.target.value)} autoComplete="new-password" required error={errorAt('confirm')} />
        <Button type="submit" kind="primary" wide busy={busy}>{w.create}</Button>
      </form>
      <footer>{w.haveAccount} <a href="#/login">{w.signIn}</a></footer>
    </main>
  )
}
