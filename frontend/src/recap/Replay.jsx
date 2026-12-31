import { useEffect, useMemo, useState } from 'react'
import './recap.css'
import '../pages/game/game.css'
import Table from '../table/Table.jsx'
import Button from '../ui/Button.jsx'
import CardTile from '../ui/CardTile.jsx'
import { api } from '../lib/api.js'
import { sortCards, toCard } from '../lib/cards.js'
import { words } from '../lib/wording.js'
import { buildSeats, calledText } from '../game/tableModel.js'
import { replayActions } from '../../../shared/actionReplay.js'
import { describePlay } from './describePlay.js'

const SPEEDS = [{ label: '1×', ms: 1000 }, { label: '2×', ms: 500 }, { label: '4×', ms: 250 }]

/** One finished hand, step by step, on the same table as the game. */
export default function Replay({ gameId, handNumber, startSeq = null }) {
  const [data, setData] = useState(null)     // { digest, rows }
  const [error, setError] = useState(null)
  const [index, setIndex] = useState(0)

  useEffect(() => {
    let cancelled = false
    Promise.all([api.recap.getDigest(gameId, handNumber), api.recap.getActions(gameId, handNumber)])
      .then(([digest, { actions }]) => {
        if (cancelled) return
        const rows = actions.map(a => ({
          type: a.type, seq: a.seq,
          user_id: a.userId ? Number(a.userId) : null,
          payload_json: a.payload ? JSON.stringify(a.payload) : null,
        }))
        setData({ digest, rows })
        if (startSeq != null) setIndex(Math.max(0, rows.findIndex(r => r.seq === startSeq)))
      })
      .catch(err => { if (!cancelled) setError(err.status === 404 ? words.replay.missing : words.replay.failed) })
    return () => { cancelled = true }
  }, [gameId, handNumber, startSeq])

  // The state after every step, worked out once.
  const states = useMemo(() => {
    if (!data) return []
    return data.rows.map((_, i) => replayActions(data.rows.slice(0, i + 1)))
  }, [data])

  if (error) return <p role="alert">{error}</p>
  if (!data || states.length === 0) return <p className="soft">{words.loading}</p>

  const { digest, rows } = data
  const state = states[index]
  const action = rows[index]
  const done = state.tricks.length
  const showsFinished = state.currentTrick.length === 0 && done > 0
  const trick = showsFinished ? state.tricks[done - 1].plays.slice(0, 5) : state.currentTrick
  const players = digest.players.map(p => ({ user_id: p.userId, username: p.username, seat: p.seat, is_bot: p.isBot }))
  let actor = null
  if (action.user_id != null) actor = String(action.user_id)
  // A recap hides nothing: the partner is marked as soon as they are called, and
  // the under card is face up.
  const seats = buildSeats({ players, state: { ...state, partnerRevealed: true, reveal_partner: true }, viewerId: null, adminUserId: null, trick, turnUserId: actor })
    .map(({ today, lifetime, ...seat }) => {
      const play = trick.find(p => p.userId === seat.userId)
      if (!play?.faceDown) return seat
      return { ...seat, card: play.card.id, tag: words.under }
    })
  const called = calledText(state, id => digest.players.find(p => p.userId === id)?.username ?? id)
  const trickEnds = states.flatMap((s, i) => (i > 0 && s.tricks.length > states[i - 1].tricks.length ? [i] : []))

  return (
    <div className="replay">
      <div className="replay-main">
        <Table seats={seats} markWinner slots={digest.variant !== 'misdeal'} />
        <p className="replay-now">
          <b>{done > 0 || state.currentTrick.length > 0 ? words.trickOf(Math.min(6, showsFinished ? done : done + 1)) : ' '}</b><br />
          <span className="numbers">{words.replay.action(index, rows.length - 1)} · {describePlay(action, digest.players)}</span>
          {called?.card && <><br />{words.called} {called.card}{called.under && ` ${words.under}`}</>}
          {called?.text && <><br />{[called.name, called.text].filter(Boolean).join(' ')}</>}
        </p>
        <Controls index={index} last={rows.length - 1} trickEnds={trickEnds} onJump={setIndex} />
      </div>
      <Hands digest={digest} state={state} trick={trick} actor={actor} />
      <details>
        <summary>{words.replay.engine}</summary>
        <p>{words.replay.phase}: <b>{state.phase}</b></p>
        <p>{words.replay.lastAction}: <b>{action.type}</b></p>
      </details>
    </div>
  )
}

// Every hand as tiles. The picker's includes the blind and leaves out what was
// buried, because those are the cards they played with.
function Hands({ digest, state, trick, actor }) {
  const played = new Set([...state.tricks.flatMap(t => t.plays), ...state.currentTrick].map(p => p.card.id))
  const onTable = new Set(trick.map(p => p.card.id))
  const buried = new Set(digest.pickerBuried ?? [])
  const handOf = id => {
    const dealt = digest.dealt[id] ?? []
    if (id !== digest.picker?.userId || !digest.blind) return dealt
    return [...dealt, ...digest.blind].filter(c => !buried.has(c))
  }
  return (
    <ul className="hands-list replay-hands">
      {digest.players.map(p => (
        <li key={p.userId} className={p.userId === actor ? 'is-turn' : undefined}>
          <span className="truncate small" data-may-truncate>{p.username}</span>
          <div className="tiles">
            {sortCards(handOf(p.userId).map(toCard)).map(({ id }) => {
              const tile = <CardTile key={id} id={id} faded={played.has(id) && !onTable.has(id)} />
              if (state.underCard?.id !== id) return tile
              return <span key={id} className="tile-under">{tile}{words.under}</span>
            })}
          </div>
        </li>
      ))}
    </ul>
  )
}

function Controls({ index, last, trickEnds, onJump }) {
  const [running, setRunning] = useState(false)
  const [speed, setSpeed] = useState(0)
  const atStart = index <= 0
  const atEnd = index >= last

  useEffect(() => {
    if (!running) return
    if (atEnd) {
      setRunning(false)
      return
    }
    const timer = setTimeout(() => onJump(index + 1), SPEEDS[speed].ms)
    return () => clearTimeout(timer)
  }, [running, index, atEnd, speed, onJump])

  const w = words.replay
  return (
    <>
      <div className="replay-controls">
        <Button disabled={atStart} onClick={() => onJump(0)}>{w.start}</Button>
        <Button disabled={atStart} onClick={() => onJump(trickEnds.findLast(i => i < index) ?? 0)}>{w.prevTrick}</Button>
        <Button disabled={atStart} onClick={() => onJump(index - 1)}>{w.back}</Button>
        <Button disabled={atEnd} kind="primary" onClick={() => onJump(index + 1)}>{w.step}</Button>
        <Button disabled={atEnd} onClick={() => onJump(trickEnds.find(i => i > index) ?? last)}>{w.nextTrick}</Button>
        <Button disabled={atEnd} onClick={() => onJump(last)}>{w.end}</Button>
        <Button disabled={atEnd} onClick={() => setRunning(r => !r)}>{running ? w.pause : w.auto}</Button>
        <select aria-label={w.speed} value={speed} onChange={e => setSpeed(Number(e.target.value))}>
          {SPEEDS.map((s, i) => <option key={s.label} value={i}>{s.label}</option>)}
        </select>
      </div>
      <input className="replay-position" type="range" aria-label={w.position} min={0} max={last} value={index} onChange={e => onJump(Number(e.target.value))} />
    </>
  )
}
