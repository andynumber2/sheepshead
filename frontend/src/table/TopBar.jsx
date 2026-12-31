import { useState } from 'react'
import { words } from '../lib/wording.js'

export default function TopBar({ called, phase, stakes, onMenu }) {
  const [showWhy, setShowWhy] = useState(false)
  const raised = stakes.total > 1
  return (
    <header className="top">
      <Called called={called} />
      <div className="top-phase">{phase}</div>
      <div className="top-stakes">
        {raised && (
          <button type="button" aria-label={words.stakesButton(stakes.total)} aria-expanded={showWhy} onClick={() => setShowWhy(v => !v)}>
            ×{stakes.total}
          </button>
        )}
      </div>
      <button type="button" className="top-menu" aria-label={words.menu} onClick={onMenu}>☰</button>
      {raised && showWhy && (
        <ul className="panel stakes-list">
          {stakes.reasons.map(r => <li key={r.kind}>{words.reason(words.reasons[r.kind], r.times)}</li>)}
        </ul>
      )}
    </header>
  )
}

function Called({ called }) {
  if (called?.card) {
    let className = 'top-card'
    if (/[♥♦]/.test(called.card)) className += ' is-red'
    const [, rank, suit] = called.card.match(/^([0-9A-Z]+)(.*)$/)
    return (
      <div className="truncate">
        {words.called} <span className={className}>{rank}<span className="top-suit">{suit}</span></span>
        {called.under && <b> {words.under}</b>}
      </div>
    )
  }
  // Only the name is cut when there is no room.
  return (
    <div className="top-text">
      {called?.name && <><b className="truncate" data-may-truncate>{called.name}</b>{' '}</>}
      <b>{called?.text}</b>
    </div>
  )
}
