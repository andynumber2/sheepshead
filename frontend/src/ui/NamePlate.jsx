import './ui.css'
import { words } from '../lib/wording.js'

export default function NamePlate({ name, bot = false, turn = false }) {
  const classes = ['plate', 'truncate']
  if (bot) classes.push('is-bot')
  if (turn) classes.push('is-turn')
  return (
    <div className={classes.join(' ')} title={bot ? words.botPlayer : undefined} data-may-truncate>
      {name}
      {bot && <span className="visually-hidden">, {words.botPlayer}</span>}
    </div>
  )
}
