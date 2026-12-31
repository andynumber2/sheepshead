import { useEffect, useState } from 'react'
import Button from '../ui/Button.jsx'
import Field from '../ui/Field.jsx'
import { api } from '../lib/api.js'
import { words } from '../lib/wording.js'

const w = words.site

function GameLimit() {
  const [limit, setLimit] = useState(null)
  const [draft, setDraft] = useState(null)   // null while only reading
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

  useEffect(() => {
    api.admin.getConfig().then(c => setLimit(c.max_active_games)).catch(e => setError(e.message))
  }, [])

  async function save(e) {
    e.preventDefault()
    const value = Number(draft)
    if (!Number.isInteger(value) || value < 1 || value > 100) return setError(w.limitRange)
    setBusy(true)
    setError(null)
    try {
      const updated = await api.admin.updateConfig({ max_active_games: value })
      setLimit(updated.max_active_games)
      setDraft(null)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  if (draft === null) {
    return (
      <div className="stack">
        <div className="row">
          <span>{w.limit}:</span> <b>{limit ?? '…'}</b>
          <Button disabled={limit === null} onClick={() => { setError(null); setDraft(String(limit)) }}>{w.edit}</Button>
        </div>
        <p className="soft small">{w.limitHint}</p>
        {error && <p className="error-text" role="alert">{error}</p>}
      </div>
    )
  }
  return (
    <form className="stack" onSubmit={save} noValidate>
      <Field label={w.limit} hint={w.limitHint} type="number" min={1} max={100} value={draft} onChange={e => setDraft(e.target.value)} error={error} />
      <div className="row">
        <Button type="submit" kind="primary" busy={busy}>{w.save}</Button>
        <Button onClick={() => { setDraft(null); setError(null) }} disabled={busy}>{words.cancel}</Button>
      </div>
    </form>
  )
}

export default function AdminPanelPage({ onNavigate }) {
  return (
    <main className="page">
      <header className="page-head">
        <h1>{w.panel}</h1>
        <Button onClick={() => onNavigate('/lobby')}>{words.backToLobby}</Button>
      </header>
      <section className="panel stack"><h2>{w.settings}</h2><GameLimit /></section>
      <section className="panel stack">
        <h2>{w.accounts}</h2>
        <p className="soft">{w.accountsHint}</p>
        <div><Button onClick={() => onNavigate('/account-management')}>{w.accounts}</Button></div>
      </section>
    </main>
  )
}
