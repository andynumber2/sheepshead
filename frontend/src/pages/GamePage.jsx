import { useState, useEffect, useMemo, useRef } from 'react'
import { getLegalCards } from '@shared/gameEngine.js'
import { computeBotSuggestion } from '@shared/botSuggestion.js'
import { readSettings } from '@shared/gameSettings.js'
import { api } from '../lib/api.js'
import { useGameState } from '../hooks/useGameState.js'
import PlayerSeat from '../components/PlayerSeat.jsx'
import TrickArea, { LastTrickArea } from '../components/TrickArea.jsx'
import ActionPanel from '../components/ActionPanel.jsx'
import GameLog from '../components/GameLog.jsx'
import GameControls from '../components/GameControls.jsx'
import ScoreBoard from '../components/ScoreBoard.jsx'
import GameOptionsPanel from '../components/GameOptionsPanel.jsx'
import SettingsSummary from '../components/SettingsSummary.jsx'
import MisdealPanel from '../components/MisdealPanel.jsx'
import HandRecap from '../components/recap/HandRecap.jsx'
import { resolveLogNames } from '../lib/logNames.js'

const SUIT_SYMBOLS = { C: '♣', D: '♦', H: '♥', S: '♠' }

// ── Seat layout (you at bottom, 4 opponents around the arc) ──────────────────
// 5-seat positions: bottom, left, top-left, top-right, right
function getRelativeSeats(players, myUserId) {
  const sorted = [...players].sort((a, b) => a.seat - b.seat)
  const myIdx  = sorted.findIndex(p => String(p.user_id) === String(myUserId))
  if (myIdx === -1) return { bottom: null, left: null, topLeft: null, topRight: null, right: null }
  const get = (offset) => sorted[(myIdx + offset) % sorted.length] ?? null
  return {
    bottom:   get(0),   // you
    left:     get(1),   // next player (clockwise from your perspective at the table)
    topLeft:  get(2),
    topRight: get(3),
    right:    get(4),
  }
}

// ── Current turn helper ───────────────────────────────────────────────────────
function currentTurnPlayer(state) {
  if (!state) return null
  const { phase, pickOrder, pickIndex, currentTrick, currentLeader } = state
  if (phase === 'picking')                            return pickOrder?.[pickIndex] ?? null
  if (phase === 'burying' || phase === 'calling')  return state.picker
  if (phase === 'playing') {
    const played    = (currentTrick ?? []).map(p => p.userId)
    const leaderIdx = pickOrder.indexOf(currentLeader)
    for (let i = 0; i < 5; i++) {
      const uid = pickOrder[(leaderIdx + i) % 5]
      if (!played.includes(uid)) return uid
    }
  }
  return null
}

// ── Legal cards (the engine owns the rules) ───────────────────────────────────
function getLegalCardIds(state, userId) {
  return getLegalCards(state, userId).map(c => c.id)
}

// ── Recap of the last completed hand ──────────────────────────────────────────
// The replay opens in a new tab, like the Play History links, so the viewer
// keeps this screen.
function LastHandRecap({ gameId, handNumber }) {
  if (!handNumber) return null
  return (
    <HandRecap
      gameId={gameId}
      handNumber={handNumber}
      onNavigate={path => window.open(`#${path}`, '_blank', 'noopener')}
    />
  )
}

