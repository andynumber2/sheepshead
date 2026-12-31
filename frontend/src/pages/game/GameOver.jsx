import './game.css'
import Button from '../../ui/Button.jsx'
import ScoresList from './ScoresList.jsx'
import HandRecap from '../../recap/HandRecap.jsx'
import { words } from '../../lib/wording.js'

// The end of the game, or of this player's part in it: scores when the game is
// over, and how the last hand ended.
export default function GameOver({ title, text = null, players = null, gameId, handNumber, viewerId, onNavigate }) {
  const openReplay = seq => onNavigate(`/recap/${gameId}/${handNumber}/replay${seq == null ? '' : `?seq=${seq}`}`)
  return (
    <main className="page">
      <header className="stack">
        <h1>{title}</h1>
        {text && <p>{text}</p>}
        <div><Button kind="primary" onClick={() => onNavigate('/lobby')}>{words.backToLobby}</Button></div>
      </header>
      {players && <section className="panel"><ScoresList players={[...players].sort((a, b) => (b.score ?? 0) - (a.score ?? 0))} title={words.finalScores} /></section>}
      {handNumber && <HandRecap gameId={gameId} handNumber={handNumber} viewerId={viewerId} onReplay={openReplay} />}
    </main>
  )
}
