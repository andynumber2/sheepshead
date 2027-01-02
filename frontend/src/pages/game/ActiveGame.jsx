import { useRef, useState } from 'react'
import Table from '../../table/Table.jsx'
import Hand from '../../table/Hand.jsx'
import TopBar from '../../table/TopBar.jsx'
import Decision from '../../table/Decision.jsx'
import ResultPanel, { NoPickPanel } from '../../table/ResultPanel.jsx'
import LastTrick, { LastTrickButton } from '../../table/LastTrick.jsx'
import StatusLine from '../../ui/StatusLine.jsx'
import Button from '../../ui/Button.jsx'
import CardTile from '../../ui/CardTile.jsx'
import OptionList from '../../options/OptionList.jsx'
import MisdealTable from './MisdealTable.jsx'
import ScoresList from './ScoresList.jsx'
import TestControls from './TestControls.jsx'
import { useOverlays } from './Overlays.jsx'
import { words } from '../../lib/wording.js'
import { sortCards } from '../../lib/cards.js'
import { arrangeSeats, buildSeats, calledText, lastTrickOf, phaseText, stakesOf, viewerOf } from '../../game/tableModel.js'
import { cardPosition, legalCardIds, withUnderCard } from '../../game/turns.js'
import { nextSlots } from '../../game/handSlots.js'
import { statusFor } from '../../game/statusLine.js'
import { crackChoice } from '../../game/decisions.js'
import { useSecondsLeft } from '../../game/useSecondsLeft.js'
import { useSelection } from '../../game/useSelection.js'
import { useWide } from '../../game/useWide.js'

const LIFT_LIMIT = { burying: 2 }   // one card in every other phase

