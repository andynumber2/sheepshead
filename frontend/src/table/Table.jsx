import './table.css'
import NamePlate from '../ui/NamePlate.jsx'
import CardFace from '../ui/CardFace.jsx'
import { words, signed } from '../lib/wording.js'

const SHORT_MARK = { dealer: 'D', admin: '★', blitz: 'Blitz' }

/**
 * Five seats around an oval. It draws what it is given and knows nothing about
 * games: the live table, watching, the waiting room, and the replay all use it.
 *
 * seats   - from buildSeats: five entries, the bottom seat first
 * markWinner - whether the card winning the trick is outlined. Not during play:
 *           players work that out themselves
 * slots   - whether an empty place for a card is drawn at each seat
 * extras  - { [userId]: node } shown at a seat, where its card would go
 * hands   - { [userId]: node } a hand of small cards beside a seat
 * blind   - how many cards lie face down in the middle, waiting to be picked up
 * prompt  - what this player decides, below their own name
 * corner  - bottom right, on phones
 * cover   - a panel over the whole table
 */
export default function Table({ seats, markWinner = false, slots = false, extras = {}, hands = {}, blind = 0, prompt = null, corner = null, cover = null }) {
  return (
    <div className="table">
      <div className="felt" />
      {seats.map(seat => <Seat key={seat.position} seat={seat} markWinner={markWinner} slot={slots} extra={extras[seat.userId]} hand={hands[seat.userId]} />)}
      {blind > 0 && (
        <div className="blind" role="group" aria-label={words.blind}>
          {Array.from({ length: blind }, (_, i) => <CardFace key={i} id="HIDDEN" />)}
        </div>
      )}
      {prompt && <div className="table-prompt">{prompt}</div>}
      {corner && <div className="table-corner">{corner}</div>}
      {cover && <div className="table-cover">{cover}</div>}
    </div>
  )
}

function Seat({ seat, markWinner, slot, extra, hand }) {
  const classes = ['seat', `seat-${seat.position}`]
  if (seat.open) classes.push('is-open')
  if (seat.turn) classes.push('is-turn')
  return (
    <div className={classes.join(' ')} role="group" aria-label={seat.name ?? words.emptySeat}>
      <div className="seat-who">
        <NamePlate name={seat.name ?? words.emptySeat} bot={seat.bot} turn={seat.turn} />
        <Score seat={seat} />
      </div>
      <Marks marks={seat.marks} />
      <div className="seat-card">
        {seat.card && <CardFace key={seat.card} id={seat.card} winning={markWinner && seat.winning} tag={seat.tag} />}
        {!seat.card && slot && <div className="slot" />}
        {extra && <div className="seat-extra">{extra}</div>}
        {hand}
      </div>
    </div>
  )
}

function Score({ seat }) {
  if (seat.open || seat.today === undefined) return <div className="seat-score" />
  return (
    <div className="seat-score numbers">
      {words.today} {signed(seat.today)}
      <span className="seat-lifetime"> · {words.lifetime} {signed(seat.lifetime)}</span>
    </div>
  )
}

// Words when they fit. With three or more marks, or on a narrow phone, Dealer
// and Admin shrink to a letter and a star; a screen reader still hears the word.
function Marks({ marks }) {
  let className = 'seat-marks'
  if (marks.length > 2) className += ' is-many'
  if (marks.length > 1 && marks.reduce((n, m) => n + m.label.length, 0) > 10) className += ' is-tight'
  return (
    <div className={className}>
      {marks.map(({ kind, label }) => {
        const short = SHORT_MARK[kind]
        return (
          <span key={kind} className={`mark mark-${kind}`}>
            <span className={short ? 'mark-long has-short' : 'mark-long'}>{label}</span>
            {short && <span className="mark-short" data-short={short} aria-hidden="true" />}
          </span>
        )
      })}
    </div>
  )
}
