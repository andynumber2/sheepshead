import './ui.css'
import { cardImage, cardName } from '../lib/cards.js'
import { words } from '../lib/wording.js'

// A card with its art. With onTap it is a button; without, a picture, which can
// have an outline (winning) or a word on it (tag).
export default function CardFace({ id, onTap = null, lifted = false, dimmed = false, winning = false, tag = null, suggested = false }) {
  const classes = ['card']
  if (lifted) classes.push('is-lifted')
  if (dimmed) classes.push('is-dimmed')
  if (winning) classes.push('is-winning')
  if (suggested) classes.push('is-suggested')
  const className = classes.join(' ')
  const art = <img src={cardImage(id)} alt="" draggable="false" />

  if (!onTap) {
    let label = cardName(id)
    if (winning) label += `, ${words.winning}`
    if (tag) label += `, ${tag.toLowerCase()}`
    return <div className={className} role="img" aria-label={label} data-card={id}>{art}{tag && <span className="card-tag" aria-hidden="true">{tag}</span>}</div>
  }
  return (
    <button
      type="button" className={className} aria-label={cardName(id)} aria-pressed={lifted} aria-disabled={dimmed || undefined}
      data-card={id} onClick={() => { if (!dimmed) onTap(id) }}
    >
      {suggested && <span className="suggested-mark">{words.suggested}</span>}
      {art}
    </button>
  )
}
