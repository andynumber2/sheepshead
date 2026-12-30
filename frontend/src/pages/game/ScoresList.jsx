import './game.css'
import { words, signed } from '../../lib/wording.js'
import { isBotSeat } from '../../game/tableModel.js'

// Scores in three labelled columns. Bots are named as such, because a phone has
// no hover to show it on their seat.
export default function ScoresList({ players, title = words.scores }) {
  return (
    <table className="scores">
      <caption>{title}</caption>
      <thead>
        <tr><td /><th scope="col">{words.thisGame}</th><th scope="col">{words.today}</th><th scope="col">{words.lifetime}</th></tr>
      </thead>
      <tbody>
        {players.map(p => (
          <tr key={p.user_id}>
            <th scope="row">{p.username}{isBotSeat(p) && ` ${words.botSuffix}`}</th>
            <td>{signed(p.score ?? 0)}</td>
            <td>{signed(p.day_score ?? 0)}</td>
            <td>{signed(p.lifetime_score ?? 0)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
