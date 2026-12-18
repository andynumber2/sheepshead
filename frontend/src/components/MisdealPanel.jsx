import { useState, useEffect } from 'react'
import Card from './Card.jsx'

const TICK_MS = 250

function endTimeFor(state) {
  return { handNumber: state.handNumber, endsAt: Date.now() + (state.misdeal?.secondsLeft ?? 0) * 1000 }
}

function secondsUntil(endsAt, now) {
  return Math.max(0, Math.ceil((endsAt - now) / 1000))
}

function countdownText(seconds) {
  if (seconds === 1) return 'You can deal again in 1 second'
  return `You can deal again in ${seconds} seconds`
}

/**
 * Shows a misdealt hand: every player's six cards and the blind face up, the
 * misdealt row marked, and a countdown until anyone seated may deal again.
 *
 * The server sends the seconds left rather than a time, so client clocks never
 * matter. The end time is fixed locally the first time a hand number appears;
 * later polls for the same hand do not restart it. Each tick recomputes the
 * remaining time from that end time, so a tab that slept catches up at once.
 */
export default function MisdealPanel({ state, players, canRedeal, onRedeal, busy, error = null }) {
  const [deadline, setDeadline] = useState(() => endTimeFor(state))
  const [now, setNow] = useState(() => Date.now())

  // A new misdeal (new hand number) gets a fresh end time. Set during render so
  // the first paint of the new hand already shows the full countdown.
  let { endsAt } = deadline
  if (deadline.handNumber !== state.handNumber) {
    const next = endTimeFor(state)
    endsAt = next.endsAt
    setDeadline(next)
    setNow(Date.now())
  }

  const secondsLeft = secondsUntil(endsAt, now)
  const timeIsUp = secondsLeft === 0

  useEffect(() => {
    if (timeIsUp) return
    const timer = setInterval(() => setNow(Date.now()), TICK_MS)
    return () => clearInterval(timer)
  }, [timeIsUp, endsAt])

  const misdealtId = String(state.misdeal?.userId)
  const seated = [...players].sort((a, b) => a.seat - b.seat)
  const misdealtName = seated.find(p => String(p.user_id) === misdealtId)?.username ?? misdealtId

  let footer
  if (secondsLeft > 0) {
    footer = <p className="misdeal-countdown">{countdownText(secondsLeft)}</p>
  } else if (canRedeal) {
    footer = <button onClick={onRedeal} disabled={busy} aria-busy={busy}>Deal again</button>
  } else {
    footer = <p className="misdeal-countdown">Waiting for a player to deal again</p>
  }

  return (
    <div className="misdeal-panel">
      <h3>Misdeal: {misdealtName} has no face, no ace, no trump, no points</h3>
      {seated.map(p => {
        const uid = String(p.user_id)
        const isMisdealt = uid === misdealtId
        let rowClass = 'misdeal-row'
        if (isMisdealt) rowClass += ' misdeal-row-misdealt'
        return (
          <div key={uid} className={rowClass}>
            <div className="misdeal-row-label">
              <span className="misdeal-row-name">{p.username}</span>
              {isMisdealt && <span className="misdeal-tag">Misdealt</span>}
            </div>
            <div className="misdeal-cards">
              {(state.hands?.[uid] ?? []).map(card => <Card key={card.id} card={card} />)}
            </div>
          </div>
        )
      })}
      <div className="misdeal-row">
        <div className="misdeal-row-label"><span>Blind</span></div>
        <div className="misdeal-cards">
          {(state.blind ?? []).map(card => <Card key={card.id} card={card} />)}
        </div>
      </div>
      <div className="misdeal-footer">
        {footer}
        {error && <p className="misdeal-error" role="alert">{error}</p>}
      </div>
    </div>
  )
}
