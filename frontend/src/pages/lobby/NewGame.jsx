import { useState } from 'react'
import './lobby.css'
import Sheet from '../../ui/Sheet.jsx'
import Field from '../../ui/Field.jsx'
import Button from '../../ui/Button.jsx'
import OptionForm from '../../options/OptionForm.jsx'
import RulesContent from '../../rules/RulesContent.jsx'
import { DEFAULT_SETTINGS } from '../../options/optionInfo.js'
import { api } from '../../lib/api.js'
import { words } from '../../lib/wording.js'

// Creating a game takes one press. The options are there for whoever wants them.
export default function NewGame({ user, onCreated, onClose }) {
  const defaultName = `${user.username}'s game`
  const [name, setName] = useState(defaultName)
  const [settings, setSettings] = useState(DEFAULT_SETTINGS)
  const [testMode, setTestMode] = useState(false)
  const [ruleId, setRuleId] = useState(null)
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState(null)

  async function create(e) {
    e.preventDefault()
    setCreating(true)
    setError(null)
    try {
      const game = await api.games.create(name.trim() || defaultName, { ...settings, is_test_mode: !!user.is_admin && testMode })
      onCreated(game.id)
    } catch (err) {
      setError(err.message)
      setCreating(false)
    }
  }

  return (
    <>
      <Sheet title={words.createGame} closeLabel={words.cancel} onClose={onClose}>
        <form className="new-game" onSubmit={create}>
          <Field label={words.gameName} value={name} maxLength={60} onChange={e => setName(e.target.value)} />
          <Button type="submit" kind="attention" wide busy={creating}>{words.create}</Button>
          {error && <p className="error-text" role="alert">{error}</p>}
          <h3>{words.gameOptions}</h3>
          <OptionForm values={settings} onChange={setSettings} onReadRule={setRuleId} />
          {!!user.is_admin && (
            <label className="check">
              <input type="checkbox" checked={testMode} onChange={e => setTestMode(e.target.checked)} />
              <span>{words.testMode}<span className="soft small"><br />{words.testModeHint}</span></span>
            </label>
          )}
        </form>
      </Sheet>
      {ruleId && <Sheet title={words.rules} wide closeLabel={words.back} onClose={() => setRuleId(null)}><RulesContent ruleId={ruleId} /></Sheet>}
    </>
  )
}
