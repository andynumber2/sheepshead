// Runs inside the test server and passes statements on to its real D1 database.
// See testDb.js for the other side.
export default {
  async fetch(request, env) {
    const { batch, statements } = await request.json()
    const prepared = statements.map(({ sql, args }) => env.DB.prepare(sql).bind(...args))
    try {
      if (batch) return Response.json({ result: await env.DB.batch(prepared) })
      return Response.json({ result: await prepared[0].all() })
    } catch (e) {
      return Response.json({ error: e.message })
    }
  },
}
