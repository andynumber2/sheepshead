import { useEffect, useRef } from 'react'

const FOCUSABLE = 'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, [tabindex="0"]'

// What every dialog needs: focus moves in, Tab stays in, Escape closes, and
// focus goes back to where it was. Returns props for the dialog element.
export function useDialog(onClose) {
  const ref = useRef(null)

  useEffect(() => {
    const before = document.activeElement
    ref.current?.focus()
    return () => { if (before?.isConnected) before.focus() }
  }, [])

  function onKeyDown(e) {
    if (e.key === 'Escape') {
      e.stopPropagation()
      onClose()
      return
    }
    if (e.key !== 'Tab') return
    const items = [...ref.current.querySelectorAll(FOCUSABLE)]
    if (items.length === 0) return
    const first = items[0]
    const last = items[items.length - 1]
    const atStart = document.activeElement === first || document.activeElement === ref.current
    if (e.shiftKey && atStart) {
      e.preventDefault()
      last.focus()
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault()
      first.focus()
    }
  }

  return { ref, onKeyDown, tabIndex: -1, 'aria-modal': true }
}

// A click on the shade closes; a click on the dialog does not.
export function shadeProps(onClose) {
  return {
    className: 'shade',
    'data-testid': 'shade',
    onClick: e => { if (e.target === e.currentTarget) onClose() },
  }
}
