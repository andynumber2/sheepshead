import { useId } from 'react'
import { createPortal } from 'react-dom'
import Button from './Button.jsx'
import { useDialog, shadeProps } from './useDialog.js'
import { words } from '../lib/wording.js'

// Asks before something that cannot be undone. The button names the action.
export default function Confirm({ question, action, onConfirm, onCancel, busy = false, error = null }) {
  const questionId = useId()
  const dialog = useDialog(onCancel)
  return createPortal(
    <div {...shadeProps(onCancel)}>
      <div className="sheet confirm" role="alertdialog" aria-labelledby={questionId} {...dialog}>
        <p id={questionId} className="confirm-question">{question}</p>
        {error && <p className="error-text" role="alert">{error}</p>}
        <div className="confirm-buttons">
          <Button onClick={onCancel} disabled={busy}>{words.cancel}</Button>
          <Button kind="danger" onClick={onConfirm} busy={busy}>{action}</Button>
        </div>
      </div>
    </div>,
    document.body
  )
}