// ── Main GamePage ─────────────────────────────────────────────────────────────
export default function GamePage({ gameId, user, onNavigate }) {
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
  const [showOptions, setShowOptions]       = useState(false)
  const [showBotSuggestion, setShowBotSuggestion] = useState(() => {
    try {
      return localStorage.getItem('sheepshead:showBotSuggestion') === 'true'
    } catch {
      return false
    }
  })

  const handleBotSuggestionChange = (next) => {
    setShowBotSuggestion(next)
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
    const ids = getLegalCardIds(state, effectiveUserId)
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
      fireAction('play_card', { cardId }, isActingForBot ? turnUserId : null)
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
  async function handleAction(type, payload, actAs = null) {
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
  // rewind buttons): the refresh in handleAction already shows the current state.
  function fireAction(type, payload, actAs = null) {
    handleAction(type, payload, actAs).catch(e => console.warn(`Action ${type} rejected: ${e.message}`))
  }

  // A conflict or a too-early rejection means the table moved on or the wait
  // is not over; the refresh shows the truth, so those need no message. Any
  // other failure shows the server's message in the misdeal panel, tied to the
  // hand so a new hand never shows it.
  async function handleRedeal(handNumber) {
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

  function handleSettingsUpdate(result) {
    setLocalSettings(prev => readSettings({ ...prev, ...result.settings }))
  }

  async function handleFillWithBots() {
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

  async function handleControlAction(type, payload) {
    await runControl(() => api.games.action(gameId, type, payload, null))
  }

  // The server decides whether the game ends (another human may leave while the
  // dialog is open); this only picks the text that matches the seats right now.
  async function handleLeaveNow() {
    const otherHumanPlaying = (gameData?.players ?? []).some(p =>
      String(p.user_id) !== myUserId && !p.is_bot && p.stand_in == null
    )
    let message = 'Leave now? A bot will finish this hand for you, and its result counts toward your score.'
    if (!otherHumanPlaying) message = "Leave now? You're the last player, so the game will end and this hand won't count."
    if (!window.confirm(message)) return
    setLeaving(true)
    try {
      await api.games.action(gameId, 'leave_now', {}, null)
      onNavigate('/lobby')
    } catch (e) {
      setError(e.message)
      setLeaving(false)
    }
  }

  async function handleEndGame() {
    const message = gameData?.status === 'waiting'
      ? 'End this game for everyone?'
      : "End this game for everyone? The current hand won't count."
    if (!window.confirm(message)) return
    await runControl(() => api.games.end(gameId))
  }

  async function handleMakeAdmin(userId) {
    await runControl(() => api.games.makeAdmin(gameId, userId))
  }

  async function handleLeave() {
    if (!window.confirm('Leave this game?')) return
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

  // ── Loading / error ─────────────────────────────────────────────────────────
  if (error) return (
    <div style={{ padding: 32, color: '#fff' }}>
      <p>Error: {error}</p>
      <button onClick={() => onNavigate('/lobby')}>Back to lobby</button>
    </div>
  )
  if (!gameData) return (
    <div style={{ padding: 32, color: '#fff' }} aria-busy="true">Loading game…</div>
  )

  const {
    players,
    state,
    status,
    is_admin:      isGameAdmin,
    admin_user_id: adminUserId,
    settings: {
      is_test_mode:    isTestMode,
    } = {},
  } = gameData

  const currentSettings = localSettings ?? readSettings(gameData.settings)

  // ── Seat removed after a hand ───────────────────────────────────────────────
  if (hasDeparted) {
    let heading = 'You left the game'
    if (departure.replaced) heading = 'A bot took your seat'
    return (
      <div style={{ padding: 32, color: '#fff' }}>
        <div style={{ textAlign: 'center', marginBottom: 24 }}>
          <h2>{heading}</h2>
          <button onClick={() => onNavigate('/lobby')}>Back to lobby</button>
        </div>
        <LastHandRecap gameId={departure.gameId} handNumber={departure.handNumber} />
      </div>
    )
  }

  // ── Game ended ──────────────────────────────────────────────────────────────
  if (status === 'complete') {
    return (
      <>
        <div style={{ padding: 32, color: '#fff', maxWidth: 500, margin: '40px auto', textAlign: 'center' }}>
          <h2>Game Over</h2>
          <p>This game has ended.</p>
          <ScoreBoard players={players} />
          <button style={{ marginTop: 16 }} onClick={() => onNavigate('/lobby')}>Back to lobby</button>
        </div>
        <LastHandRecap gameId={gameData.id} handNumber={gameData.last_hand_number} />
      </>
    )
  }

  // ── Waiting for players ─────────────────────────────────────────────────────
  if (status === 'waiting') {
    if (!players.some(p => String(p.user_id) === myUserId)) return null
    const amIn = true
    return (
      <>
        <div style={{ padding: 32, color: '#fff', maxWidth: 500, margin: '0 auto' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
            <h2 style={{ margin: 0 }}>{gameData.name}</h2>
            {amIn && (
              <button className="outline contrast" onClick={handleLeave}
                aria-busy={leaving} disabled={leaving} style={{ fontSize: '0.85rem' }}>
                Leave game
              </button>
            )}
          </div>

          <div style={{ marginTop: 8 }}>
            <div style={{ fontSize: '0.72rem', color: '#888', marginBottom: 3 }}>Game options</div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
              <SettingsSummary
                settings={currentSettings}
                style={{ color: '#ccc', fontSize: '0.85rem' }}
              />
              <button className="outline" style={{ fontSize: '0.8rem', padding: '2px 10px' }}
                onClick={() => setShowOptions(true)}>
                ⚙ Options
              </button>
            </div>
          </div>
          <GameOptionsPanel
            mode="update"
            gameId={gameId}
            open={showOptions}
            values={currentSettings}
            onUpdated={handleSettingsUpdate}
            onClose={() => setShowOptions(false)}
            role={isGameAdmin ? 'admin' : 'player'}
            botSuggestionEnabled={showBotSuggestion}
            onBotSuggestionChange={handleBotSuggestionChange}
          />

          <p style={{ marginTop: 16 }}>Waiting for players… ({players.length}/5)</p>
          <ul>{players.map(p => (
            <li key={p.user_id}>
              {p.username}
              {String(p.user_id) === String(adminUserId) && (
                <span className="badge badge-game-admin" aria-label="Game admin" style={{ marginLeft: 6 }} />
              )}
            </li>
          ))}</ul>
          <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
            {isGameAdmin && !isTestMode && players.length < 5 && (
              <button className="secondary" onClick={handleFillWithBots}>
                Fill with Bots
              </button>
            )}
            {isGameAdmin && (
              <button className="outline contrast" onClick={handleEndGame}>End game</button>
            )}
            <button className="outline" onClick={() => onNavigate('/lobby')}>
              Back to lobby
            </button>
          </div>
        </div>
        <LastHandRecap gameId={gameData.id} handNumber={gameData.last_hand_number} />
      </>
    )
  }

  if (!state) return <div style={{ padding: 32, color: '#fff' }}>Waiting for game state…</div>

  // ── Active game setup ───────────────────────────────────────────────────────
  // A viewer who left sees the table exactly as a non-member spectator does:
  // no seat of their own, no hand, no controls. A replaced viewer keeps their seat.
  const myPlayer = players.find(p => String(p.user_id) === myUserId)
  const viewerId = myPlayer?.stand_in === 'left' ? null : myUserId
  const seats      = getRelativeSeats(players, viewerId)
  const myHand     = state.hands?.[viewerId] ?? []
  const turnUserId = currentTurnPlayer(state)

  // Test mode: global admin can act for any player
  const isActingForBot = isTestMode && user.is_admin && turnUserId !== viewerId && turnUserId !== null
  const actingForPlayer = isActingForBot ? players.find(p => String(p.user_id) === turnUserId) : null
  const effectiveUserId = isActingForBot ? turnUserId : viewerId
  let activeHand        = isActingForBot
    ? (state.hands?.[turnUserId] ?? []).filter(c => !c.hidden)
    : myHand

  // If the effective viewer is the picker and there is an unplayed under card,
  // append it to the hand so it renders as a clickable face-down tile.
  if (effectiveUserId === state.picker && state.underCard && !state.underCard.played) {
    activeHand = [
      ...activeHand,
      { id: 'UNDER_CARD', hidden: true, isUnderCard: true, faceDown: true },
    ]
  }

  const dealerUserId  = state.pickOrder ? state.pickOrder[4] : null
  const pickerUserId  = state.picker
  const partnerUserId  = (state.partnerRevealed && (state.reveal_partner ?? false)) ? state.partner : null

  // Called ace display
  const calledAce       = state.calledAce
  const showPartnerName = state.partnerRevealed && (state.reveal_partner ?? false)
  const partnerPlayer   = showPartnerName && state.partner
    ? players.find(p => String(p.user_id) === String(state.partner))
    : null

  // Crack/recrack window: test mode admin can act for any seat before first card
  const crackWindowOpen =
    isTestMode && user.is_admin
    && state.phase === 'playing'
    && !state.isLeaster
    && (state.tricks ?? []).length === 0
    && (state.currentTrick ?? []).length === 0

  const canRewindPlay  = isTestMode && user.is_admin && state.phase === 'playing'
    && ((state.currentTrick?.length ?? 0) > 0 || (state.tricks ?? []).length > 0)
  const canRewindTrick = isTestMode && user.is_admin && state.phase === 'playing'
    && ((state.tricks ?? []).length > 0 || (state.currentTrick ?? []).length > 0)

  function seatProps(player) {
    if (!player) return {}
    const uid  = String(player.user_id)
    let hand = state.hands?.[uid] ?? []
    // Append the under card pseudo entry for the picker so it renders as a
    // face-down, clickable tile alongside the rest of their hand.
    if (uid === state.picker && state.underCard && !state.underCard.played) {
      hand = [
        ...hand,
        { id: 'UNDER_CARD', hidden: true, isUnderCard: true, faceDown: true },
      ]
    }
    // In test mode, the global admin can play directly out of any seat's hand
    // when it's that player's turn. (For the bottom seat — i.e. yourself —
    // playability is wired up below in the JSX as before.)
    const seatIsActingTarget =
      isTestMode && user.is_admin
      && state.phase === 'playing'
      && uid === turnUserId
      && uid !== viewerId
    const seatLegalIds = seatIsActingTarget
      ? getLegalCardIds(state, uid)
      : undefined

    // Crack/recrack buttons: show in test mode during the cracking window
    const isSeatOpponent = uid !== state.picker && uid !== state.partner
    const seatPassedAtPicking = state.pickOrder.slice(0, state.pickIndex).includes(uid)
    const actAs = uid !== viewerId ? uid : null
    const onCrack   = crackWindowOpen && isSeatOpponent && state.crackState === null && !seatPassedAtPicking
      ? () => fireAction('crack', {}, actAs)
      : undefined
    const onRecrack = crackWindowOpen && !isSeatOpponent && state.crackState === 'cracked'
      ? () => fireAction('recrack', {}, actAs)
      : undefined

    const blitz = (state.blitzes ?? []).find(b => b.userId === uid)

    return {
      isDealer:      uid === dealerUserId,
      isPicker:      uid === pickerUserId,
      isGoingAlone:  uid === pickerUserId && !!state.goingAlone,
      isPartner:     uid === partnerUserId,
      isYou:         uid === viewerId,
      isGameAdmin:   String(adminUserId) === uid,
      isActiveTurn:  uid === turnUserId,
      blitzType:     uid === pickerUserId ? blitz?.type : undefined,
      cardCount:     hand.length,
      dayScore:      player.day_score      ?? 0,
      lifetimeScore: player.lifetime_score ?? 0,
      hand,
      showFaceUp:    isTestMode && user.is_admin,
      playableIds:   seatLegalIds,
      onCardClick:   seatIsActingTarget
        ? (card) => {
            if (seatLegalIds.includes(card.id)) {
              fireAction('play_card', { cardId: card.id }, uid)
            }
          }
        : undefined,
      onCrack,
      onRecrack,
    }
  }

  const resolvedLog  = resolveLogNames(state.log ?? [], players)
    .filter(e => !/ played /.test(e) && !e.endsWith('won the trick.'))
  const currentTrick = state.currentTrick ?? []
  const lastTrick    = state.lastTrick    ?? []

  // A stand-in bot acts for a viewer who left or was replaced, so the viewer
  // gets no card clicks or decision controls.
  const viewerIsStandIn = !!myPlayer?.stand_in
  const isMyPlayingTurn = !viewerIsStandIn && state.phase === 'playing' && turnUserId === effectiveUserId
  const legalIds = isMyPlayingTurn ? getLegalCardIds(state, effectiveUserId) : []
  const isPickerOverlay = (state.phase === 'burying' || state.phase === 'calling') && state.picker === effectiveUserId

  const suggestedIdsForHand = botSuggestion && botSuggestion.kind === 'play'
    ? botSuggestion.ids
    : null

  const suggestedIdsForActionPanel = botSuggestion &&
    (botSuggestion.kind === 'call' || botSuggestion.kind === 'bury')
      ? botSuggestion.ids
      : null

  const suggestedActionForPanel = botSuggestion?.actionLabel ?? null

  // During a misdeal one panel takes the place of the seats, trick area, and
  // action panel. Only a seated human whose seat no bot is playing may redeal.
  const isMisdeal = state.phase === 'misdeal'
  const canRedeal = !!myPlayer && !myPlayer.stand_in
  let tableClass = 'game-table'
  if (isMisdeal) tableClass += ' game-table-misdeal'
  let redealMessage = null
  if (redealError?.handNumber === state.handNumber) redealMessage = redealError.message

  return (
    <div className={tableClass}>

      {isMisdeal && (
        <MisdealPanel
          state={state}
          players={players}
          canRedeal={canRedeal}
          onRedeal={() => handleRedeal(state.handNumber)}
          busy={actionLoading}
          error={redealMessage}
        />
      )}

      {!isMisdeal && <>
      {/* ── 5 seats ── */}
      <div className="seat-top-left">
        <PlayerSeat player={seats.topLeft}  {...seatProps(seats.topLeft)} />
      </div>
      <div className="seat-top-right">
        <PlayerSeat player={seats.topRight} {...seatProps(seats.topRight)} />
      </div>
      <div className="seat-left">
        <PlayerSeat player={seats.left}     {...seatProps(seats.left)} />
      </div>
      <div className="seat-right">
        <PlayerSeat player={seats.right}    {...seatProps(seats.right)} />
      </div>

      {/* ── Center trick ── */}
      <TrickArea
        trick={displayedTrick}
        seats={seats}
        blind={state.phase === 'picking' ? (state.blind ?? []) : []}
      />
      </>}

      {/* ── Right panel: last trick + game options + leave game ── */}
      <div className="last-trick-area">
        <LastTrickArea lastTrick={lastTrick} seats={seats} />
        <div style={{ width: '100%', borderTop: '1px solid rgba(255,255,255,0.1)', paddingTop: 8 }}>
          <div style={{ fontSize: '0.68rem', color: '#666', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 4 }}>Game options</div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <SettingsSummary
              settings={currentSettings}
              style={{ color: '#aaa', fontSize: '0.78rem' }}
            />
            <button className="outline" style={{ fontSize: '0.78rem', padding: '2px 8px' }}
              onClick={() => setShowOptions(true)}>
              ⚙ Options
            </button>
          </div>
          <GameOptionsPanel
            mode="update"
            gameId={gameId}
            open={showOptions}
            values={currentSettings}
            onUpdated={handleSettingsUpdate}
            onClose={() => setShowOptions(false)}
            role={isGameAdmin ? 'admin' : 'player'}
            botSuggestionEnabled={showBotSuggestion}
            onBotSuggestionChange={handleBotSuggestionChange}
          />
        </div>
        <div style={{ marginTop: 'auto', width: '100%', paddingTop: 8 }}>
          <GameControls
            players={players}
            myUserId={myUserId}
            isGameAdmin={isGameAdmin}
            adminUserId={adminUserId}
            busy={leaving}
            onAction={handleControlAction}
            onLeaveNow={handleLeaveNow}
            onEndGame={handleEndGame}
            onMakeAdmin={handleMakeAdmin}
          />
        </div>
      </div>

      {/* ── Info bar: called ace + partner reveal ── */}
      <div className="info-bar">
        {calledAce && (
          <span className="called-ace-badge">
            Partner: A{SUIT_SYMBOLS[calledAce.suit]}
            {partnerPlayer ? ` (${partnerPlayer.username})` : ''}
          </span>
        )}
        {state.goingAlone && (
          <span className="called-ace-badge" style={{ background: 'rgba(168,85,247,0.35)' }}>
            Picker is going alone
          </span>
        )}
        {state.isLeaster && (
          <span className="called-ace-badge" style={{ background: 'rgba(245,158,11,0.3)' }}>
            🃏 Leaster
          </span>
        )}
        {state.doublerMultiplier > 1 && (
          <span className="called-ace-badge" style={{ background: 'rgba(220,38,38,0.3)' }}>
            ×{state.doublerMultiplier} doubler
          </span>
        )}
      </div>

      {/* ── Your seat + hand (cards inside the seat box, playable on your turn) ── */}
      {!isMisdeal && <div className="seat-bottom" style={{ textAlign: 'center' }}>
        <PlayerSeat
          player={seats.bottom}
          {...seatProps(seats.bottom)}
          showFaceUp={true}
          noOverlap={true}
          playableIds={isMyPlayingTurn ? legalIds : undefined}
          suggestedIds={suggestedIdsForHand}
          onCardClick={isMyPlayingTurn
            ? (card) => { if (legalIds.includes(card.id)) fireAction('play_card', { cardId: card.id }, isActingForBot ? turnUserId : null) }
            : undefined}
        />
      </div>}

      {/* ── Action panel (hidden on your real playing turn — cards in seat instead) ── */}
      {!isMisdeal && !viewerIsStandIn && !(isMyPlayingTurn && !isActingForBot) && (
        <div className={`action-panel${isPickerOverlay ? ' action-panel-bury-overlay' : ''}`}>
          <ActionPanel
            state={state}
            myUserId={effectiveUserId}
            myHand={activeHand}
            onAction={(type, payload) => handleAction(type, payload, isActingForBot ? turnUserId : null)}
            loading={actionLoading}
            actingForName={isActingForBot ? (actingForPlayer?.username ?? turnUserId) : null}
            suggestedAction={suggestedActionForPanel}
            suggestedIds={suggestedIdsForActionPanel}
          />
        </div>
      )}

      {/* ── Test controls (admin rewind) ── */}
      {isTestMode && user.is_admin && state.phase === 'playing' && (
        <div style={{
          gridColumn: '1 / -1',
          display: 'flex',
          gap: 8,
          justifyContent: 'center',
          padding: '4px 0',
        }}>
          <button
            className="secondary"
            onClick={() => fireAction('rewind_play', {})}
            disabled={!canRewindPlay || actionLoading}
            style={{ fontSize: '0.8rem' }}
          >
            Rewind Play
          </button>
          <button
            className="secondary"
            onClick={() => fireAction('rewind_trick', {})}
            disabled={!canRewindTrick || actionLoading}
            style={{ fontSize: '0.8rem' }}
          >
            Rewind Trick
          </button>
        </div>
      )}

      {/* ── Game log ── */}
      <GameLog entries={resolvedLog} gameId={gameId} />


    </div>
  )
}
