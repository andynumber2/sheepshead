import './game.css'
import Button from '../../ui/Button.jsx'
import { words } from '../../lib/wording.js'

// A page with one message and the way back to the lobby.
export default function Notice({ title, children, onNavigate }) {
  return (
    <main className="game-page">
      <h1>{title}</h1>
      {children}
      <Button kind="primary" onClick={() => onNavigate('/lobby')}>{words.backToLobby}</Button>
    </main>
  )
}
