import { useState, useEffect } from 'react'
import Button from '../../ui/Button.jsx'
import CardTile from '../../ui/CardTile.jsx'
import { sortCards } from '../../lib/cards.js'
import { words } from '../../lib/wording.js'
import { arrangeSeats } from '../../game/tableModel.js'

const TICK_MS = 250

function endTimeFor(state) {
  return { handNumber: state.handNumber, endsAt: Date.now() + (state.misdeal?.secondsLeft ?? 0) * 1000 }
}

/**
 * A misdealt hand: every player's cards and the blind face up, one row each,
 * the misdealt row marked, and a countdown until anyone seated may deal again.
 *
 * The server sends the seconds left rather than a time, so client clocks never
 * matter. The end time is fixed locally the first time a hand number appears;
 * later polls for the same hand do not restart it. Each tick recomputes the
 * remaining time from that end time, so a tab that slept catches up at once.
 */
export default function MisdealTable({ state, players, viewerId, canRedeal, onRedeal, busy, error = null }) {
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

  const secondsLeft = Math.max(0, Math.ceil((endsAt - now) / 1000))
  const timeIsUp = secondsLeft === 0

  useEffect(() => {
    if (timeIsUp) return
    const timer = setInterval(() => setNow(Date.now()), TICK_MS)
    return () => clearInterval(timer)
  }, [timeIsUp, endsAt])

  const misdealtId = String(state.misdeal?.userId)
  const seated = arrangeSeats(players, viewerId).filter(Boolean)
  const misdealtName = seated.find(p => String(p.user_id) === misdealtId)?.username ?? misdealtId

  let footer = <p>{words.waitingForRedeal}</p>
  if (!timeIsUp) footer = <p className="numbers">{words.dealAgainIn(secondsLeft)}</p>
  else if (canRedeal) footer = <Button kind="attention" onClick={onRedeal} busy={busy}>{words.dealAgain}</Button>

  return (
    <div className="misdeal">
      <h2>{words.misdealHeading(misdealtName)}</h2>
      {seated.map(p => {
        const uid = String(p.user_id)
        return <Row key={uid} name={p.username} cards={state.hands?.[uid]} misdealt={uid === misdealtId} />
      })}
      <Row name={words.blind} cards={state.blind} />
      <div className="misdeal-foot">
        {footer}
        {error && <p className="error-text" role="alert">{error}</p>}
      </div>
    </div>
  )
}

function Row({ name, cards, misdealt = false }) {
  let className = 'misdeal-row'
  if (misdealt) className += ' is-misdealt'
  return (
    <div className={className} role="group" aria-label={name}>
      <div>
        <div className="truncate small" data-may-truncate><b>{name}</b></div>
        {misdealt && <span className="mark">{words.misdealt}</span>}
      </div>
      <div className="tiles">{sortCards(cards ?? []).map(card => <CardTile key={card.id} id={card.id} />)}</div>
    </div>
  )
}
