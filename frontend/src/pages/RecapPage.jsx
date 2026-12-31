import Button from '../ui/Button.jsx'
import HandRecap from '../recap/HandRecap.jsx'
import { words } from '../lib/wording.js'

export default function RecapPage({ gameId, handNumber, onNavigate }) {
  const replay = `/recap/${gameId}/${handNumber}/replay`
  return (
    <main className="page page-wide">
      <div><Button onClick={() => onNavigate('/lobby')}>{words.backToLobby}</Button></div>
      <HandRecap gameId={gameId} handNumber={handNumber} onReplay={seq => onNavigate(seq == null ? replay : `${replay}?seq=${seq}`)} />
    </main>
  )
}
