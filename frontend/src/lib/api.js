const BASE = '/api'

async function request(method, path, body) {
  const opts = {
    method,
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
  }
  if (body !== undefined) opts.body = JSON.stringify(body)

  const res = await fetch(`${BASE}${path}`, opts)
  const data = await res.json().catch(() => ({}))

  if (!res.ok) throw Object.assign(new Error(data.error ?? 'Request failed'), { status: res.status, data })
  return data
}

export const api = {
  auth: {
    register:      (username, password) => request('POST', '/auth/register', { username, password }),
    login:         (username, password) => request('POST', '/auth/login', { username, password }),
    logout:        ()                   => request('POST', '/auth/logout'),
    me:            ()                   => request('GET',  '/auth/me'),
  },
  games: {
    list:           ()                              => request('GET',   '/games'),
    create:         (name, settings = {}) => request('POST', '/games', { name, settings }),
    get:            (id)                            => request('GET',   `/games/${id}`),
    join:           (id)                            => request('POST',  `/games/${id}/join`),
    fillWithBots:   (id)                            => request('POST',  `/games/${id}/fill-with-bots`),
    leave:          (id)                            => request('POST',  `/games/${id}/leave`),
    end:            (id)                            => request('POST',  `/games/${id}/end`),
    makeAdmin:      (id, userId)                    => request('POST',  `/games/${id}/admin`, { user_id: userId }),
    action:         (id, type, payload, actAs)      => request('POST',  `/games/${id}/action`, { type, payload, ...(actAs ? { act_as: actAs } : {}) }),
    updateSettings: (id, settings)                  => request('PATCH', `/games/${id}/settings`, settings),
    sendFeedback:   (id, feedback)                  => request('POST',  `/games/${id}/feedback`, feedback),
  },
  admin: {
    listUsers:    ()          => request('GET',   '/admin/users'),
    getUser:      (id)        => request('GET',   `/admin/users/${id}`),
    updateUser:   (id, patch) => request('PATCH', `/admin/users/${id}`, patch),
    deleteUser: (id)        => request('DELETE', `/admin/users/${id}`),
    adjustScore:  (id, newLifetimeScore) =>
                    request('POST', `/admin/users/${id}/score-adjustment`,
                      { new_lifetime_score: newLifetimeScore }),
    getConfig:    ()          => request('GET',   '/admin/config'),
    updateConfig: (patch)     => request('PATCH', '/admin/config', patch),
  },
  recap: {
    listHands:  (gameId, before)     => request('GET', `/recap/${gameId}${before ? `?before=${before}` : ''}`),
    getDigest:  (gameId, handNumber) => request('GET', `/recap/${gameId}/${handNumber}`),
    getActions: (gameId, handNumber) => request('GET', `/recap/${gameId}/${handNumber}/actions`),
  },
}
