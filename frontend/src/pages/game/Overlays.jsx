import { useState } from 'react'
import Sheet from '../../ui/Sheet.jsx'
import Confirm from '../../ui/Confirm.jsx'
import GameMenu from './GameMenu.jsx'
import HandHistory from './HandHistory.jsx'
import FeedbackForm from './FeedbackForm.jsx'
import HandRecap from '../../recap/HandRecap.jsx'
import Replay from '../../recap/Replay.jsx'
import RulesContent from '../../rules/RulesContent.jsx'
import LastTrick from '../../table/LastTrick.jsx'
import { lastTrickOf } from '../../game/tableModel.js'
import { words } from '../../lib/wording.js'

// What each question asks, and what its button does.
function questionFor(kind, game, viewer, control) {
  const active = game.status === 'active'
  if (kind === 'leaveNow') {
    // The server decides whether the game ends (another human may leave while the
    // question is open); this only picks the text that matches the seats right now.
    const otherHuman = game.players.some(p => String(p.user_id) !== viewer.myUserId && !p.is_bot && p.stand_in == null)
    let question = words.ask.leaveNow
    if (!otherHuman) question = words.ask.leaveNowLast
    return { question, action: words.leaveNow, run: control.leaveNow }
  }
  if (kind === 'leaveGame') return { question: words.ask.leaveGame, action: words.leaveGame, run: control.leaveGame }
  let question = words.ask.endGame
  if (active) question = words.ask.endGameHand
  return { question, action: words.endGame, run: control.endGame }
}

/**
 * Everything that opens over the table: the menu, hand history, a recap, the
 * rules, the last trick, and questions. The player never leaves the page for
 * them, because a player who leaves can be replaced by a bot.
 */
export function useOverlays({ game, viewer, control, wide }) {
  const [open, setOpen] = useState(null)       // { kind, ... }, or null
  const [question, setQuestion] = useState(null)
  const [feedback, setFeedback] = useState(null)   // not sent yet; kept if the form is closed by accident
  const close = () => setOpen(null)
  const back = { onClose: close, closeLabel: words.backToTable }

  async function answer() {
    await questionFor(question, game, viewer, control).run()
    setQuestion(null)
    close()
  }

  let sheet = null
  if (open?.kind === 'menu') {
    sheet = <Sheet title={words.menu} {...back}><GameMenu game={game} viewer={viewer} control={control} wide={wide} onOpen={setOpen} ask={setQuestion} /></Sheet>
  } else if (open?.kind === 'history') {
    sheet = (
      <Sheet title={words.handHistory} {...back}>
        <HandHistory gameId={game.id} state={game.state} players={game.players} viewerId={viewer.viewerId} onOpenHand={handNumber => setOpen({ kind: 'recap', handNumber, from: open })} />
      </Sheet>
    )
  } else if (open?.kind === 'recap') {
    sheet = (
      <Sheet title={words.handRecap(open.handNumber)} wide {...back} onBack={open.from ? () => setOpen(open.from) : null} backLabel={words.back}>
        <HandRecap gameId={game.id} handNumber={open.handNumber} viewerId={viewer.viewerId} embedded onReplay={seq => setOpen({ kind: 'replay', handNumber: open.handNumber, seq, from: open })} />
      </Sheet>
    )
  } else if (open?.kind === 'replay') {
    sheet = (
      <Sheet title={words.replay.title(open.handNumber)} wide {...back} onBack={() => setOpen(open.from)} backLabel={words.back}>
        <Replay gameId={game.id} handNumber={open.handNumber} startSeq={open.seq} />
      </Sheet>
    )
  } else if (open?.kind === 'rules') {
    sheet = <Sheet title={words.rules} wide {...back}><RulesContent ruleId={open.ruleId} /></Sheet>
  } else if (open?.kind === 'feedback') {
    sheet = (
      <Sheet title={words.feedback.title} {...back}>
        <FeedbackForm gameId={game.id} handNumber={game.state?.handNumber} draft={feedback} onDraft={setFeedback} />
      </Sheet>
    )
  } else if (open?.kind === 'trick') {
    sheet = <Sheet title={words.lastTrick} {...back}><LastTrick trick={lastTrickOf(game.state, game.players, viewer.viewerId)} /></Sheet>
  }

  const asked = question && questionFor(question, game, viewer, control)
  return {
    open: setOpen,
    ask: setQuestion,
    node: (
      <>
        {sheet}
        {asked && <Confirm question={asked.question} action={asked.action} onConfirm={answer} onCancel={() => setQuestion(null)} busy={control.busy || control.leaving} />}
      </>
    ),
  }
}
