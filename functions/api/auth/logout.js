import { sessionCookie, getSessionToken } from '../_helpers.js'

export async function onRequestPost({ request, env }) {
  const { DB } = env
  const token = getSessionToken(request)
  if (token) {
    await DB.prepare('DELETE FROM sessions WHERE id = ?').bind(token).run()
  }
  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: {
      'Content-Type': 'application/json',
      'Set-Cookie': sessionCookie(null, true),
    },
  })
}
