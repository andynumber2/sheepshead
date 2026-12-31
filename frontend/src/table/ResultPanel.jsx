import Button from '../ui/Button.jsx'
import { words, signed } from '../lib/wording.js'
import { resultHeadline, resultReasons, schwanzerRanking } from '../game/resultText.js'

// How the hand ended. It stays until the player closes it.
export default function ResultPanel({ result, viewerId, nextLabel, onNext, onSeeHand, onHistory }) {
  const { digest, missed } = result
  const { players, scores } = digest
  const nameOf = id => (id === viewerId ? words.you : players.find(p => p.userId === id)?.username ?? id)
  const reasons = resultReasons(digest.result)
  return (
    <section className="result" aria-labelledby="result-title">
      {digest.result.kind === 'schwanzer' && <p>{words.everyonePassed}</p>}
      <h2 id="result-title">{resultHeadline(digest.result, players, viewerId)}</h2>
      {reasons.length > 0 && <p className="result-reasons">{reasons.join(' · ')}</p>}
      {digest.result.kind === 'schwanzer' && <SchwanzerPoints result={digest.result} players={players} viewerId={viewerId} />}
      <ul className="result-scores">
        {players.map(p => (
          <li key={p.userId} data-testid={`change-${nameOf(p.userId)}`}>
            <span className="truncate" data-may-truncate>{nameOf(p.userId)}</span>
            <b className="numbers">{signed(scores.find(s => s.userId === p.userId)?.scoreDelta ?? 0)}</b>
          </li>
        ))}
      </ul>
      {missed > 0 && <button type="button" className="link-button" onClick={onHistory}>{words.missed(missed)}</button>}
      <div className="result-buttons">
        <Button onClick={onSeeHand}>{words.seeHand}</Button>
        <Button kind="primary" onClick={onNext}>{nextLabel}</Button>
      </div>
    </section>
  )
}

// Nobody picked: says what that means for the next cards, and waits to be read.
export function NoPickPanel({ notice, onClose }) {
  let text = words.leasterStarts
  let close = words.done
  if (notice.kind === 'doubler') {
    text = words.doublerNext(notice.times)
    close = words.nextHand
  }
  return (
    <section className="result" aria-labelledby="no-pick-title">
      <h2 id="no-pick-title">{words.everyonePassed}</h2>
      <p className="no-pick-text">{text}</p>
      <div className="result-buttons"><Button kind="primary" onClick={onClose}>{close}</Button></div>
    </section>
  )
}

// Everyone's points, highest first: how close it was matters as much as who lost.
export function SchwanzerPoints({ result, players, viewerId }) {
  return (
    <div className="schwanzer">
      <h3 className="small">{words.schwanzerPoints}</h3>
      <ol>
        {schwanzerRanking(result, players, viewerId).map(r => (
          <li key={r.userId} data-testid={`schwanzer-${r.userId}`} className={result.loserIds.includes(r.userId) ? 'is-loser' : undefined}>
            <span className="truncate" data-may-truncate>{r.name}</span> <b className="numbers">{r.points}</b>
          </li>
        ))}
      </ol>
    </div>
  )
}
