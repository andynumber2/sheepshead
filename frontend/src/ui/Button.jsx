import './ui.css'
import { words } from '../lib/wording.js'

// kind: plain, primary, attention, danger, quiet
export default function Button({ kind = 'plain', wide = false, busy = false, suggested = false, disabled = false, type = 'button', className = '', children, ...rest }) {
  const classes = ['button']
  if (kind !== 'plain') classes.push(`button-${kind}`)
  if (wide) classes.push('button-wide')
  if (suggested) classes.push('is-suggested')
  if (className) classes.push(className)
  return (
    <button type={type} className={classes.join(' ')} disabled={disabled || busy} aria-busy={busy || undefined} {...rest}>
      {suggested && <span className="suggested-mark">{words.suggested}</span>}
      {children}
    </button>
  )
}
