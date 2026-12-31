import { useState } from 'react'
import './auth.css'
import Field from '../ui/Field.jsx'
import Button from '../ui/Button.jsx'
import { api } from '../lib/api.js'
import { words } from '../lib/wording.js'

const w = words.auth

export default function LoginPage({ onLogin }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)

  async function submit(e) {
    e.preventDefault()
    setError(null)
    setBusy(true)
    try {
      onLogin(await api.auth.login(username, password))
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return (
    <main className="auth">
      <header><h1>{w.name}</h1><p>{w.signInTitle}</p></header>
      <form onSubmit={submit}>
        <Field label={w.username} value={username} onChange={e => setUsername(e.target.value)} autoComplete="username" autoCapitalize="none" required />
        <Field label={w.password} type="password" value={password} onChange={e => setPassword(e.target.value)} autoComplete="current-password" required error={error} />
        <Button type="submit" kind="primary" wide busy={busy}>{w.signIn}</Button>
      </form>
      <footer>{w.noAccount} <a href="#/register">{w.createOne}</a></footer>
    </main>
  )
}
