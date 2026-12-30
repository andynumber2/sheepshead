import './ui.css'

// One line of fixed height that always says what is happening.
export default function StatusLine({ text, urgent = false, error = false }) {
  let className = 'status'
  if (urgent) className += ' is-urgent'
  if (error) className += ' is-error'
  return <div className={className} role="status"><span>{text}</span></div>
}
