import { useState } from 'react'

/**
 * The cards lifted from the hand. They go back when `resetKey` changes (a new
 * turn or phase), and stay lifted through polls that change nothing.
 */
export function useSelection({ resetKey, limit }) {
  const [selection, setSelection] = useState({ key: resetKey, ids: [] })
  // Set during render, so a card is never shown lifted in the wrong phase.
  if (selection.key !== resetKey) setSelection({ key: resetKey, ids: [] })
  const lifted = selection.key === resetKey ? selection.ids : []

  function toggle(id) {
    setSelection(current => {
      const ids = current.key === resetKey ? current.ids : []
      if (ids.includes(id)) return { key: resetKey, ids: ids.filter(other => other !== id) }
      if (limit === 1) return { key: resetKey, ids: [id] }
      if (ids.length >= limit) return current
      return { key: resetKey, ids: [...ids, id] }
    })
  }

  return { lifted, toggle, clear: () => setSelection({ key: resetKey, ids: [] }) }
}
