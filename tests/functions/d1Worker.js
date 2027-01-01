// Runs inside the test server and passes statements on to its real D1 database.
// See testDb.js for the other side.
async function run(DB, { batch, statements }) {
  const prepared = statements.map(({ sql, args }) => DB.prepare(sql).bind(...args))
  if (batch) return DB.batch(prepared)
  return prepared[0].all()
}

export default {
  fetch(request, env) {
    const [client, socket] = Object.values(new WebSocketPair())
    socket.accept()
    socket.addEventListener('message', async ({ data }) => {
      const { id, ...work } = JSON.parse(data)
      try {
        socket.send(JSON.stringify({ id, result: await run(env.DB, work) }))
      } catch (e) {
        socket.send(JSON.stringify({ id, error: e.message }))
      }
    })
    return new Response(null, { status: 101, webSocket: client })
  },
}
