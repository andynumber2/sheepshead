import { useEffect, useState } from 'react'
import './recap.css'
import Button from '../ui/Button.jsx'
import CardTile from '../ui/CardTile.jsx'
import { SchwanzerPoints } from '../table/ResultPanel.jsx'
import { api } from '../lib/api.js'
import { sortCards, toCard } from '../lib/cards.js'
import { words, signed } from '../lib/wording.js'
import { resultHeadline, resultReasons } from '../game/resultText.js'
import { useWide } from '../game/useWide.js'

const nameIn = players => id => players.find(p => p.userId === id)?.username ?? id

/**
 * The full recap of one finished hand.
 * viewerId - shows this player as "You", or null
 * embedded - open over the table, which already has a title
 * onReplay - called with the action number of a pressed card, or null for the start
 */
export default function HandRecap({ gameId, handNumber, viewerId = null, embedded = false, onReplay }) {
  const [digest, setDigest] = useState(null)
  const [error, setError] = useState(null)

  useEffect(() => {
    let cancelled = false
    setDigest(null)
    setError(null)
    api.recap.getDigest(gameId, handNumber)
      .then(d => { if (!cancelled) setDigest(d) })
      .catch(err => { if (!cancelled) setError(err.status === 404 ? words.recap.missing : words.recap.failed) })
    return () => { cancelled = true }
  }, [gameId, handNumber])

  if (error) return <p role="alert">{error}</p>
  if (!digest) return <p className="soft">{words.loading}</p>

  let played = ''
  if (digest.completedAt) played = new Date(digest.completedAt).toLocaleString()
  return (
    <section className="recap">
      <header>
        {!embedded && <h2>{words.handRecap(digest.handNumber)}</h2>}
        <p className="soft small">{words.recap.playedOn(digest.gameId, played)}</p>
      </header>
      <Body digest={digest} viewerId={viewerId} onReplay={onReplay} />
    </section>
  )
}

function Body({ digest, viewerId, onReplay }) {
  if (digest.variant === 'no_pick') return <p>{words.recap.passed}</p>
  if (digest.variant === 'misdeal') return <Misdeal digest={digest} />
  const { result, players, tricks, pickerBuried } = digest
  const isSchwanzer = digest.variant === 'schwanzer'
  return (
    <>
      {result && (
        <div>
          <h3>{resultHeadline(result, players, viewerId)}</h3>
          <p>{resultReasons(result).join(' · ')}</p>
        </div>
      )}
      {result?.kind === 'schwanzer' && <SchwanzerPoints result={result} players={players} viewerId={viewerId} />}
      {digest.picker && <Facts digest={digest} />}
      {isSchwanzer && <DealtHands digest={digest} />}
      <div className="recap-groups">
        {digest.blind && !isSchwanzer && <Cards title={words.recap.blindPickedUp} ids={digest.blind} />}
        {pickerBuried?.length > 0 && <Cards title={words.recap.pickerBuried} ids={pickerBuried} />}
      </div>
      {tricks.length > 0 && <Tricks digest={digest} onReplay={onReplay} />}
      <Scores digest={digest} />
    </>
  )
}

// A misdeal has no play and no scores: who misdealt, every dealt hand, and the blind.
function Misdeal({ digest }) {
  return (
    <>
      <p>{words.recap.misdealt(nameIn(digest.players)(digest.misdeal.userId))}</p>
      <DealtHands digest={digest} />
    </>
  )
}

// Every dealt hand and the blind, for a hand in which nobody picked.
function DealtHands({ digest }) {
  return (
    <div className="recap-hands">
      {digest.players.map(p => <Cards key={p.userId} title={p.username} ids={digest.dealt[p.userId] ?? []} />)}
      <Cards title={words.blind} ids={digest.blind} />
    </div>
  )
}

function Cards({ title, ids }) {
  return (
    <div role="group" aria-label={title}>
      <h3>{title}</h3>
      <div className="tiles">{sortCards(ids.map(toCard)).map(card => <CardTile key={card.id} id={card.id} />)}</div>
    </div>
  )
}

