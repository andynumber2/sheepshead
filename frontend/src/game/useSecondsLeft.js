import { useEffect, useReducer, useRef } from 'react'

const TICK_MS = 250

const until = endsAt => (endsAt === null ? 0 : Math.max(0, Math.ceil((endsAt - Date.now()) / 1000)))

/**
 * Whole seconds until `endsAt`, or 0 without one. Every tick works it out from
 * the end time, so a tab that slept catches up at once. It draws again only
 * when the number changes.
 */
export function useSecondsLeft(endsAt) {
  const [, drawAgain] = useReducer(n => n + 1, 0)
  const drawn = useRef(0)
  const seconds = until(endsAt)
  drawn.current = seconds
  const isOver = seconds === 0

  useEffect(() => {
    if (isOver) return
    const timer = setInterval(() => { if (until(endsAt) !== drawn.current) drawAgain() }, TICK_MS)
    return () => clearInterval(timer)
  }, [endsAt, isOver])

  return seconds
}
