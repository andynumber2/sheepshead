import { useState, useEffect, useMemo, useRef } from 'react'
import { computeBotSuggestion } from '@shared/botSuggestion.js'
import { readSettings } from '@shared/gameSettings.js'
import { api } from '../lib/api.js'
import { useGameState } from '../hooks/useGameState.js'
import { currentTurnPlayer, legalCardIds } from './turns.js'

/**
 * Everything a game screen does that is not layout: polling, sending actions,
 * the last-card auto-play, the bot card timer, holding a finished trick, bot
 * suggestions, and noticing that this viewer's seat was removed.
 */
export function useGameControl({ gameId, user, onNavigate }) {
  const [error, setError]                   = useState(null)
  const { game: gameData, error: hookError, refresh } = useGameState(gameId, api.games.get)
  const [actionLoading, setActionLoading]   = useState(false)
  const actionInFlightRef                   = useRef(false)
  const [redealError, setRedealError]       = useState(null)   // { handNumber, message } of a failed redeal
  const [leaving, setLeaving]               = useState(false)
  // Set when this viewer's seat is removed after a hand: { gameId, handNumber, replaced }
  const [departure, setDeparture]           = useState(null)
  const lastSeatRef                         = useRef(null)   // { gameId, standIn } from the last poll that seated them
  // Game settings as this page knows them: seeded once from the game, then
  // replaced by each settings PATCH response. Null until the game loads.
  const [localSettings, setLocalSettings]   = useState(null)
  const [showBotSuggestion, setSuggestionState] = useState(() => {
    try {
      return localStorage.getItem('sheepshead:showBotSuggestion') === 'true'
    } catch {
      return false
    }
  })

  const setShowBotSuggestion = (next) => {
    setSuggestionState(next)
    try {
      localStorage.setItem('sheepshead:showBotSuggestion', next ? 'true' : 'false')
    } catch {
      // localStorage unavailable — in-memory state still updates.
    }
  }
  // Tracks the auto-play timer for the last trick. We key by
  // `${turnUserId}:${trickLen}` so each "pending play" only schedules once,
  // even though state polling produces a new state object every 2s.
  const autoPlayRef   = useRef({ key: null, timer: null })
  const botPlayRef    = useRef({ key: null, timer: null })
  // Displayed trick — trails the server state by 1 s after each trick completes
  // so the completed trick stays visible before clearing.
  const [displayedTrick, setDisplayedTrick] = useState([])
  const trickClearTimerRef = useRef(null)
  const lastProcessedTrickCountRef = useRef(null)

  const myUserId = String(user.id)

  // ── Seed game settings once from the game ───────────────────────────────────
  useEffect(() => {
    if (!gameData) return
    setLocalSettings(prev => prev ?? readSettings(gameData.settings))
  }, [gameData])

  // ── Mirror hook errors into local error state ────────────────────────────────
  useEffect(() => {
    if (hookError) setError(hookError.message)
  }, [hookError])

  // ── Auto-play the last trick ────────────────────────────────────────────────
  // Once we're down to the final trick (every player has exactly 1 card left),
  // there are no more decisions to make, so the client auto-dispatches each
  // play with a 1s pause for a smoother end-of-hand cadence. In test mode the
  // admin acts on behalf of any player whose turn it is.
  useEffect(() => {
    const state    = gameData?.state
    const isTestMode = gameData?.settings?.is_test_mode
    if (!state || state.phase !== 'playing') return

    const turnUserId = currentTurnPlayer(state)
    if (!turnUserId) return

    // The "effective" user — me, or in test mode the player whose turn it is.
    const isActingForBot = isTestMode && user.is_admin && String(turnUserId) !== myUserId
    const effectiveUserId = isActingForBot ? String(turnUserId) : myUserId
    if (String(turnUserId) !== effectiveUserId) return

    // A stand-in bot is playing for me; the bot-play trigger handles it.
    const me = gameData?.players?.find(p => String(p.user_id) === myUserId)
    if (me?.stand_in) return

    // Are we in the last trick? Total cards remaining (across all hands +
    // any unplayed under card + the current trick) should equal pickOrder.length.
    const handsSum = Object.values(state.hands ?? {}).reduce((s, h) => s + (h?.length ?? 0), 0)
    const underCount = state.underCard && !state.underCard.played ? 1 : 0
    const totalRemaining = handsSum + underCount + (state.currentTrick?.length ?? 0)
    if (totalRemaining !== (state.pickOrder?.length ?? 5)) return

    // Compute the legal play (there should be exactly one in the last trick).
    const ids = legalCardIds(state, effectiveUserId)
    if (ids.length === 0) return
    const cardId = ids[0]

    // Schedule the play — but only once per (turn, trick-progress) pair so
    // repeated polling of an unchanged state doesn't keep resetting the timer.
    const key = `${state.handNumber}:${turnUserId}:${state.currentTrick?.length ?? 0}`
    if (autoPlayRef.current.key === key) return
    if (autoPlayRef.current.timer) clearTimeout(autoPlayRef.current.timer)
    autoPlayRef.current.key = key
    autoPlayRef.current.timer = setTimeout(() => {
      autoPlayRef.current.timer = null
      send('play_card', { cardId }, isActingForBot ? turnUserId : null)
    }, 500)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameData, myUserId, user.is_admin])

  // Cancel any pending auto-play timer on unmount.
  useEffect(() => () => {
    if (autoPlayRef.current.timer) {
      clearTimeout(autoPlayRef.current.timer)
      autoPlayRef.current.timer = null
    }
  }, [])

  // ── Play bot card trigger ───────────────────────────────────────────────────
  // When the current player is a play bot, wait 700 ms then fire a bot_play
  // action so their card appears sequentially rather than all at once.
  // Test mode is excluded — admins drive bot plays manually there.
  useEffect(() => {
    const state   = gameData?.state
    const players = gameData?.players
    if (!state || state.phase !== 'playing') return
    if (gameData?.settings?.is_test_mode) return

    const turnUserId = currentTurnPlayer(state)
    if (!turnUserId) return

    const currentPlayerData = players?.find(p => String(p.user_id) === turnUserId)
    if (currentPlayerData?.bot_type !== 'play' && !currentPlayerData?.stand_in) return

    const key = `${state.handNumber}:${turnUserId}:${state.tricks?.length ?? 0}:${state.currentTrick?.length ?? 0}`
    if (botPlayRef.current.key === key) return
    if (botPlayRef.current.timer) clearTimeout(botPlayRef.current.timer)
    botPlayRef.current.key = key
    const isLeadingTrick1 = (state.tricks?.length ?? 0) === 0
                         && (state.currentTrick?.length ?? 0) === 0
    const delay = isLeadingTrick1 ? 5000 : 700
    botPlayRef.current.timer = setTimeout(async () => {
      botPlayRef.current.timer = null
      try {
        await api.games.action(gameId, 'bot_play', {})
        await refresh()
      } catch {
        // State may have already advanced (e.g. another client acted); ignore.
      }
    }, delay)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameData, gameId, refresh])

  // Cancel any pending bot-play timer on unmount.
  useEffect(() => () => {
    if (botPlayRef.current.timer) {
      clearTimeout(botPlayRef.current.timer)
      botPlayRef.current.timer = null
    }
  }, [])

  // ── Trick clear delay ───────────────────────────────────────────────────────
  // When a trick completes the server returns currentTrick: []. Keep the cards
  // visible for 1 s before clearing, so players can see who played what.
  useEffect(() => {
    const trick      = gameData?.state?.currentTrick ?? []
    const trickCount = gameData?.state?.tricks?.length ?? 0

    if (trick.length > 0) {
      // Cards are being played — update immediately and cancel any pending clear.
      // Also sync the ref so a rewind-reduced trickCount is tracked; otherwise
      // re-completing the same trick won't trigger the completion branch below.
      if (trickClearTimerRef.current) {
        clearTimeout(trickClearTimerRef.current)
        trickClearTimerRef.current = null
      }
      lastProcessedTrickCountRef.current = trickCount
      setDisplayedTrick(trick)
    } else if (trickCount !== lastProcessedTrickCountRef.current) {
      // A new trick just completed — guard by trickCount so repeated polls of
      // the same state don't re-trigger.
      lastProcessedTrickCountRef.current = trickCount
      if (trickClearTimerRef.current) clearTimeout(trickClearTimerRef.current)

      // Skip the delay on the last trick of the hand (phase has already moved on).
      if (gameData?.state?.phase !== 'playing') {
        setDisplayedTrick([])
        return
      }

      // Show all 5 cards for 1 s then clear.
      const lastTrick = gameData?.state?.lastTrick ?? []
      if (lastTrick.length > 0) setDisplayedTrick(lastTrick)
      trickClearTimerRef.current = setTimeout(() => {
        trickClearTimerRef.current = null
        setDisplayedTrick([])
      }, 1000)
    }
  }, [gameData])

  // Cancel pending trick clear on unmount.
  useEffect(() => () => {
    if (trickClearTimerRef.current) {
      clearTimeout(trickClearTimerRef.current)
      trickClearTimerRef.current = null
    }
  }, [])

  // One action at a time: a second click while one is in flight is ignored.
  // A ref, not actionLoading, because two clicks can land before React
  // re-renders. The guard stays up through the refresh, so a click can't act on
  // a hand the server has already moved past. A rejected action still
  // refreshes, then rethrows so the action panel can show the message.
  async function act(type, payload, actAs = null) {
    if (actionInFlightRef.current) return
    actionInFlightRef.current = true
    setActionLoading(true)
    let failure = null
    try {
      await api.games.action(gameId, type, payload, actAs)
    } catch (e) {
      failure = e
    }
    try {
      await refresh()
    } finally {
      actionInFlightRef.current = false
      setActionLoading(false)
    }
    if (failure) throw failure
  }

  // For callers with no place to show an error (card clicks, timers, crack and
  // rewind buttons): the refresh in act already shows the current state.
  function send(type, payload, actAs = null) {
    act(type, payload, actAs).catch(e => console.warn(`Action ${type} rejected: ${e.message}`))
  }

  // A conflict or a too-early rejection means the table moved on or the wait
  // is not over; the refresh shows the truth, so those need no message. Any
  // other failure shows the server's message in the misdeal panel, tied to the
  // hand so a new hand never shows it.
  async function redeal(handNumber) {
    setActionLoading(true)
    setRedealError(null)
    try {
      await api.games.action(gameId, 'redeal', { hand_number: handNumber }, null)
    } catch (err) {
      const tooEarly = err.message?.startsWith('You can deal again in')
      if (err.status !== 409 && !tooEarly) setRedealError({ handNumber, message: err.message })
    }
    try {
      await refresh()
    } finally {
      setActionLoading(false)
    }
  }

  function applySettings(result) {
    setLocalSettings(prev => readSettings({ ...prev, ...result.settings }))
  }

  async function fillWithBots() {
    try {
      await api.games.fillWithBots(gameId)
      await refresh()
    } catch (e) {
      setError(e.message)
    }
  }

  async function runControl(fn) {
    try {
      await fn()
      await refresh()
    } catch (e) {
      setError(e.message)
    }
  }

  async function control(type, payload) {
    await runControl(() => api.games.action(gameId, type, payload, null))
  }

  async function leaveNow() {
    setLeaving(true)
    try {
      await api.games.action(gameId, 'leave_now', {}, null)
      onNavigate('/lobby')
    } catch (e) {
      setError(e.message)
      setLeaving(false)
    }
  }

  async function endGame() {
    await runControl(() => api.games.end(gameId))
  }

  async function makeAdmin(userId) {
    await runControl(() => api.games.makeAdmin(gameId, userId))
  }

  async function leaveGame() {
    setLeaving(true)
    try {
      await api.games.leave(gameId)
      onNavigate('/lobby')
    } catch (e) {
      setError(e.message)
      setLeaving(false)
    }
  }

  // Must live above any early returns to preserve Rules of Hooks — hook count
  // must be identical across loading, waiting, and active renders.
  const memoState = gameData?.state ?? null
  const memoIsTestMode = !!gameData?.settings?.is_test_mode
  const botSuggestion = useMemo(() => {
    if (!showBotSuggestion) return null
    if (!memoState) return null
    const turnUid = currentTurnPlayer(memoState)
    if (!turnUid) return null
    const isActingForBot = memoIsTestMode && user.is_admin && String(turnUid) !== String(user.id)
    const effectiveUid = isActingForBot ? String(turnUid) : String(user.id)
    if (String(turnUid) !== effectiveUid) return null
    try {
      return computeBotSuggestion(memoState, effectiveUid)
    } catch (err) {
      console.warn('[botSuggestion] computation failed:', err)
      return null
    }
  }, [showBotSuggestion, memoState, memoIsTestMode, user.id, user.is_admin])

  // A viewer whose seat was removed after a hand stays here with that hand's
  // recap, whatever the game does next. Anyone else without a seat goes from the
  // waiting screen to the lobby, which has Join. The last human out gets Game Over.
  const hasDeparted = !!departure && departure.gameId === gameData?.id
  useEffect(() => {
    if (!gameData) return
    const me = gameData.players.find(p => String(p.user_id) === myUserId && p.seat != null)
    if (me) {
      lastSeatRef.current = { gameId: gameData.id, standIn: me.stand_in }
      setDeparture(null)
      return
    }
    if (hasDeparted || gameData.status === 'complete') return

    const lastSeat = lastSeatRef.current
    lastSeatRef.current = null
    const wasRemoved = lastSeat?.gameId === gameData.id && lastSeat.standIn !== 'left'
    if (wasRemoved && gameData.last_hand_number) {
      setDeparture({
        gameId: gameData.id,
        handNumber: gameData.last_hand_number,
        replaced: lastSeat.standIn === 'replaced',
      })
      return
    }
    if (gameData.status === 'waiting') onNavigate('/lobby')
  }, [gameData])

  return {
    game: gameData, error, refresh,
    settings: localSettings ?? readSettings(gameData?.settings), applySettings,
    busy: actionLoading, leaving,
    departure: hasDeparted ? departure : null,
    displayedTrick, redealError, botSuggestion, showBotSuggestion, setShowBotSuggestion,
    act, send, redeal, control, fillWithBots, leaveNow, leaveGame, endGame, makeAdmin,
  }
}
