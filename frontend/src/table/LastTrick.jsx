import CardFace from '../ui/CardFace.jsx'
import Button from '../ui/Button.jsx'
import { cardLabel, UNDER_CARD_ID } from '../lib/cards.js'
import { words } from '../lib/wording.js'

function lineFor({ leaderName, ledCardId, winnerName, cardId, points }) {
  let led = cardLabel(ledCardId)
  if (ledCardId === UNDER_CARD_ID) led = words.theUnderCard
  if (winnerName === leaderName) return words.lastTrickKept(leaderName, led, points)
  return words.lastTrickLine(leaderName, led, winnerName, cardLabel(cardId), points)
}

// The five cards of the last trick in the order they were played.
export default function LastTrick({ trick }) {
  if (!trick) return <p className="trick-line soft">{words.noTricks}</p>
  return (
    <div className="stack">
      <p className="trick-line">{lineFor(trick)}</p>
      <ol className="trick-cards">
        {trick.plays.map(play => (
          <li key={play.userId}>
            <span className="truncate" data-may-truncate>{play.name}</span>
            <span className="trick-role">{play.role && <span className={`mark mark-${play.role}`}>{words.marks[play.role]}</span>}</span>
            <CardFace id={play.cardId} tag={play.userId === trick.winnerId ? words.winningTag : null} />
          </li>
        ))}
      </ol>
    </div>
  )
}

export function LastTrickButton({ trick, onOpen }) {
  return (
    <Button onClick={onOpen}>
      <span className="truncate" data-may-truncate>{words.lastTrickButton(trick.winnerName, trick.points)}</span>
    </Button>
  )
}
