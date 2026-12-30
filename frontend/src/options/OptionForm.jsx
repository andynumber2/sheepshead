import { useId } from 'react'
import './options.css'
import Button from '../ui/Button.jsx'
import { words } from '../lib/wording.js'
import { OPTIONS, DEFAULT_SETTINGS, changedFromDefaults } from './optionInfo.js'

// The options of a new game: the two basics, then the house rules, closed so
// most people never open them.
export default function OptionForm({ values, onChange, onReadRule }) {
  const changed = changedFromDefaults(values)
  const changedHouse = changed.filter(o => o.group === 'house')
  const fields = group => OPTIONS.filter(o => o.group === group).map(o => (
    <OptionField key={o.key} option={o} value={values[o.key]} onChange={value => onChange({ ...values, [o.key]: value })} onReadRule={onReadRule} />
  ))
  return (
    <div className="stack">
      <section className="option-group" aria-label={words.basics}>{fields('basics')}</section>
      <details className="house-rules">
        <summary>
          {words.houseRules}
          {changedHouse.length > 0 && <span className="changed-count small">{words.changed(changedHouse.length)}</span>}
        </summary>
        <div className="option-group">{fields('house')}</div>
      </details>
      <div><Button onClick={() => onChange(DEFAULT_SETTINGS)} disabled={changed.length === 0}>{words.resetDefaults}</Button></div>
    </div>
  )
}

function OptionField({ option, value, onChange, onReadRule }) {
  const name = useId()
  return (
    <fieldset className="option">
      <legend>{option.name}</legend>
      <p className="soft small">
        {option.describe(value)}{' '}
        <button type="button" className="link-button" aria-label={words.readRule(option.name)} onClick={() => onReadRule(option.ruleId)}>{words.learnMore}</button>
      </p>
      <div className="option-choices">
        {option.values.map(v => (
          <label key={String(v.value)} className="choice">
            <input type="radio" name={name} checked={value === v.value} onChange={() => onChange(v.value)} />
            <span>{v.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  )
}
