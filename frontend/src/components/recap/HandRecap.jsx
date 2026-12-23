import { useEffect, useState } from 'react'
import { api } from '../../lib/api.js'
import MetaStrip from './MetaStrip.jsx'
import BlindStrip, { CardStatic } from './BlindStrip.jsx'
import ScoresList from './ScoresList.jsx'
import TrickTable from './TrickTable.jsx'
import './recap.css'

// The full recap of one completed hand. `onNavigate` receives the replay path
// when a card is clicked.
export default function HandRecap({ gameId, handNumber, onNavigate }) {
  const [digest, setDigest] = useState(null)
  const [error, setError] = useState(null)

  useEffect(() => {
    let cancelled = false
    api.recap.getDigest(gameId, handNumber)
      .then(d => { if (!cancelled) setDigest(d) })
      .catch(err => { if (!cancelled) setError(err.status === 404 ? 'Recap not available.' : 'Failed to load recap.') })
    return () => { cancelled = true }
  }, [gameId, handNumber])

  if (error) return <div className="recap-shell"><p>{error}</p></div>
  if (!digest) return <div className="recap-shell"><p>Loading…</p></div>

  function onCardClick(seq) {
    const base = `/recap/${gameId}/${handNumber}/replay`
    onNavigate(seq != null ? `${base}?seq=${seq}` : base)
  }

  const dateStr = digest.completedAt ? new Date(digest.completedAt).toLocaleString() : ''

  return (
    <div className="recap-shell">
      <div className="recap-header">
        <h1>Hand {digest.handNumber} Recap</h1>
        <div className="sub">Game #{digest.gameId}{dateStr && ` · played ${dateStr}`}</div>
      </div>
      <MetaStrip digest={digest} />
      {digest.variant === 'no_pick' && (
        <p className="recap-no-pick">Everyone passed. Stakes doubled for the next hand.</p>
      )}
      {digest.variant === 'misdeal' && <MisdealBody digest={digest} />}
      {digest.variant !== 'no_pick' && digest.variant !== 'misdeal' && (
        <RecapBody digest={digest} onCardClick={onCardClick} />
      )}
    </div>
  )
}

// A misdeal has no play and no scores: show who misdealt, every dealt hand,
// and the blind.
function MisdealBody({ digest }) {
  const misdealtName = digest.players.find(p => p.userId === digest.misdeal.userId)?.username ?? digest.misdeal.userId
  return (
    <>
      <p className="recap-misdeal-note">{misdealtName} had no face, no ace, no trump, no points. The hand was dealt again.</p>
      {digest.players.map(p => (
        <div key={p.userId} className="recap-misdeal-hand">
          <div className="group">
            <div className="label">{p.username}</div>
            <div className="cards">{(digest.dealt[p.userId] ?? []).map(id => <CardStatic key={id} id={id} />)}</div>
          </div>
        </div>
      ))}
      <BlindStrip blind={digest.blind} pickerBuried={null} label="Blind" />
    </>
  )
}

function RecapBody({ digest, onCardClick }) {
  return (
    <>
      <BlindStrip blind={digest.blind} pickerBuried={digest.pickerBuried} />
      <TrickTable digest={digest} onCardClick={onCardClick} />
      <div className="recap-legend">
        <span>Green outline = trick winner · Yellow outline = led the trick · Click a card to open the step-by-step replay at that point</span>
      </div>
      <ScoresList digest={digest} />
    </>
  )
}
