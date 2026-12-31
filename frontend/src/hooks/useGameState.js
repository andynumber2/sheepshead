import { useState, useEffect, useRef, useCallback } from 'react'

const IDLE_AFTER_MS = 3 * 60 * 1000
const ABANDONED_AFTER_MS = 10 * 60 * 1000
const IDLE_POLL_MS = 10000

function intervalForStatus(status) {
  if (status === 'active')  return 2000
  if (status === 'waiting') return 5000
  return null
}

/**
 * Keeps a game up to date by polling. Polling slows down when the game has not
 * changed and the page has not been touched for a while, because every poll
 * costs database reads (#273).
 *
 * Every answer is handed over as a new object, even an unchanged one: retries
 * in useGameControl run when `game` changes.
 *
 * `keepsNormalRate(game)` is optional and may return true to put off the slowdown,
 * but not for longer than ABANDONED_AFTER_MS.
 */
export function useGameState(gameId, fetchFn, keepsNormalRate) {
  const [game, setGame]       = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError]     = useState(null)
  const keepsNormalRateRef = useRef(keepsNormalRate)
  keepsNormalRateRef.current = keepsNormalRate
  // Told about the end of every fetch, so the polling below can choose its rate.
  const onFetchedRef = useRef(null)

  const fetchOnce = useCallback(async () => {
    let data = null
    try {
      data = await fetchFn(gameId)
      setGame(data)
      setError(null)
    } catch (e) {
      setError(e)
    } finally {
      setLoading(false)
    }
    onFetchedRef.current?.(gameId, data)
    return data
  }, [gameId, fetchFn])

  const refresh = useCallback(() => fetchOnce(), [fetchOnce])

  // The single source of truth for "what interval should we be on right now?"
  // is `desiredInterval()`. There is never more than one timer.
  useEffect(() => {
    let timer = null
    let currentMs = null
    let latest = null
    let latestText = null
    let lastSignOfLife = Date.now()

    const desiredInterval = () => {
      if (document.hidden) return null
      const normal = intervalForStatus(latest?.status)
      if (normal === null) return null
      // A waiting game never slows down: starting it can deal, pick and call in one
      // step, and a slow page would then miss the chance to crack.
      if (latest.status !== 'active') return normal
      const quietMs = Date.now() - lastSignOfLife
      if (quietMs < IDLE_AFTER_MS) return normal
      if (quietMs < ABANDONED_AFTER_MS && keepsNormalRateRef.current?.(latest)) return normal
      return IDLE_POLL_MS
    }

    // Restarts the timer only when the interval changes, so a refresh() between
    // two polls does not disturb the rhythm.
    const retime = () => {
      const next = desiredInterval()
      if (next === currentMs) return
      clearInterval(timer)
      currentMs = next
      if (next !== null) timer = setInterval(fetchOnce, next)
    }

    onFetchedRef.current = (fetchedId, data) => {
      if (fetchedId !== gameId) return   // a late answer about the previous game
      if (data) {
        const text = JSON.stringify(data)
        if (text !== latestText) lastSignOfLife = Date.now()
        latest = data
        latestText = text
      }
      retime()
    }

    const onTouch = () => {
      lastSignOfLife = Date.now()
      if (currentMs !== IDLE_POLL_MS) return
      retime()
      fetchOnce()
    }

    const onVisibility = () => {
      if (document.hidden) {
        retime()
      } else {
        lastSignOfLife = Date.now()
        fetchOnce()
      }
    }

    // Capture phase: a component that stops the event cannot hide it from here.
    document.addEventListener('pointerdown', onTouch, true)
    document.addEventListener('keydown', onTouch, true)
    document.addEventListener('visibilitychange', onVisibility)
    fetchOnce()

    return () => {
      onFetchedRef.current = null
      clearInterval(timer)
      document.removeEventListener('pointerdown', onTouch, true)
      document.removeEventListener('keydown', onTouch, true)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [gameId, fetchOnce])

  return { game, loading, error, refresh }
}
