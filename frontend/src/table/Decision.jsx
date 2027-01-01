import { useState } from 'react'
import { cardPoints } from '@shared/gameEngine.js'
import Button from '../ui/Button.jsx'
import { cardLabel, cardName, isRedSuit, suitOf, toCard } from '../lib/cards.js'
import { words } from '../lib/wording.js'
import { currentTurnPlayer } from '../game/turns.js'
import { callChoices, crackChoice } from '../game/decisions.js'

const CALL_ACTION = { ace: 'call_ace', ten: 'call_ten', king: 'call_king' }

/**
 * What one player has to decide before cards are played, or nothing.
 * lifted    - cards lifted from the hand (for burying and for the under card)
 * underSuit - the suit chosen for an Under call while its card is being chosen
 * suggestion - the bot's choice as a label, such as 'pick' or 'ace:C', or null
 * secondsLeft - how long a crack or recrack is still possible, or 0 without a limit
 */
export default function Decision({ state, userId, lifted, underSuit, setUnderSuit, onAct, busy = false, suggestion = null, secondsLeft = 0 }) {
  const isTurn = currentTurnPlayer(state) === userId
  const shared = { state, userId, lifted, onAct, busy, suggestion }
  if (state.phase === 'picking' && isTurn) return <PickOrPass {...shared} />
  if (state.phase === 'burying' && isTurn) return <Bury {...shared} />
  if (state.phase === 'calling' && isTurn) {
    if (underSuit) return <PlaceUnder {...shared} underSuit={underSuit} setUnderSuit={setUnderSuit} />
    return <Call {...shared} setUnderSuit={setUnderSuit} />
  }
  const choice = crackChoice(state, userId)
  if (!choice) return null
  return (
    <>
      <Button kind="primary" onClick={() => onAct(choice)} disabled={busy}>{words[choice]}</Button>
      {secondsLeft > 0 && <p className="numbers">{words.secondsLeft(secondsLeft)}</p>}
    </>
  )
}

function PickOrPass({ state, userId, onAct, busy, suggestion }) {
  const blitzes = (state.potentialBlitzes ?? []).filter(b => b.userId === userId)
  let rowClass = 'prompt-row'
  if (blitzes.length > 0) rowClass += ' is-crowded'
  return (
    <div className={rowClass}>
      {blitzes.map(({ type }) => (
        <Button key={type} onClick={() => onAct('blitz', { type })} disabled={busy} suggested={suggestion === `blitz:${type}`}>{words.blitz[type]}</Button>
      ))}
      <Button onClick={() => onAct('pass')} disabled={busy} suggested={suggestion === 'pass'}>{words.pass}</Button>
      <Button kind="primary" onClick={() => onAct('pick')} disabled={busy} suggested={suggestion === 'pick'}>{words.pick}</Button>
    </div>
  )
}

function Bury({ lifted, onAct, busy }) {
  const ready = lifted.length === 2
  let label = words.bury
  if (ready) label = words.buryCards(...lifted.map(cardLabel))
  const points = lifted.reduce((sum, id) => sum + cardPoints(toCard(id)), 0)
  return (
    <>
      <p>{words.chosen(lifted.length, points)}</p>
      <Button kind="primary" onClick={() => onAct('bury', { cardIds: lifted })} disabled={!ready || busy}>{label}</Button>
    </>
  )
}

function Call({ state, userId, setUnderSuit, onAct, busy, suggestion }) {
  const [asking, setAsking] = useState(false)
  const { mode, cardIds, underSuits } = callChoices(state, state.hands[userId])

  if (asking) {
    return (
      <>
        <p>{words.aloneQuestion}</p>
        <div className="prompt-row">
          <Button onClick={() => setAsking(false)} disabled={busy}>{words.back}</Button>
          <Button kind="primary" onClick={() => onAct('go_alone')} disabled={busy}>{words.alone}</Button>
        </div>
      </>
    )
  }

  let explain = words.holderIsPartner.ace
  if (mode !== 'ace') explain = words.mustCall[mode]
  if (underSuits.length > 0) explain = words.underNeeded
  if (cardIds.length === 0 && underSuits.length === 0) explain = words.noCall
  const isSuggested = suit => suggestion === `${mode}:${suit}`
  return (
    <>
      <p className="long">{explain}</p>
      <div className="prompt-row">
        {cardIds.map(id => (
          <CallTile key={id} id={id} onClick={() => onAct(CALL_ACTION[mode], { suit: suitOf(id) })} disabled={busy} suggested={isSuggested(suitOf(id))} />
        ))}
        {underSuits.map(suit => (
          <CallTile key={suit} id={`A${suit}`} under onClick={() => setUnderSuit(suit)} disabled={busy} suggested={isSuggested(suit)} />
        ))}
        <Button onClick={() => setAsking(true)} disabled={busy} suggested={suggestion === 'go_alone'}>{words.alone}</Button>
      </div>
    </>
  )
}

function CallTile({ id, under = false, suggested, ...button }) {
  const classes = ['call-tile']
  if (isRedSuit(id)) classes.push('is-red')
  if (suggested) classes.push('is-suggested')
  let label = words.callCard(cardName(id))
  if (under) label += ` ${words.under}`
  if (suggested) label += `, ${words.suggested}`
  return (
    <button type="button" className={classes.join(' ')} {...button}>
      <span className="visually-hidden">{label}</span>
      <span aria-hidden="true">
        {suggested && <span className="suggested-mark">{words.suggested}</span>}
        {cardLabel(id)}
        {under && <small>{words.under}</small>}
      </span>
    </button>
  )
}

function PlaceUnder({ lifted, underSuit, setUnderSuit, onAct, busy }) {
  return (
    <>
      <p className="long">{words.underExplain}</p>
      <div className="prompt-row">
        <Button onClick={() => setUnderSuit(null)} disabled={busy}>{words.back}</Button>
        <Button kind="primary" onClick={() => onAct('call_ace_under', { suit: underSuit, underCardId: lifted[0] })} disabled={busy || lifted.length !== 1}>{words.confirm}</Button>
      </div>
    </>
  )
}
