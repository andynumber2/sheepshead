import { useCallback, useEffect, useState } from 'react'
import './lobby/lobby.css'
import Button from '../ui/Button.jsx'
import Confirm from '../ui/Confirm.jsx'
import GameCard from './lobby/GameCard.jsx'
import NewGame from './lobby/NewGame.jsx'
import AccountMenu from './lobby/AccountMenu.jsx'
import { api } from '../lib/api.js'
import { words } from '../lib/wording.js'

const REFRESH_MS = 5000

// Runs `load` now and every few seconds, but not while the page is hidden.
function useRefresh(load) {
  useEffect(() => {
    let timer = null
    const stop = () => { clearInterval(timer); timer = null }
    const start = () => { if (!timer) timer = setInterval(load, REFRESH_MS) }
    const onVisibility = () => {
      if (document.hidden) return stop()
      load()
      start()
    }
    load()
    if (!document.hidden) start()
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      stop()
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [load])
}

export default function LobbyPage({ user, onNavigate, onLogout }) {
  const [games, setGames] = useState(null)      // null until the first list arrives
  const [failed, setFailed] = useState(false)
  const [error, setError] = useState(null)
  const [panel, setPanel] = useState(null)      // 'new', 'account', or null
  const [ending, setEnding] = useState(null)    // the game a site admin is asked about
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      setGames(await api.games.list())
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }, [])
  useRefresh(load)

  const myGame = games?.find(g => g.is_member)
  const replacedGame = games?.find(g => g.my_seat_replaced)
  const open = id => onNavigate(`/game/${id}`)

  async function attempt(fn) {
    setBusy(true)
    setError(null)
    try {
      await fn()
    } catch (e) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }
  const join = id => attempt(async () => { await api.games.join(id); open(id) })
  const end = id => attempt(async () => { await api.games.end(id); await load() }).then(() => setEnding(null))

  return (
    <main className="page">
      <header className="page-head">
        <h1>{words.lobby}</h1>
        <Button onClick={() => setPanel('account')}>{words.account}</Button>
      </header>

      {myGame && <YourGame text={words.yourGame(myGame.name)} action={words.rejoin} onOpen={() => open(myGame.id)} />}
      {replacedGame && <YourGame text={words.seatTaken(replacedGame.name)} action={words.takeItBack} onOpen={() => open(replacedGame.id)} />}

      <div className="new-game-hint">
        <Button kind={myGame ? 'plain' : 'primary'} disabled={!!myGame} onClick={() => setPanel('new')}>{words.newGame}</Button>
        {myGame && <p className="soft small">{words.leaveFirst}</p>}
      </div>

      {error && <p className="error-text" role="alert">{error}</p>}

      <section className="stack">
        <h2>{words.games}</h2>
        {!games && !failed && <p className="soft">{words.loading}</p>}
        {failed && (
          <div className="row">
            <p className="error-text" role="alert">{words.gamesFailed}</p>
            <Button onClick={load}>{words.tryAgain}</Button>
          </div>
        )}
        {games?.length === 0 && !failed && <p>{words.noGames}</p>}
        <ul className="game-cards">
          {(games ?? []).map(game => (
            <GameCard
              key={game.id} game={game} inAnotherGame={!!myGame && !game.is_member} canEnd={!!user.is_admin} busy={busy}
              onOpen={() => open(game.id)} onJoin={() => join(game.id)} onEnd={() => setEnding(game)}
            />
          ))}
        </ul>
      </section>

      {panel === 'new' && <NewGame user={user} onCreated={open} onClose={() => setPanel(null)} />}
      {panel === 'account' && <AccountMenu user={user} onNavigate={onNavigate} onLogout={onLogout} onClose={() => setPanel(null)} />}
      {ending && <Confirm question={words.ask.endGame} action={words.endGame} onConfirm={() => end(ending.id)} onCancel={() => setEnding(null)} busy={busy} />}
    </main>
  )
}

function YourGame({ text, action, onOpen }) {
  return (
    <section className="panel your-game">
      <p>{text}</p>
      <Button kind="attention" onClick={onOpen}>{action}</Button>
    </section>
  )
}
