import { useId } from 'react'
import './ui.css'

export default function Field({ label, hint = null, error = null, multiline = false, ...input }) {
  const id = useId()
  let Input = 'input'
  if (multiline) Input = 'textarea'
  const described = []
  if (error) described.push(`${id}-error`)
  if (hint) described.push(`${id}-hint`)
  return (
    <div className="field">
      <label className="field-label" htmlFor={id}>{label}</label>
      <Input id={id} aria-invalid={error ? true : undefined} aria-describedby={described.join(' ') || undefined} {...input} />
      {error && <p id={`${id}-error`} className="error-text small" role="alert">{error}</p>}
      {hint && <p id={`${id}-hint`} className="soft small">{hint}</p>}
    </div>
  )
}
