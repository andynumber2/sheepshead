import { useSyncExternalStore } from 'react'

const QUERY = '(min-width: 800px)'
const subscribe = onChange => {
  const list = window.matchMedia?.(QUERY)
  list?.addEventListener('change', onChange)
  return () => list?.removeEventListener('change', onChange)
}

// Whether the desktop layout is showing. Only for the few things that differ in
// behavior; layout itself is decided in CSS.
export function useWide() {
  return useSyncExternalStore(subscribe, () => !!window.matchMedia?.(QUERY).matches)
}