/** A game being played: the table, the hand, and everything around them. */
export default function ActiveGame({ control, user, onNavigate }) {
  const { flow } = control
  const { shown: game, hold, trick, result, paused } = flow
  const { state, players } = game
  const viewer = viewerOf(game, user)
  const { viewerId, turnUserId, isTestAdmin, watching, covered } = viewer
  const wide = useWide()
  const overlays = useOverlays({ game, viewer, control, wide })
  const [underChoice, setUnderChoice] = useState(null)   // { hand, suit }

  // While a trick or a result is showing, nobody acts.
  const actorId = paused ? null : viewer.actorId
  const isTurn = actorId !== null && turnUserId === actorId
  const underSuit = state.phase === 'calling' && underChoice?.hand === state.handNumber ? underChoice.suit : null
  const setUnderSuit = suit => setUnderChoice({ hand: state.handNumber, suit })

  const selection = useSelection({
    resetKey: [state.handNumber, state.phase, turnUserId, state.tricks.length, state.currentTrick.length, underSuit].join(':'),
    limit: LIFT_LIMIT[state.phase] ?? 1,
  })

  const handOf = uid => withUnderCard(state, uid, state.hands[uid] ?? [])
  const choices = isTurn ? choosable(state, actorId, handOf(actorId), underSuit) : null

  async function act(type, payload, actAs = actorId) {
    const asOther = actAs !== viewer.myUserId ? actAs : null
    const worked = await control.act(type, payload, asOther)
    if (!worked) selection.clear()
  }

  function tap(id) {
    if (control.busy) return
    control.clearFailure()
    if (state.phase === 'playing' && selection.lifted.includes(id)) return act('play_card', { cardId: id, ...cardPosition(state) })
    selection.toggle(id)
  }

  const suggestion = isTurn && !control.busy ? control.botSuggestion : null

  // The phone has one place for a hand, so in a test game it shows the hand of
  // whoever has the turn. On desktop every hand is at its own seat.
  const seatHands = isTestAdmin && wide
  let handId = viewerId
  if (isTestAdmin && !wide && viewer.actorId) handId = viewer.actorId
  const slots = useHandSlots(state, handId, handId ? handOf(handId) : [])

  // The live game can already be in the next hand while the last one is shown.
  const { lead } = control
  const leadEnd = lead.handNumber === state.handNumber ? lead.endsAt : null
  const leadSeconds = useSecondsLeft(leadEnd)
  // The bot's card takes a moment to arrive. A player who has just reached the
  // table is about to be given time, so for them it is not up yet.
  const crackTimeIsUp = leadEnd !== null && leadSeconds === 0 && !lead.waitsForYou

  const status = statusFor({
    // Behind an open result the line still speaks to the player whose turn it is.
    state, players, actorId: hold || flow.frozen ? null : viewer.actorId, viewerId, hold, over: flow.oldHand, underSuit, leadSeconds, crackTimeIsUp,
    offline: control.offline, failure: control.failure,
  })
  const coveredNow = covered && !hold && !control.offline

  let cover = null
  if (flow.notice) cover = <NoPickPanel notice={flow.notice} onClose={flow.closeNotice} />
  if (result) {
    const yourTurn = viewer.viewerId && !viewer.me.stand_in && turnUserId === viewer.viewerId
    cover = (
      <ResultPanel
        result={result} viewerId={viewerId}
        nextLabel={yourTurn ? words.nextHandYourTurn : words.nextHand}
        onNext={flow.closeResult}
        onSeeHand={() => overlays.open({ kind: 'recap', handNumber: result.digest.handNumber })}
        onHistory={() => overlays.open({ kind: 'history' })}
      />
    )
  }

  if (state.phase === 'misdeal') {
    return (
      <Frame bar={<Bar state={state} players={players} viewerId={viewerId} onMenu={() => overlays.open({ kind: 'menu' })} />} side={<Side {...{ game, control, viewer, isTestAdmin }} />} overlays={overlays}>
        {cover && <div className="misdeal"><div className="panel">{cover}</div></div>}
        {!cover && (
          <MisdealTable
            state={state} players={players} viewerId={viewerId}
            canRedeal={!watching && !covered} onRedeal={() => control.redeal(state.handNumber)} busy={control.busy}
            error={control.redealError?.handNumber === state.handNumber ? control.redealError.message : null}
          />
        )}
      </Frame>
    )
  }

  const seats = buildSeats({ players, state, viewerId, adminUserId: game.admin_user_id, trick, turnUserId: hold || flow.oldHand ? null : turnUserId })
  const lastTrick = lastTrickOf(state, players, viewerId)

  let prompt = null
  if (actorId && !coveredNow) {
    prompt = decisionFor({ state, actorId, isTestAdmin, crackTimeIsUp, lifted: selection.lifted, underSuit, setUnderSuit, act, busy: control.busy, suggestion: suggestion?.actionLabel, secondsLeft: leadSeconds })
  }

  // The bot plays cards for this player, so the way back cannot sit on the table,
  // where those cards land.
  let takeSeatBack = null
  if (coveredNow) takeSeatBack = <Button kind="primary" onClick={() => control.control('take_seat_back', {})} busy={control.busy}>{words.takeSeatBack}</Button>
  const statusShown = coveredNow && !status.error ? { text: words.botPlaysForYou } : status

  const extras = seatExtras({ state, players, viewer, paused, prompt, act, control })
  const hands = {}
  if (seatHands) {
    for (const uid of Object.keys(state.hands).filter(id => id !== viewerId)) {
      hands[uid] = <SeatHand hand={handOf(uid)} choices={uid === actorId ? choices : null} lifted={selection.lifted} onTap={tap} />
    }
  }

  return (
    <Frame
      bar={<Bar state={state} players={players} viewerId={viewerId} holding={!!hold} onMenu={() => overlays.open({ kind: 'menu' })} />}
      side={<Side {...{ game, control, viewer, isTestAdmin, lastTrick }} />}
      overlays={overlays}
    >
      <Table
        seats={seats} slots={state.phase === 'playing'} extras={extras} hands={hands} blind={state.phase === 'picking' ? state.blind.length : 0} prompt={prompt} cover={cover}
        corner={lastTrick && <LastTrickButton trick={lastTrick} onOpen={() => overlays.open({ kind: 'trick' })} />}
      />
      <StatusLine {...statusShown} action={takeSeatBack} />
      {watching && !isTestAdmin && (
        <div className="hand-note">
          <p>{words.watching}</p>
          <Button onClick={() => onNavigate('/lobby')}>{words.backToLobby}</Button>
        </div>
      )}
      {(!watching || isTestAdmin) && (
        <Hand slots={slots} legalIds={handId === actorId ? choices : null} lifted={selection.lifted} suggestedIds={suggestion?.ids ?? []} onTap={tap} />
      )}
    </Frame>
  )
}

