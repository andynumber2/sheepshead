import Button from '../ui/Button.jsx'
import Replay from '../recap/Replay.jsx'
import { words } from '../lib/wording.js'

export default function DetailedReplayPage({ gameId, handNumber, startSeq, onNavigate }) {
  return (
    <main className="page page-wide">
      <header className="page-head">
        <h1>{words.replay.title(handNumber)}</h1>
        <Button onClick={() => onNavigate(`/recap/${gameId}/${handNumber}`)}>{words.replay.backToRecap}</Button>
      </header>
      <Replay gameId={gameId} handNumber={handNumber} startSeq={startSeq} />
    </main>
  )
}
