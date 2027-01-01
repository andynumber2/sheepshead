import { useState } from 'react'
import './game.css'
import Button from '../../ui/Button.jsx'
import OptionList from '../../options/OptionList.jsx'
import ScoresList from './ScoresList.jsx'
import TestControls from './TestControls.jsx'
import { trickNumber } from '../../game/tableModel.js'
import { words } from '../../lib/wording.js'

/**
 * Everything that is not needed for the next play. Opening it never stops the
 * game. `ask` opens a question before anything that cannot be undone.
 */
export default function GameMenu({ game, viewer, control, wide, onOpen, ask }) {
  const [adminOpen, setAdminOpen] = useState(false)
  const { me, isTestAdmin, watching, covered } = viewer
  const { busy, leaving } = control
  const disabled = busy || leaving
  const others = game.players.filter(p => p !== me && p.seat !== null)
  const plays = !watching && !covered
  const admin = !!game.is_admin && !watching

  return (
    <div className="menu">
      {game.state && (
        <p>
          <b>{game.name}</b><br />
          <span className="numbers">{words.whereWeAre(game.id, game.state.handNumber, trickNumber(game.state))}</span>
        </p>
      )}
      {isTestAdmin && game.state && (
        <TestControls state={game.state} players={game.players} turnUserId={viewer.turnUserId} showHands={!wide} busy={busy} onAct={control.act} />
      )}
      <OptionList settings={control.settings} canEdit={admin} onSave={control.saveOptions} />
      <ScoresList players={game.players} />
      <div className="menu-buttons">
        <Button onClick={() => onOpen({ kind: 'history' })}>{words.handHistory}</Button>
        <Button onClick={() => onOpen({ kind: 'rules' })}>{words.rules}</Button>
        {game.state && <Button className="is-full" onClick={() => onOpen({ kind: 'feedback' })}>{words.feedback.title}</Button>}
      </div>
      {!watching && (
        <section>
          <h2>{words.mySettings}</h2>
          <label className="check">
            <input type="checkbox" checked={control.showBotSuggestion} onChange={e => control.setShowBotSuggestion(e.target.checked)} />
            <span>{words.showSuggestion}<span className="soft small"><br />{words.showSuggestionHint}</span></span>
          </label>
        </section>
      )}
      <div className="menu-buttons">
        {plays && (
          <>
            <Button disabled={disabled} onClick={() => control.control('leave_after_hand', { on: !me.leave_after_hand })}>
              {me.leave_after_hand ? words.stayAfter : words.leaveAfter}
            </Button>
            <Button kind="danger" disabled={disabled} onClick={() => ask('leaveNow')}>{words.leaveNow}</Button>
          </>
        )}
        {others.filter(p => p.can_be_replaced).map(p => (
          <Button key={p.user_id} className="is-full" disabled={disabled} onClick={() => control.control('replace_with_bot', { user_id: p.user_id })}>
            {words.replaceWithBot(p.username)}
          </Button>
        ))}
        {admin && <Button className="is-full" aria-expanded={adminOpen} onClick={() => setAdminOpen(open => !open)}>{words.admin}</Button>}
        {admin && adminOpen && <AdminButtons game={game} others={others} control={control} disabled={disabled} ask={ask} />}
      </div>
    </div>
  )
}

function AdminButtons({ game, others, control, disabled, ask }) {
  const humans = others.filter(p => !p.is_bot && !p.stand_in && String(p.user_id) !== String(game.admin_user_id))
  const bots = others.filter(p => p.is_bot)
  return (
    <>
      {humans.map(p => (
        <Button key={p.user_id} disabled={disabled} onClick={() => control.makeAdmin(p.user_id)}>{words.makeAdmin(p.username)}</Button>
      ))}
      {bots.map(p => (
        <Button key={p.user_id} disabled={disabled} onClick={() => control.control('leave_after_hand', { on: !p.leave_after_hand, user_id: p.user_id })}>
          {p.leave_after_hand ? words.keepBot(p.username) : words.removeBotAfter(p.username)}
        </Button>
      ))}
      <Button kind="danger" className="is-full" disabled={disabled} onClick={() => ask('endGame')}>{words.endGame}</Button>
    </>
  )
}
