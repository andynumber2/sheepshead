import { useState } from 'react'
import Button from '../../ui/Button.jsx'
import Field from '../../ui/Field.jsx'
import { api } from '../../lib/api.js'
import { words } from '../../lib/wording.js'
import { MAX_FEEDBACK_LENGTH } from '../../../../shared/feedback.js'

/* global __GIT_HASH__ */

/**
 * Sends a message about the game. The game goes on while the player writes, so the
 * hand on the screen and the time are noted when they start, not when they send.
 * draft   - { message, handNumber, startedAt } from an earlier visit, or null
 * onDraft - called with the draft after each change, and with null once it is sent
 */
export default function FeedbackForm({ gameId, handNumber, draft, onDraft }) {
  const [fresh] = useState(() => ({ message: '', handNumber, startedAt: Date.now() }))
  const [sending, setSending] = useState(false)
  const [sent, setSent] = useState(false)
  const [error, setError] = useState(null)
  const current = draft ?? fresh

  function write(message) {
    setError(null)
    if (message) onDraft({ ...current, message })
    else onDraft(null)
  }

  async function send(e) {
    e.preventDefault()
    setSending(true)
    setError(null)
    try {
      await api.games.sendFeedback(gameId, {
        message: current.message,
        hand_number: current.handNumber,
        seconds_ago: Math.max(0, Math.round((Date.now() - current.startedAt) / 1000)),
        screen: `${window.innerWidth}x${window.innerHeight}`,
        build: __GIT_HASH__,
      })
      onDraft(null)
      setSent(true)
    } catch (failure) {
      setError(failure.message)
    }
    setSending(false)
  }

  if (sent) return <p role="status">{words.feedback.sent}</p>
  return (
    <form className="menu" onSubmit={send}>
      <Field
        multiline label={words.feedback.label} hint={words.feedback.hint} error={error}
        value={current.message} maxLength={MAX_FEEDBACK_LENGTH} readOnly={sending} onChange={e => write(e.target.value)}
      />
      <Button type="submit" disabled={sending || !current.message.trim()}>{words.feedback.send}</Button>
    </form>
  )
}