// The cards the player may choose from right now, or null when there is
// nothing to choose.
function choosable(state, uid, hand, underSuit) {
  if (state.phase === 'playing') return legalCardIds(state, uid)
  if (state.phase === 'burying') return hand.map(c => c.id).filter(id => !(state.pickerMustHold ?? []).includes(id))
  if (state.phase === 'calling' && underSuit) return hand.map(c => c.id)
  return null
}

// In a test game each seat has its own crack button, so the prompt leaves it out.
function decisionFor({ state, actorId, isTestAdmin, crackTimeIsUp, act, ...rest }) {
  const beforePlay = ['picking', 'burying', 'calling'].includes(state.phase)
  const canCrack = !isTestAdmin && !crackTimeIsUp && crackChoice(state, actorId)
  if (!beforePlay && !canCrack) return null
  const isActorsMove = state.phase === 'picking' ? state.pickOrder[state.pickIndex] === actorId : state.picker === actorId
  if (beforePlay && !isActorsMove) return null
  return <Decision key={`${state.handNumber}:${state.phase}`} state={state} userId={actorId} onAct={(type, payload) => act(type, payload)} {...rest} />
}

function seatExtras({ state, players, viewer, paused, prompt, act, control }) {
  const extras = {}
  for (const player of arrangeSeats(players, viewer.viewerId)) {
    if (!player) continue
    const uid = String(player.user_id)
    const nodes = []
    const canReplace = player.can_be_replaced && uid !== viewer.viewerId && !prompt && !paused
    const hasCard = state.currentTrick.some(p => p.userId === uid)
    if (canReplace && !hasCard) {
      nodes.push(<Button key="replace" onClick={() => control.control('replace_with_bot', { user_id: player.user_id })} disabled={control.busy}>{words.replaceWithBot(player.username)}</Button>)
    }
    const crack = viewer.isTestAdmin && !paused && crackChoice(state, uid)
    if (crack) nodes.push(<Button key="crack" onClick={() => act(crack, undefined, uid)} disabled={control.busy}>{words[crack]}</Button>)
    if (nodes.length > 0) extras[uid] = nodes
  }
  return extras
}

// Another player's hand in a test game: tiles that can be played from the seat.
function SeatHand({ hand, choices, lifted, onTap }) {
  return (
    <div className="seat-hand">
      {sortCards(hand).map(({ id }) => {
        if (!choices) return <CardTile key={id} id={id} />
        const allowed = choices.includes(id)
        return (
          <button key={id} type="button" aria-pressed={lifted.includes(id)} aria-disabled={!allowed || undefined} onClick={() => { if (allowed) onTap(id) }}>
            <CardTile id={id} />
          </button>
        )
      })}
    </div>
  )
}

function useHandSlots(state, uid, cards) {
  const known = useRef(new Map())
  const slots = nextSlots(known.current.get(uid), { handNumber: state.handNumber, phase: state.phase, cards })
  known.current.set(uid, slots)
  return slots.cards
}

function Bar({ state, players, viewerId, holding = false, onMenu }) {
  const nameOf = id => players.find(p => String(p.user_id) === id)?.username ?? id
  return <TopBar called={calledText(state, nameOf, viewerId)} phase={phaseText(state, holding)} stakes={stakesOf(state)} onMenu={onMenu} />
}

function Side({ game, control, viewer, isTestAdmin, lastTrick = null }) {
  return (
    // It can scroll, so the keyboard must reach it even when it holds no buttons.
    <aside className="side" tabIndex={0}>
      <section className="side-last">
        <h2>{words.lastTrick}</h2>
        <LastTrick trick={lastTrick} />
      </section>
      <ScoresList players={game.players} />
      {isTestAdmin
        ? <TestControls state={game.state} players={game.players} turnUserId={viewer.turnUserId} showHands={false} busy={control.busy} onAct={control.act} />
        : <OptionList settings={control.settings} canEdit={!!game.is_admin && !viewer.watching} onSave={control.saveOptions} />}
    </aside>
  )
}

function Frame({ bar, side, overlays, children }) {
  return (
    <div className="game-space">
      <div className="game">
        {bar}
        {children}
        {side}
      </div>
      <div className="upright">{words.turnUpright}</div>
      {overlays.node}
    </div>
  )
}
