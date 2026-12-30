import { useState } from 'react'
import { useGameControl } from '../game/useGameControl.js'
import { currentTurnPlayer, legalCardIds, withUnderCard } from '../game/turns.js'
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
  const {
    game: gameData, error, settings: currentSettings, applySettings, busy: actionLoading, leaving, departure,
    displayedTrick, redealError, botSuggestion, showBotSuggestion, setShowBotSuggestion,
    act, send, redeal, control, fillWithBots, leaveNow, leaveGame, endGame, makeAdmin,
  } = useGameControl({ gameId, user, onNavigate })
  const [showOptions, setShowOptions] = useState(false)
  const myUserId = String(user.id)

  // The server decides whether the game ends (another human may leave while the
  // question is open); this only picks the text that matches the seats right now.
  function handleLeaveNow() {
    const otherHumanPlaying = (gameData?.players ?? []).some(p =>
      String(p.user_id) !== myUserId && !p.is_bot && p.stand_in == null
    )
    let message = 'Leave now? A bot will finish this hand for you, and its result counts toward your score.'
    if (!otherHumanPlaying) message = "Leave now? You're the last player, so the game will end and this hand won't count."
    if (window.confirm(message)) return leaveNow()
  }

  function handleEndGame() {
    let message = "End this game for everyone? The current hand won't count."
    if (gameData?.status === 'waiting') message = 'End this game for everyone?'
    if (window.confirm(message)) return endGame()
  }

  function handleLeave() {
    if (window.confirm('Leave this game?')) return leaveGame()
  }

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

  // ── Seat removed after a hand ───────────────────────────────────────────────
  if (departure) {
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
            onUpdated={applySettings}
            onClose={() => setShowOptions(false)}
            role={isGameAdmin ? 'admin' : 'player'}
            botSuggestionEnabled={showBotSuggestion}
            onBotSuggestionChange={setShowBotSuggestion}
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
              <button className="secondary" onClick={fillWithBots}>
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

  activeHand = withUnderCard(state, effectiveUserId, activeHand)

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
    const hand = withUnderCard(state, uid, state.hands?.[uid] ?? [])
    // In test mode, the global admin can play directly out of any seat's hand
    // when it's that player's turn. (For the bottom seat — i.e. yourself —
    // playability is wired up below in the JSX as before.)
    const seatIsActingTarget =
      isTestMode && user.is_admin
      && state.phase === 'playing'
      && uid === turnUserId
      && uid !== viewerId
    const seatLegalIds = seatIsActingTarget
      ? legalCardIds(state, uid)
      : undefined

    // Crack/recrack buttons: show in test mode during the cracking window
    const isSeatOpponent = uid !== state.picker && uid !== state.partner
    const seatPassedAtPicking = state.pickOrder.slice(0, state.pickIndex).includes(uid)
    const actAs = uid !== viewerId ? uid : null
    const onCrack   = crackWindowOpen && isSeatOpponent && state.crackState === null && !seatPassedAtPicking
      ? () => send('crack', {}, actAs)
      : undefined
    const onRecrack = crackWindowOpen && !isSeatOpponent && state.crackState === 'cracked'
      ? () => send('recrack', {}, actAs)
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
              send('play_card', { cardId: card.id }, uid)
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
  const legalIds = isMyPlayingTurn ? legalCardIds(state, effectiveUserId) : []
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
          onRedeal={() => redeal(state.handNumber)}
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
            onUpdated={applySettings}
            onClose={() => setShowOptions(false)}
            role={isGameAdmin ? 'admin' : 'player'}
            botSuggestionEnabled={showBotSuggestion}
            onBotSuggestionChange={setShowBotSuggestion}
          />
        </div>
        <div style={{ marginTop: 'auto', width: '100%', paddingTop: 8 }}>
          <GameControls
            players={players}
            myUserId={myUserId}
            isGameAdmin={isGameAdmin}
            adminUserId={adminUserId}
            busy={leaving}
            onAction={control}
            onLeaveNow={handleLeaveNow}
            onEndGame={handleEndGame}
            onMakeAdmin={makeAdmin}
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
            ? (card) => { if (legalIds.includes(card.id)) send('play_card', { cardId: card.id }, isActingForBot ? turnUserId : null) }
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
            onAction={(type, payload) => act(type, payload, isActingForBot ? turnUserId : null)}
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
            onClick={() => send('rewind_play', {})}
            disabled={!canRewindPlay || actionLoading}
            style={{ fontSize: '0.8rem' }}
          >
            Rewind Play
          </button>
          <button
            className="secondary"
            onClick={() => send('rewind_trick', {})}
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
