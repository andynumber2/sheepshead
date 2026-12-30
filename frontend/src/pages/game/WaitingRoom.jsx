import './game.css'
import Table from '../../table/Table.jsx'
import ResultPanel from '../../table/ResultPanel.jsx'
import StatusLine from '../../ui/StatusLine.jsx'
import Button from '../../ui/Button.jsx'
import OptionList from '../../options/OptionList.jsx'
import { useOverlays } from './Overlays.jsx'
import { words } from '../../lib/wording.js'
import { buildSeats, viewerOf } from '../../game/tableModel.js'

/** The table before the game starts, or while it is paused with a seat open. */
export default function WaitingRoom({ control, user, onNavigate }) {
  const { game, flow, busy, leaving } = control
  const viewer = viewerOf(game, user)
  const overlays = useOverlays({ game, viewer, control, wide: false })
  const seats = buildSeats({ players: game.players, state: null, viewerId: viewer.viewerId, adminUserId: game.admin_user_id, trick: [], turnUserId: null })
  const disabled = busy || leaving
  const lastHand = game.last_hand_number

  const cover = flow.result && (
    <ResultPanel
      result={flow.result} viewerId={viewer.viewerId} nextLabel={words.done} onNext={flow.closeResult}
      onSeeHand={() => overlays.open({ kind: 'recap', handNumber: flow.result.digest.handNumber })}
      onHistory={() => overlays.open({ kind: 'history' })}
    />
  )
  let text = words.waitingForPlayers(game.players.length)
  if (control.failure) text = control.failure
  if (control.offline) text = words.connectionLost

  return (
    <main className="waiting">
      <h1 className="truncate" data-may-truncate>{game.name}</h1>
      <Table seats={seats} cover={cover} />
      <StatusLine text={text} error={control.offline || !!control.failure} />
      <div className="row">
        {game.is_admin && !game.settings?.is_test_mode && game.players.length < 5 && (
          <Button kind="attention" onClick={control.fillWithBots} busy={busy}>{words.fillWithBots}</Button>
        )}
        {lastHand && <Button onClick={() => overlays.open({ kind: 'recap', handNumber: lastHand })}>{words.lastHand}</Button>}
        <Button onClick={() => overlays.open({ kind: 'rules' })}>{words.whatRulesMean}</Button>
      </div>
      <section className="panel"><OptionList settings={control.settings} canEdit={!!game.is_admin} onSave={control.saveOptions} /></section>
      <div className="row">
        <Button onClick={() => onNavigate('/lobby')}>{words.backToLobby}</Button>
        <Button kind="danger" onClick={() => overlays.ask('leaveGame')} disabled={disabled}>{words.leaveGame}</Button>
        {game.is_admin && <Button kind="danger" onClick={() => overlays.ask('endGame')} disabled={disabled}>{words.endGame}</Button>}
      </div>
      {overlays.node}
    </main>
  )
}
