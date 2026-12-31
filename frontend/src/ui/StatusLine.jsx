import './ui.css'

// One line of fixed height that always says what is happening. `action` is a
// button beside the text, for something the player can do at any moment. It
// stays outside the live region, so a screen reader hears only the text.
export default function StatusLine({ text, urgent = false, error = false, action = null }) {
  let className = 'status'
  if (urgent) className += ' is-urgent'
  if (error) className += ' is-error'
  const line = <div className={className} role="status"><span>{text}</span></div>
  if (!action) return line
  return <div className="status-row">{line}{action}</div>
}
