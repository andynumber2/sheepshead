import CardFace from '../ui/CardFace.jsx'
import Button from '../ui/Button.jsx'
import { cardLabel } from '../lib/cards.js'
import { words } from '../lib/wording.js'

// The five cards of the last trick in the order they were played.
export default function LastTrick({ trick, winnerName }) {
  if (!trick) return <p className="trick-line soft">{words.noTricks}</p>
  return (
    <div className="stack">
      <p className="trick-line">{words.lastTrickLine(winnerName, cardLabel(trick.cardId), trick.points)}</p>
      <ol className="trick-cards">
        {trick.plays.map(play => (
          <li key={play.userId}>
            <span className="truncate" data-may-truncate>{play.name}</span>
            <CardFace id={play.cardId} winning={play.userId === trick.winnerId} />
          </li>
        ))}
      </ol>
    </div>
  )
}

export function LastTrickButton({ trick, winnerName, onOpen }) {
  return (
    <Button onClick={onOpen}>
      <span className="truncate" data-may-truncate>{words.lastTrickButton(winnerName, trick.points)}</span>
    </Button>
  )
}
