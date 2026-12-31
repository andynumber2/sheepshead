import './ui.css'
import { cardLabel, cardName, isRedSuit, UNDER_CARD_ID } from '../lib/cards.js'
import { words } from '../lib/wording.js'

// A small card: large rank and suit, no art. For lists, where the art cannot be read.
export default function CardTile({ id, winning = false, faded = false }) {
  const classes = ['tile']
  if (isRedSuit(id)) classes.push('is-red')
  if (winning) classes.push('is-winning')
  if (faded) classes.push('is-faded')
  const isBack = id === UNDER_CARD_ID || id === 'HIDDEN'
  if (isBack) classes.push('tile-back')
  let label = cardName(id)
  if (winning) label += `, ${words.winning}`
  return <span className={classes.join(' ')} role="img" aria-label={label}>{isBack ? '\u00A0' : cardLabel(id)}</span>
}
