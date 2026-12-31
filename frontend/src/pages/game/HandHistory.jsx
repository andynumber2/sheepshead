import { useEffect, useState } from 'react'
import './game.css'
import Button from '../../ui/Button.jsx'
import { api } from '../../lib/api.js'
import { resolveLogNames } from '../../lib/logNames.js'
import { cardLabel } from '../../lib/cards.js'
import { words } from '../../lib/wording.js'
import { historyLine } from '../../game/resultText.js'

const HAND_ENDS = /^--- Hand \d+ complete ---$/
const CARD_ID = /\b(10|[AKQJ789])([CSHD])\b/g
const CARD_PLAY = / played |won the trick\.$/

// What happened in the current hand besides card plays. The stored log runs
// through the whole game, so only the lines after the last finished hand count.
export function thisHandLines(state, players) {
  const log = state?.log ?? []
  let start = 0
  log.forEach((line, i) => { if (HAND_ENDS.test(line)) start = i + 1 })
  // Cards first: a player may be named like one.
  const lines = log.slice(start).filter(line => !CARD_PLAY.test(line)).map(line => line.replace(CARD_ID, id => cardLabel(id)))
  return resolveLogNames(lines, players)
}

export default function HandHistory({ gameId, state, players, viewerId, onOpenHand }) {
  const [hands, setHands] = useState(null)
  const [more, setMore] = useState(false)
  const [failed, setFailed] = useState(false)
  const [loading, setLoading] = useState(false)

  async function load(before) {
    setFailed(false)
    setLoading(true)
    try {
      const page = await api.recap.listHands(gameId, before)
      setHands(known => [...(before ? known : []), ...page.hands])
      setMore(page.more)
    } catch {
      setFailed(true)
    } finally {
      setLoading(false)
    }
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load() }, [gameId])

  const lines = thisHandLines(state, players)
  return (
    <div className="menu">
      {state && (
        <section className="stack">
          <h3>{words.thisHand}</h3>
          {lines.length === 0 && <p className="soft">{words.nothingYet}</p>}
          <ul className="stack small">{lines.map((line, i) => <li key={i}>{line}</li>)}</ul>
        </section>
      )}
      <section className="stack">
        <h3>{words.finishedHands}</h3>
        {!hands && !failed && <p className="soft">{words.loading}</p>}
        {hands?.length === 0 && <p className="soft">{words.noHands}</p>}
        <ul className="history-lines">
          {(hands ?? []).map(hand => (
            <li key={hand.handNumber}>
              <Button onClick={() => onOpenHand(hand.handNumber)}>{historyLine(hand, viewerId)}</Button>
            </li>
          ))}
        </ul>
        {failed && (
          <div className="row">
            <p className="error-text" role="alert">{words.historyFailed}</p>
            <Button busy={loading} onClick={() => load(hands?.at(-1)?.handNumber)}>{words.tryAgain}</Button>
          </div>
        )}
        {more && !failed && <Button busy={loading} onClick={() => load(hands.at(-1).handNumber)}>{words.earlierHands}</Button>}
      </section>
    </div>
  )
}
