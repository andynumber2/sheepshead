import { useState, useEffect, useMemo, useRef } from 'react'
import { computeBotSuggestion } from '@shared/botSuggestion.js'
import { readSettings } from '@shared/gameSettings.js'
import { api } from '../lib/api.js'
import { useGameState } from '../hooks/useGameState.js'
import { currentTurnPlayer, legalCardIds } from './turns.js'
import { useFirstLead } from './useFirstLead.js'
import { useTableFlow } from './useTableFlow.js'

const LAST_CARD_MS = 500
const BOT_CARD_MS = 700

// Changes whenever the game moves on, so a message about one moment does not
// outlive it.
function momentOf(game) {
  const state = game?.state
  if (!state) return `${game?.status}`
  return [state.handNumber, state.phase, currentTurnPlayer(state), state.tricks?.length, state.currentTrick?.length].join(':')
}

/**
 * Everything a game screen does that is not layout: polling, sending actions,
 * the last-card auto-play, the bot card timer, holding a finished trick and
 * showing the result (useTableFlow), bot suggestions, and noticing that this
 * viewer's seat was removed.
 */
export function useGameControl({ gameId, user, onNavigate }) {
  const [failure, setFailure]               = useState(null)   // { message, moment } of the last action that did not work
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
      // localStorage unavailable: in-memory state still updates.
    }
  }
  // Tracks the auto-play timer for the last trick. We key by
  // `${turnUserId}:${trickLen}` so each "pending play" only schedules once,
  // even though state polling produces a new state object every 2s.
  const autoPlayRef   = useRef({ key: null, timer: null })
  const botPlayRef    = useRef({ key: null, timer: null })
  const flow = useTableFlow(gameData)
  const { paused } = flow
  const lead = useFirstLead({ gameId, game: gameData, caughtUp: flow.caughtUp, refresh })

  const myUserId = String(user.id)

  // ── Seed game settings once from the game ───────────────────────────────────
  useEffect(() => {
    if (!gameData) return
    setLocalSettings(prev => prev ?? readSettings(gameData.settings))
  }, [gameData])

  // ── Auto-play the last trick ────────────────────────────────────────────────
  // Once we're down to the final trick (every player has exactly 1 card left),
  // there are no more decisions to make, so the client auto-dispatches each
  // play with a 1s pause for a smoother end-of-hand cadence. In test mode the
  // admin acts on behalf of any player whose turn it is.
  useEffect(() => {
    const state    = gameData?.state
    const isTestMode = gameData?.settings?.is_test_mode
    // The game moved on, for example because the player tapped the card first.
    const isStale = autoPlayRef.current.key !== lastCardKey(state, currentTurnPlayer(state))
    if (paused || isStale) stopTimer(autoPlayRef)
    if (paused) return
    if (!state || state.phase !== 'playing') return

    const turnUserId = currentTurnPlayer(state)
    if (!turnUserId) return

    // The "effective" user: me, or in test mode the player whose turn it is.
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

    // Schedule the play, but only once per (turn, trick-progress) pair so
    // repeated polling of an unchanged state doesn't keep resetting the timer.
    const key = lastCardKey(state, turnUserId)
    if (autoPlayRef.current.key === key) return
    if (autoPlayRef.current.timer) clearTimeout(autoPlayRef.current.timer)
    autoPlayRef.current.key = key
    autoPlayRef.current.timer = setTimeout(() => {
      autoPlayRef.current.timer = null
      act('play_card', { cardId }, isActingForBot ? turnUserId : null)
        .then(worked => { if (!worked) stopTimer(autoPlayRef) })   // try again on the next poll
    }, LAST_CARD_MS)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameData, myUserId, user.is_admin, paused])

  // Cancel any pending auto-play timer on unmount.
  useEffect(() => () => stopTimer(autoPlayRef), [])

  // ── Play bot card trigger ───────────────────────────────────────────────────
  // When the current player is a play bot, wait 700 ms then fire a bot_play
  // action so their card appears sequentially rather than all at once. Before
  // the first card the server may want more time, so that people can crack.
  // Test mode is excluded: admins drive bot plays manually there.
  useEffect(() => {
    const state   = gameData?.state
    const players = gameData?.players
    if (paused) {
      stopTimer(botPlayRef)
      return
    }
    if (!state || state.phase !== 'playing') return
    if (gameData?.settings?.is_test_mode) return

    const turnUserId = currentTurnPlayer(state)
    if (!turnUserId) return

    // Only the table's own players may ask for a bot's card, not a spectator.
    if (!players?.some(p => String(p.user_id) === myUserId && p.seat != null)) return

    const currentPlayerData = players?.find(p => String(p.user_id) === turnUserId)
    if (currentPlayerData?.bot_type !== 'play' && !currentPlayerData?.stand_in) return

    const isLeadingTrick1 = (state.tricks?.length ?? 0) === 0
                         && (state.currentTrick?.length ?? 0) === 0
    // The server must know first that this player is here: it may give them time.
    if (isLeadingTrick1 && lead.waitsForYou) {
      stopTimer(botPlayRef)
      return
    }
    let delay = BOT_CARD_MS
    let key = `${state.handNumber}:${turnUserId}:${state.tricks?.length ?? 0}:${state.currentTrick?.length ?? 0}`
    if (isLeadingTrick1 && lead.endsAt !== null) {
      // No usual pause on top: a poll just before the end would add it to the wait.
      delay = Math.max(0, lead.endsAt - Date.now())
      key += `:${lead.endsAt}`   // a new time starts a new timer
    }
    if (botPlayRef.current.key === key) return
    if (botPlayRef.current.timer) clearTimeout(botPlayRef.current.timer)
    botPlayRef.current.key = key
    // Says which card this asks for, so a second open screen cannot play an extra one.
    const at = { hand_number: state.handNumber, tricks: state.tricks?.length ?? 0, cards: state.currentTrick?.length ?? 0 }
    botPlayRef.current.timer = setTimeout(async () => {
      botPlayRef.current.timer = null
      try {
        await api.games.action(gameId, 'bot_play', at)
        await refresh()
      } catch {
        // Another client may have acted first, or the request may have been
        // lost. Either way, forget this try: the next poll shows the truth and
        // asks again if the bot still has to play.
        stopTimer(botPlayRef)
      }
    }, delay)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameData, gameId, myUserId, refresh, paused, lead.endsAt, lead.waitsForYou])

  // Cancel any pending bot-play timer on unmount.
  useEffect(() => () => stopTimer(botPlayRef), [])

  // One action at a time: a second click while one is in flight is ignored.
  // A ref, not actionLoading, because two clicks can land before React
  // re-renders. The guard stays up through the refresh, so a click can't act on
  // a hand the server has already moved past. A rejected action still
  // refreshes, and its message shows in the status line.
  // Resolves to whether the action worked.
  async function act(type, payload, actAs = null) {
    if (actionInFlightRef.current) return false
    actionInFlightRef.current = true
    setActionLoading(true)
    setFailure(null)
    let message = null
    try {
      await api.games.action(gameId, type, payload, actAs)
    } catch (e) {
      message = e.message
    }
    try {
      const latest = await refresh()
      if (message) setFailure({ message, moment: momentOf(latest ?? gameData) })
    } finally {
      actionInFlightRef.current = false
      setActionLoading(false)
    }
    return !message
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

  // Sends the changed options in one request. Rejects with the server's reason.
  async function saveOptions(changed) {
    const result = await api.games.updateSettings(gameId, { ...changed, log_change: true })
    setLocalSettings(prev => readSettings({ ...prev, ...result.settings }))
  }

  const fail = e => setFailure({ message: e.message, moment: momentOf(gameData) })

  async function runControl(fn) {
    setActionLoading(true)
    setFailure(null)
    try {
      await fn()
      await refresh()
    } catch (e) {
      fail(e)
    } finally {
      setActionLoading(false)
    }
  }

  const control = (type, payload) => runControl(() => api.games.action(gameId, type, payload, null))
  const fillWithBots = () => runControl(() => api.games.fillWithBots(gameId))
  const endGame = () => runControl(() => api.games.end(gameId))
  const makeAdmin = userId => runControl(() => api.games.makeAdmin(gameId, userId))

  // Leaves the page for the lobby once the server agrees.
  async function leaveBy(request) {
    setLeaving(true)
    setFailure(null)
    try {
      await request()
      onNavigate('/lobby')
    } catch (e) {
      fail(e)
      setLeaving(false)
    }
  }
  const leaveNow = () => leaveBy(() => api.games.action(gameId, 'leave_now', {}, null))
  const leaveGame = () => leaveBy(() => api.games.leave(gameId))

  // Must live above any early returns to preserve Rules of Hooks: hook count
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
  // recap, whatever the game does next. The last human out gets Game Over.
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
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameData])

  // No answer, or a broken one, is a lost connection. An answer that says no
  // (such as an ended session) is shown in the server's words.
  const offline = !!hookError && (!hookError.status || hookError.status >= 500)
  const notFound = hookError?.status === 404
  let message = null
  if (failure?.moment === momentOf(gameData)) message = failure.message
  if (hookError && !offline && !notFound) message = hookError.message
  return {
    game: gameData, flow, lead,
    notFound, offline, failure: message, clearFailure: () => setFailure(null),
    settings: localSettings ?? readSettings(gameData?.settings), saveOptions,
    busy: actionLoading, leaving,
    departure: hasDeparted ? departure : null,
    redealError, botSuggestion, showBotSuggestion, setShowBotSuggestion,
    act, redeal, control, fillWithBots, leaveNow, leaveGame, endGame, makeAdmin,
  }
}

function lastCardKey(state, turnUserId) {
  if (!state) return null
  return `${state.handNumber}:${turnUserId}:${state.currentTrick?.length ?? 0}`
}

function stopTimer(ref) {
  clearTimeout(ref.current.timer)
  ref.current = { key: null, timer: null }
}
