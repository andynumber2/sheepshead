import './game.css'
import Button from '../../ui/Button.jsx'
import CardTile from '../../ui/CardTile.jsx'
import { sortCards } from '../../lib/cards.js'
import { words } from '../../lib/wording.js'
import { withUnderCard } from '../../game/turns.js'

// For a site admin in a test game: undo, and every hand as a list.
export default function TestControls({ state, players, turnUserId, showHands, busy, onAct }) {
  const canUndo = state.phase === 'playing' && (state.currentTrick.length > 0 || state.tricks.length > 0)
  return (
    <section className="stack">
      <h2>{words.testControls}</h2>
      {showHands && (
        <>
          <h3>{words.allHands}</h3>
          <ul className="hands-list">
            {players.filter(p => p.seat !== null).map(p => {
              const uid = String(p.user_id)
              return (
                <li key={uid} className={uid === turnUserId ? 'is-turn' : undefined}>
                  <span className="truncate small" data-may-truncate>{p.username}</span>
                  <div className="tiles">{sortCards(withUnderCard(state, uid, state.hands[uid] ?? [])).map(c => <CardTile key={c.id} id={c.id} />)}</div>
                </li>
              )
            })}
          </ul>
        </>
      )}
      <div className="menu-buttons">
        <Button onClick={() => onAct('rewind_play', {})} disabled={!canUndo || busy}>{words.undoCard}</Button>
        <Button onClick={() => onAct('rewind_trick', {})} disabled={!canUndo || busy}>{words.undoTrick}</Button>
      </div>
    </section>
  )
}
