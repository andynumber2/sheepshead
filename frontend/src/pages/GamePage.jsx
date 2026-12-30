import { useGameControl } from '../game/useGameControl.js'
import { words } from '../lib/wording.js'
import ActiveGame from './game/ActiveGame.jsx'
import WaitingRoom from './game/WaitingRoom.jsx'
import GameOver from './game/GameOver.jsx'
import Notice from './game/Notice.jsx'

// Picks the screen for what the game is doing.
export default function GamePage({ gameId, user, onNavigate }) {
  const control = useGameControl({ gameId, user, onNavigate })
  const { game, flow, departure } = control
  const shared = { onNavigate }

  if (control.notFound) return <Notice title={words.gameNotFound} {...shared} />
  if (!game) return <Notice title={control.failure ?? (control.offline ? words.connectionLost : words.loading)} {...shared} />

  // The last trick of the last hand stays on the table before anything else is shown.
  if (flow.frozen && flow.shown.state) return <ActiveGame control={control} user={user} onNavigate={onNavigate} />

  const viewerId = String(user.id)
  if (departure) {
    let title = words.youLeft
    if (departure.replaced) title = words.botTookSeat
    return <GameOver title={title} gameId={departure.gameId} handNumber={departure.handNumber} viewerId={viewerId} {...shared} />
  }
  if (game.status === 'complete') {
    return <GameOver title={words.gameOver} text={words.gameEnded} players={game.players} gameId={game.id} handNumber={game.last_hand_number} viewerId={viewerId} {...shared} />
  }
  if (game.status === 'waiting') {
    const seated = game.players.some(p => String(p.user_id) === viewerId && p.seat != null)
    if (seated) return <WaitingRoom control={control} user={user} onNavigate={onNavigate} />
    if (game.last_hand_number) return <GameOver title={words.paused} gameId={game.id} handNumber={game.last_hand_number} {...shared} />
    return <Notice title={words.notInGame} {...shared} />
  }
  if (!flow.shown.state) return <Notice title={words.loading} {...shared} />
  return <ActiveGame control={control} user={user} onNavigate={onNavigate} />
}
