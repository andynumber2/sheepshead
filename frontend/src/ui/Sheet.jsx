import { useId } from 'react'
import { createPortal } from 'react-dom'
import Button from './Button.jsx'
import { useDialog, shadeProps } from './useDialog.js'

// A panel from the bottom on phones, centered on desktop. Its close button is
// always visible, whatever the length of the content.
export default function Sheet({ title, closeLabel, onClose, onBack = null, backLabel = null, wide = false, children }) {
  const titleId = useId()
  const dialog = useDialog(onClose)
  let className = 'sheet'
  if (wide) className += ' sheet-wide'
  return createPortal(
    <div {...shadeProps(onClose)}>
      <div className={className} role="dialog" aria-labelledby={titleId} {...dialog}>
        <div className="sheet-head page-head">
          <h2 id={titleId}>{title}</h2>
          {onBack && <Button kind="quiet" onClick={onBack}>{backLabel}</Button>}
        </div>
        <div className="sheet-body">{children}</div>
        <div className="sheet-foot"><Button kind="primary" wide onClick={onClose}>{closeLabel}</Button></div>
      </div>
    </div>,
    document.body
  )
}
