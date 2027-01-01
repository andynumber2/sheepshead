import './ui.css'

// One line of fixed height that always says what is happening. `action` is a
// button beside the text, for something the player can do at any moment. It
// stays outside the live region, so a screen reader hears only the text.
// `spoken` replaces the text for a screen reader, for text that changes too often
// to be read out.
export default function StatusLine({ text, spoken = null, urgent = false, error = false, action = null }) {
  let className = 'status'
  if (urgent) className += ' is-urgent'
  if (error) className += ' is-error'
  let content = text
  if (spoken) content = <><span aria-hidden="true">{text}</span><span className="visually-hidden">{spoken}</span></>
  const line = <div className={className} role="status"><span>{content}</span></div>
  if (!action) return line
  return <div className="status-row">{line}{action}</div>
}