function Facts({ digest }) {
  const nameOf = nameIn(digest.players)
  return (
    <dl className="recap-facts" data-testid="recap-facts">
      <div><dt>{words.marks.picker}</dt><dd>{nameOf(digest.picker.userId)}</dd></div>
      {digest.calledCard && <div><dt>{words.recap.calledCard}</dt><dd><CardTile id={digest.calledCard} /></dd></div>}
      {!digest.calledCard && <div><dt>{words.recap.calledCard}</dt><dd>{words.playingAlone}</dd></div>}
      {digest.partner && <div><dt>{words.marks.partner}</dt><dd>{nameOf(digest.partner.userId)}</dd></div>}
    </dl>
  )
}

// On a phone, one row per trick in the order the cards were played, so the page
// never scrolls sideways. On desktop, a table with a column per player.
function Tricks({ digest, onReplay }) {
  const wide = useWide()
  return (
    <section className="stack">
      <div className="page-head">
        <h3>{words.recap.tricks}</h3>
        <Button onClick={() => onReplay(null)}>{words.recap.openReplay}</Button>
      </div>
      {wide ? <TrickTable digest={digest} onReplay={onReplay} /> : <TrickRows digest={digest} onReplay={onReplay} />}
      <p className="soft small">{words.recap.openHint}</p>
    </section>
  )
}

function TrickRows({ digest, onReplay }) {
  const nameOf = nameIn(digest.players)
  return (
    <ol className="recap-tricks">
      {digest.tricks.map(trick => (
        <li key={trick.trickNumber}>
          <h4><span>{words.recap.trick(trick.trickNumber)}</span><span>{words.points(trick.cardPoints)}</span></h4>
          <ol>
            {playsOf(trick).map(play => (
              <li key={play.userId}>
                <button type="button" className="recap-play" onClick={() => onReplay(play.seq)}>
                  <CardTile id={play.card} winning={play.userId === trick.winnerUserId} />
                  {play.under && <span className="recap-under">{words.under}</span>}
                  <span className="truncate" data-may-truncate>{nameOf(play.userId)}</span>
                </button>
              </li>
            ))}
          </ol>
        </li>
      ))}
    </ol>
  )
}

// A leaster's blind joins the last trick for its points, with no action of its own.
const playsOf = trick => trick.plays.filter(p => p.seq !== null)

function TrickTable({ digest, onReplay }) {
  const { players, tricks, picker, partner } = digest
  const roleOf = id => {
    if (id === picker?.userId) return 'picker'
    if (id === partner?.userId) return 'partner'
    return null
  }
  return (
    <div className="recap-table-wrap">
      <table className="recap-table recap-tricks-table">
        <thead>
          <tr>
            <td />
            {players.map(p => {
              const role = roleOf(p.userId)
              return <th key={p.userId} scope="col">{p.username}{role && <><br /><span className={`mark mark-${role}`}>{words.marks[role]}</span></>}</th>
            })}
            <th scope="col">{words.recap.pointsShort}</th>
          </tr>
        </thead>
        <tbody>
          {tricks.map(trick => (
            <tr key={trick.trickNumber}>
              <th scope="row">{words.recap.trick(trick.trickNumber)}</th>
              {players.map(p => {
                const play = playsOf(trick).find(pl => pl.userId === p.userId)
                if (!play) return <td key={p.userId} />
                return (
                  <td key={p.userId} className={p.userId === trick.leaderUserId ? 'led' : undefined}>
                    <button type="button" className="recap-play" onClick={() => onReplay(play.seq)}>
                      <CardTile id={play.card} winning={p.userId === trick.winnerUserId} />
                      {play.under && <span className="recap-under">{words.under}</span>}
                    </button>
                  </td>
                )
              })}
              <td className="numbers">{trick.cardPoints}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Scores({ digest }) {
  const nameOf = nameIn(digest.players)
  const roleOf = id => {
    if (id === digest.picker?.userId) return ` (${words.marks.picker.toLowerCase()})`
    if (id === digest.partner?.userId) return ` (${words.marks.partner.toLowerCase()})`
    return ''
  }
  const isSchwanzer = digest.variant === 'schwanzer'
  return (
    <table className="recap-scores">
      <caption>{words.recap.final}</caption>
      <tbody>
        {digest.scores.map(s => (
          <tr key={s.userId}>
            <th scope="row">{nameOf(s.userId)}{roleOf(s.userId)}</th>
            <td>{words.points(isSchwanzer && digest.result ? digest.result.schwanzerPoints[s.userId] : s.cardPoints)}</td>
            <td><b>{signed(s.scoreDelta)}</b></td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
