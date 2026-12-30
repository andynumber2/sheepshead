import { useState } from 'react'
import './lobby.css'
import Button from '../../ui/Button.jsx'
import { changesSummary } from '../../options/optionInfo.js'
import { words } from '../../lib/wording.js'

const SEATS = 5

// The one main action a game offers this user, and why it may be unavailable.
function actionFor(game, inAnotherGame) {
  if (game.is_member) return { label: words.rejoin, kind: 'open' }
  if (game.status === 'active') return { label: words.watch, kind: 'open' }
  if (game.player_count >= SEATS) return { label: words.full, disabled: true }
  if (inAnotherGame) return { label: words.join, disabled: true, why: words.leaveFirst }
  return { label: words.join, kind: 'join', primary: true }
}

export default function GameCard({ game, inAnotherGame, canEnd, busy, onOpen, onJoin, onEnd }) {
  const [showMore, setShowMore] = useState(false)
  const action = actionFor(game, inAnotherGame)
  const changes = changesSummary(game.settings)
  const run = action.kind === 'join' ? onJoin : onOpen
  return (
    <li className="panel game-card">
      <div className="game-facts">
        <h3>{game.name}</h3>
        <p className="soft">{words.by(game.created_by_username)}</p>
        <p>{words.playersOf(game.player_count)} · {game.status === 'active' ? words.inProgress : words.open}{game.settings?.is_test_mode && ` · ${words.testGame}`}</p>
        {changes && <p className="soft">{changes}</p>}
      </div>
      <div className="game-action">
        <Button kind={action.primary ? 'primary' : 'plain'} disabled={action.disabled || busy} onClick={run}>{action.label}</Button>
        {action.why && <p>{action.why}</p>}
        {canEnd && <Button kind="quiet" aria-label={words.moreFor(game.name)} aria-expanded={showMore} onClick={() => setShowMore(v => !v)}>⋯</Button>}
      </div>
      {showMore && <div className="game-more"><Button kind="danger" onClick={onEnd}>{words.endGame}</Button></div>}
    </li>
  )
}
