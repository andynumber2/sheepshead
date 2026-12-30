import { useState } from 'react'
import './admin.css'
import Button from '../../ui/Button.jsx'
import Confirm from '../../ui/Confirm.jsx'
import Field from '../../ui/Field.jsx'
import { api } from '../../lib/api.js'
import { words, signed } from '../../lib/wording.js'

const w = words.site

const draftOf = user => ({ username: user.username, isAdmin: !!user.is_admin, isBot: !!user.is_bot, password: '', lifetime: String(user.lifetime_score ?? 0) })

export default function AccountCard({ user, isSelf, onSaved, onDeleted }) {
  const [draft, setDraft] = useState(null)       // null while only reading
  const [asking, setAsking] = useState(null)     // 'delete', 'ownAdmin', or null
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const set = patch => setDraft({ ...draft, ...patch })

  async function attempt(fn) {
    setBusy(true)
    setError(null)
    try {
      await fn()
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
      setAsking(null)
    }
  }

  const remove = () => attempt(async () => {
    await api.admin.deleteUser(user.id)
    onDeleted(user.id)
  })

  const save = () => attempt(async () => {
    const lifetime = Number(draft.lifetime)
    if (draft.lifetime.trim() === '' || !Number.isInteger(lifetime)) throw new Error(w.wholeNumber)
    const patch = { username: draft.username, is_admin: draft.isAdmin, is_bot: draft.isBot }
    if (draft.password) patch.password = draft.password
    let updated = { ...user, ...await api.admin.updateUser(user.id, patch) }
    if (lifetime !== (user.lifetime_score ?? 0)) {
      const result = await api.admin.adjustScore(user.id, lifetime)
      updated = { ...updated, lifetime_score: result.lifetime_score }
    }
    setDraft(null)
    onSaved(updated)
  })

  function submit(e) {
    e.preventDefault()
    if (isSelf && user.is_admin && !draft.isAdmin) return setAsking('ownAdmin')
    save()
  }

  return (
    <li className={`panel account ${draft ? '' : 'is-reading'}`} aria-label={user.username}>
      {!draft && <Facts user={user} isSelf={isSelf} />}
      {!draft && (
        <div>
          <div className="row">
            <Button onClick={() => { setError(null); setDraft(draftOf(user)) }}>{w.edit}</Button>
            <Button kind="danger" disabled={isSelf || busy} onClick={() => setAsking('delete')}>{w.delete}</Button>
          </div>
          {isSelf && <p className="soft small">{w.notSelf}</p>}
        </div>
      )}
      {draft && (
        <form className="stack" onSubmit={submit}>
          <div className="account-form">
            <Field label={words.auth.username} value={draft.username} onChange={e => set({ username: e.target.value })} />
            <Field label={w.newPassword} type="password" autoComplete="new-password" value={draft.password} onChange={e => set({ password: e.target.value })} />
            <Field label={words.lifetime} type="number" value={draft.lifetime} onChange={e => set({ lifetime: e.target.value })} />
          </div>
          <div className="row">
            <label className="check"><input type="checkbox" checked={draft.isAdmin} onChange={e => set({ isAdmin: e.target.checked })} />{words.admin}</label>
            <label className="check"><input type="checkbox" checked={draft.isBot} onChange={e => set({ isBot: e.target.checked })} />{w.testBot}</label>
            {isSelf && !!user.is_admin && !draft.isAdmin && <span className="error-text small">{w.removesAccess}</span>}
          </div>
          <div className="row">
            <Button type="submit" kind="primary" busy={busy}>{w.save}</Button>
            <Button onClick={() => { setDraft(null); setError(null) }} disabled={busy}>{words.cancel}</Button>
          </div>
        </form>
      )}
      {error && <p className="error-text" role="alert">{error}</p>}
      {asking === 'delete' && <Confirm question={words.ask.deleteAccount(user.username)} action={words.deleteAccount} onConfirm={remove} onCancel={() => setAsking(null)} busy={busy} />}
      {asking === 'ownAdmin' && <Confirm question={words.ask.ownAdmin} action={words.removeAccess} onConfirm={save} onCancel={() => setAsking(null)} busy={busy} />}
    </li>
  )
}

function Facts({ user, isSelf }) {
  return (
    <div>
      <h2>{user.username}{isSelf && ` (${w.you})`}</h2>
      <p className="account-facts numbers">
        <span>{w.id} {user.id}</span>
        {!!user.is_admin && <span>{words.admin}</span>}
        {!!user.is_bot && <span>{w.testBot}</span>}
        <span>{words.today} {signed(user.day_score ?? 0)}</span>
        <span>{words.lifetime} {signed(user.lifetime_score ?? 0)}</span>
        <span className="soft">{w.created} {new Date(user.created_at).toLocaleDateString()}</span>
      </p>
    </div>
  )
}
