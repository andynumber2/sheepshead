import { useState } from 'react'

// Leave, replace, admin, and end controls for an active game. Plain buttons;
// the GUI redesign will move them later.
const small = { fontSize: '0.78rem', padding: '2px 8px' }

export default function GameControls({
  players, myUserId, isGameAdmin, adminUserId, busy,
  onAction, onLeaveNow, onEndGame, onMakeAdmin,
}) {
  const [adminOpen, setAdminOpen] = useState(false)
  const me = players.find(p => String(p.user_id) === String(myUserId))
  const others = players.filter(p => String(p.user_id) !== String(myUserId) && p.seat != null)
  const replaceable = players.filter(p => p.can_be_replaced)
  const makeAdminTargets = others.filter(p => !p.is_bot && !p.stand_in && String(p.user_id) !== String(adminUserId))
  const adminBots = others.filter(p => p.is_bot)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, width: '100%' }}>
      {me && !me.stand_in && (
        <>
          <button className="outline" style={small} disabled={busy}
            onClick={() => onAction('leave_after_hand', { on: !me.leave_after_hand })}>
            {me.leave_after_hand ? 'Stay after this hand' : 'Leave after this hand'}
          </button>
          <button className="outline contrast" style={small} disabled={busy} onClick={onLeaveNow}>
            Leave now
          </button>
        </>
      )}
      {me?.stand_in === 'replaced' && (
        <>
          <span style={{ fontSize: '0.8rem' }}>A bot is finishing this hand for you.</span>
          <button style={small} disabled={busy} onClick={() => onAction('take_seat_back', {})}>
            Take my seat back
          </button>
        </>
      )}
      {me?.stand_in === 'left' && (
        <span style={{ fontSize: '0.8rem' }}>You left this game. A bot is finishing the hand.</span>
      )}
      {replaceable.map(p => (
        <button key={p.user_id} className="secondary" style={small} disabled={busy}
          onClick={() => onAction('replace_with_bot', { user_id: p.user_id })}>
          {`Replace ${p.username} with bot`}
        </button>
      ))}
      {isGameAdmin && (
        <>
          <button className="outline secondary" style={small} aria-expanded={adminOpen}
            onClick={() => setAdminOpen(open => !open)}>
            Admin
          </button>
          {adminOpen && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, paddingLeft: 8,
              borderLeft: '2px solid rgba(255,255,255,0.2)' }}>
          {makeAdminTargets.map(p => (
            <button key={p.user_id} className="outline" style={small} disabled={busy}
              onClick={() => onMakeAdmin(p.user_id)}>
              Make admin
              <span style={{ marginLeft: 4, color: '#888' }}>({p.username})</span>
            </button>
          ))}
          {adminBots.map(p => (
            <button key={p.user_id} className="outline" style={small} disabled={busy}
              onClick={() => onAction('leave_after_hand', { on: !p.leave_after_hand, user_id: p.user_id })}>
              {p.leave_after_hand ? 'Keep this bot' : 'Remove after this hand'}
              <span style={{ marginLeft: 4, color: '#888' }}>({p.username})</span>
            </button>
          ))}
          <button className="outline contrast" style={small} disabled={busy} onClick={onEndGame}>
            End game
          </button>
            </div>
          )}
        </>
      )}
    </div>
  )
}
