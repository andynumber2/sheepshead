import { useState } from 'react'
import './options.css'
import Button from '../ui/Button.jsx'
import { words } from '../lib/wording.js'
import { OPTIONS, DEFAULT_SETTINGS, changedFromDefaults, optionValues, optionValueLabel } from './optionInfo.js'

// All six options with their values, to read at a glance during a game. The
// game admin taps one to change it; nothing is sent until Done.
export default function OptionList({ settings, canEdit, onSave }) {
  const saved = optionValues(settings)
  const [edits, setEdits] = useState({})
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const draft = { ...saved, ...edits }
  const changed = OPTIONS.filter(o => draft[o.key] !== saved[o.key])

  function next(option) {
    const i = option.values.findIndex(v => v.value === draft[option.key])
    setError(null)
    setEdits({ ...edits, [option.key]: option.values[(i + 1) % option.values.length].value })
  }

  async function save() {
    setSaving(true)
    setError(null)
    try {
      await onSave(Object.fromEntries(changed.map(o => [o.key, draft[o.key]])))
      setEdits({})
    } catch (e) {
      setError(e.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <section>
      <h2>{words.gameOptions}</h2>
      <ul className="option-rows">
        {OPTIONS.map(o => (
          <li key={o.key}>
            <Row option={o} draft={draft} canEdit={canEdit} changed={changed.includes(o)} disabled={saving} onClick={() => next(o)} />
          </li>
        ))}
      </ul>
      {error && <p className="error-text small" role="alert">{error}</p>}
      {changed.length > 0 && (
        <div className="option-save">
          <Button onClick={() => { setEdits({}); setError(null) }} disabled={saving}>{words.cancel}</Button>
          <Button kind="primary" onClick={save} busy={saving}>{words.done}</Button>
        </div>
      )}
      {changed.length === 0 && (
        <div className="option-note">
          <p className="soft small">{canEdit ? words.optionsApplyNext : words.optionsAdminOnly}</p>
          {canEdit && changedFromDefaults(saved).length > 0 && (
            <button type="button" className="link-button small" onClick={() => setEdits(DEFAULT_SETTINGS)}>{words.resetDefaults}</button>
          )}
        </div>
      )}
    </section>
  )
}

function Row({ option, draft, canEdit, changed, disabled, onClick }) {
  const content = <><span>{option.name}</span><b>{optionValueLabel(option, draft)}</b></>
  if (!canEdit) return <div className="option-row">{content}</div>
  let className = 'option-row'
  if (changed) className += ' is-changed'
  return <button type="button" className={className} onClick={onClick} disabled={disabled}>{content}</button>
}
