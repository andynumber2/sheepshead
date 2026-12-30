import { useEffect, useState } from 'react'
import './admin/admin.css'
import Button from '../ui/Button.jsx'
import AccountCard from './admin/AccountCard.jsx'
import { api } from '../lib/api.js'
import { words } from '../lib/wording.js'

const w = words.site
const COLUMNS = [
  ['id', w.id], ['username', words.auth.username], ['is_admin', words.admin], ['is_bot', w.testBot],
  ['created_at', w.created], ['day_score', words.today], ['lifetime_score', words.lifetime],
]

function sorted(users, column, reversed) {
  const compare = (a, b) => {
    if (typeof a[column] === 'string') return a[column].localeCompare(b[column], undefined, { sensitivity: 'base' })
    return (a[column] ?? 0) - (b[column] ?? 0)
  }
  const list = [...users].sort(compare)
  if (reversed) list.reverse()
  return list
}

export default function AccountManagementPage({ currentUser, onNavigate }) {
  const [users, setUsers] = useState(null)
  const [error, setError] = useState(null)
  const [column, setColumn] = useState('id')
  const [reversed, setReversed] = useState(false)

  useEffect(() => {
    api.admin.listUsers().then(setUsers).catch(e => setError(e.message))
  }, [])

  function handleSaved(updated) {
    setUsers(list => list.map(u => (u.id === updated.id ? { ...u, ...updated } : u)))
    if (updated.removedOwnAdmin) onNavigate('/lobby')
  }

  return (
    <main className="page page-wide">
      <header className="page-head">
        <h1>{w.accounts}</h1>
        <Button onClick={() => onNavigate('/admin')}>{w.backToPanel}</Button>
      </header>
      {error && <p className="error-text" role="alert">{error}</p>}
      {!users && !error && <p className="soft">{words.loading}</p>}
      {users && (
        <>
          <div className="accounts-sort">
            <label htmlFor="sort">{w.sortBy}</label>
            <select id="sort" value={column} onChange={e => setColumn(e.target.value)}>
              {COLUMNS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
            <Button aria-pressed={reversed} onClick={() => setReversed(r => !r)}>{w.reverse}</Button>
          </div>
          <ul className="accounts">
            {sorted(users, column, reversed).map(u => (
              <AccountCard key={u.id} user={u} isSelf={u.id === currentUser.id} onSaved={handleSaved} onDeleted={id => setUsers(list => list.filter(x => x.id !== id))} />
            ))}
          </ul>
        </>
      )}
    </main>
  )
}
