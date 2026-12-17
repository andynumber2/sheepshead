import { useState, useEffect } from 'react'
import { api } from '../lib/api.js'
import GameOptionsPanel from '../components/GameOptionsPanel.jsx'

const STATUS_LABELS  = { waiting: 'Open', active: 'In progress' }
const VARIANT_LABELS = { leasters: 'Leasters', doublers: 'Doublers', schwanzers: 'Schwanzers' }

export default function LobbyPage({ user, onNavigate, onLogout }) {
  const [games, setGames]       = useState([])
  const [loading, setLoading]   = useState(true)
  const [showCreate, setShowCreate] = useState(false)
  const [gameName, setGameName] = useState(`${user.username}'s game`)
  const [gameOptions, setGameOptions] = useState({ no_pick_variant: 'doublers', reveal_partner: false, double_on_bump: true, johnny_blitz: false, misdeal: true, brent_rule: true })
  const [showOptions, setShowOptions] = useState(false)
  const [testMode, setTestMode] = useState(false)
  const [creating, setCreating] = useState(false)
  const [error, setError]       = useState(null)

  const myGame = games.find(g => g.is_member)
  const replacedGame = games.find(g => g.my_seat_replaced)

  async function loadGames() {
    try {
      const list = await api.games.list()
      setGames(list)
    } catch (e) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    let intervalId = null

    const start = () => {
      if (intervalId != null) return
      intervalId = setInterval(loadGames, 5000)
    }
    const stop = () => {
      if (intervalId != null) {
        clearInterval(intervalId)
        intervalId = null
      }
    }

    const onVisibility = () => {
      if (document.hidden) {
        stop()
      } else {
        loadGames()
        start()
      }
    }

    loadGames()
    if (!document.hidden) start()
    document.addEventListener('visibilitychange', onVisibility)

    return () => {
      stop()
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])

  async function handleCreate(e) {
    e.preventDefault()
    if (myGame) return setError('Leave your current game before creating a new one.')
    setCreating(true)
    setError(null)
    try {
      const game = await api.games.create(
        gameName.trim() || `${user.username}'s game`,
        {
          no_pick_variant: gameOptions.no_pick_variant,
          is_test_mode:    user.is_admin ? testMode : false,
          reveal_partner:  gameOptions.reveal_partner,
          double_on_bump:  gameOptions.double_on_bump,
          johnny_blitz:    gameOptions.johnny_blitz,
          misdeal:         gameOptions.misdeal,
          brent_rule:      gameOptions.brent_rule,
        }
      )
      onNavigate(`/game/${game.id}`)
    } catch (e) {
      setError(e.message)
    } finally {
      setCreating(false)
    }
  }

  async function handleJoin(gameId) {
    setError(null)
    try {
      await api.games.join(gameId)
      onNavigate(`/game/${gameId}`)
    } catch (e) {
      setError(e.message)
    }
  }

  async function handleFillWithBots(gameId) {
    setError(null)
    try {
      await api.games.fillWithBots(gameId)
      onNavigate(`/game/${gameId}`)
    } catch (e) {
      setError(e.message)
    }
  }

  async function handleEnd(gameId) {
    if (!window.confirm('End this game for everyone?')) return
    setError(null)
    try {
      await api.games.end(gameId)
      await loadGames()
    } catch (e) {
      setError(e.message)
    }
  }

  return (
    <div className="lobby-container">
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
        <hgroup style={{ margin: 0 }}>
          <h2 style={{ margin: 0 }}>Lobby</h2>
          <p style={{ margin: 0, fontSize: '0.85rem' }}>
            Welcome, {user.username}
            {user.is_admin && <span className="badge badge-dealer" style={{ marginLeft: 6 }}>admin</span>}
          </p>
        </hgroup>
        <div style={{ display: 'flex', gap: 8 }}>
          {user.is_admin && (
            <button className="outline" onClick={() => onNavigate('/admin')} style={{ fontSize: '0.85rem' }}>
              ⚙ Admin
            </button>
          )}
          <button
            onClick={() => setShowCreate(s => !s)}
            className="secondary"
            disabled={!!myGame}
            title={myGame ? 'Leave your current game first' : undefined}
          >
            {showCreate ? 'Cancel' : 'New game'}
          </button>
          <button className="outline" onClick={onLogout}>Sign out</button>
        </div>
      </div>

      {/* Rejoin banner */}
      {myGame && (
        <article style={{ background: 'rgba(245,158,11,0.15)', borderLeft: '3px solid #f59e0b', marginBottom: 16 }}>
          <p style={{ margin: 0 }}>
            You are in <strong>{myGame.name}</strong> ({STATUS_LABELS[myGame.status]}).{' '}
            <a
              href={`#/game/${myGame.id}`}
              style={{ fontWeight: 600 }}
              onClick={e => { e.preventDefault(); onNavigate(`/game/${myGame.id}`) }}
            >
              Rejoin →
            </a>
          </p>
        </article>
      )}

      {/* Replaced-seat banner */}
      {replacedGame && (
        <article style={{ background: 'rgba(245,158,11,0.15)', borderLeft: '3px solid #f59e0b', marginBottom: 16 }}>
          <p style={{ margin: 0 }}>
            A bot is playing your seat in {replacedGame.name}.{' '}
            <a
              href={`#/game/${replacedGame.id}`}
              style={{ fontWeight: 600 }}
              onClick={e => { e.preventDefault(); onNavigate(`/game/${replacedGame.id}`) }}
            >
              Take it back →
            </a>
          </p>
        </article>
      )}

      {error && <p style={{ color: 'var(--pico-del-color)' }}>{error}</p>}

      {/* Create game form */}
      {showCreate && !myGame && (
        <article style={{ marginBottom: 24 }}>
          <h4>Create a game</h4>
          <form onSubmit={handleCreate}>
            <label>
              Game name
              <input
                type="text"
                value={gameName}
                onChange={e => setGameName(e.target.value)}
                maxLength={60}
              />
            </label>
            <div style={{ margin: '8px 0' }}>
              <div style={{ fontSize: '0.72rem', color: '#888', marginBottom: 3 }}>Game options</div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                <span style={{ fontSize: '0.85rem', color: '#ccc' }}>
                  {gameOptions.no_pick_variant.charAt(0).toUpperCase() + gameOptions.no_pick_variant.slice(1)} ·{' '}
                  Partner: {gameOptions.reveal_partner ? 'shown' : 'hidden'}
                  {gameOptions.double_on_bump ? ' · DOB' : ''}
                  {gameOptions.johnny_blitz ? ' · Johnny' : ''}
                </span>
                <button
                  type="button"
                  className="outline"
                  style={{ fontSize: '0.8rem', padding: '2px 10px' }}
                  onClick={() => setShowOptions(true)}
                >
                  ⚙ Options
                </button>
              </div>
            </div>
            <GameOptionsPanel
              mode="create"
              open={showOptions}
              values={gameOptions}
              onChange={setGameOptions}
              onClose={() => setShowOptions(false)}
            />

            {user.is_admin && (
              <label className="test-mode-label">
                <input
                  type="checkbox"
                  checked={testMode}
                  onChange={e => setTestMode(e.target.checked)}
                />
                <span>
                  <strong>Test mode</strong>
                  <small style={{ display: 'block', color: '#888', marginTop: 2 }}>
                    Test bots auto-fill seats. You can see all hands and play for test bots. Max 1 active at a time.
                  </small>
                </span>
              </label>
            )}

            <button type="submit" aria-busy={creating} disabled={creating}>Create</button>
          </form>
        </article>
      )}

      {/* Game list */}
      <h4>Games</h4>
      {loading && <p aria-busy="true">Loading games…</p>}
      {!loading && games.length === 0 && (
        <p style={{ color: '#666' }}>No open games. Create one!</p>
      )}

      {games.map(game => {
        const canJoin = game.status === 'waiting' && game.player_count < 5 && !game.is_member && !myGame
        return (
          <article key={game.id} style={{ marginBottom: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <div>
                <strong>{game.name}</strong>
                {game.settings?.is_test_mode && (
                  <span className="badge" style={{ background: '#7c3aed', color: '#fff', marginLeft: 6 }}>test</span>
                )}
                <span style={{ marginLeft: 6, fontSize: '0.75rem', color: '#888' }}>
                  by {game.created_by_username}
                  <span
                    className="badge badge-game-admin"
                    aria-label="Game admin"
                    style={{ marginLeft: 4 }}
                  />
                </span>
                <br />
                <small>
                  {VARIANT_LABELS[game.settings?.no_pick_variant]} ·{' '}
                  {game.player_count}/5 players ·{' '}
                  <span style={{ color: game.status === 'active' ? '#f59e0b' : '#4ade80' }}>
                    {STATUS_LABELS[game.status]}
                  </span>
                </small>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                {user.is_admin && (
                  <button className="outline contrast" onClick={() => handleEnd(game.id)}>End</button>
                )}
                {game.is_member ? (
                  <>
                    <button onClick={() => onNavigate(`/game/${game.id}`)}>Rejoin</button>
                  </>
                ) : (
                  <>
                    {game.status === 'active' && (
                      <button className="secondary" onClick={() => onNavigate(`/game/${game.id}`)}>
                        Spectate
                      </button>
                    )}
                    {game.status === 'waiting' && (
                      <button
                        onClick={() => handleJoin(game.id)}
                        disabled={!canJoin}
                        title={myGame && !game.is_member ? 'Leave your current game first' : undefined}
                      >
                        {game.player_count >= 5 ? 'Full' : 'Join'}
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          </article>
        )
      })}
      <p style={{ textAlign: 'right', fontFamily: 'monospace', fontSize: '0.65rem', color: 'rgba(255,255,255,0.25)', marginTop: 24 }}>
        Build {__GIT_HASH__}
      </p>
    </div>
  )
}
