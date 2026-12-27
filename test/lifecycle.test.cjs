const assert = require('node:assert/strict')
const test = require('node:test')
const { createRouga } = require('rouga')

function connection(t, adapter) {
  const db = createRouga({
    connections: { app: { driver: 'custom' } },
    adapters: { custom: adapter },
  })
  t.after(() => db.closeAll())
  return db('app')
}

test('native lookups reuse a promise only for the lifetime of a single pool', async (t) => {
  const db = connection(t, () => ({ client: {} }))
  const opening = db.connect
  assert.equal(opening, db.connect)
  const client = await opening
  assert.equal(db.connect, opening)
  const closing = db.close()
  const next = db.connect
  await closing
  assert.notEqual(await next, client)
  assert.notEqual(db.connect, opening)
})

test('SQL and native callers share a synchronous open failure and one retry after close', async (t) => {
  const failure = new Error('opening failed')
  let opens = 0
  const db = connection(t, () => {
    if (++opens === 1) throw failure
    const client = {}
    return { client, sql: () => client }
  })

  const initial = Promise.allSettled([db.connect, db.sql('SELECT 1')])
  const closing = db.close()
  const retry = Promise.all([db.connect, db.sql('SELECT 2')])
  for (const result of await initial) {
    assert.equal(result.status, 'rejected')
    assert.equal(result.reason, failure)
  }
  await closing
  const [client, queried] = await retry
  assert.equal(client, queried)
  assert.equal(opens, 2)
})

test('closing a warm session drains both successful and rejected queries before reopening', async (t) => {
  const bothStarted = Promise.withResolvers()
  const fast = Promise.withResolvers()
  const slow = Promise.withResolvers()
  const events = []
  let opens = 0
  let started = 0
  const db = connection(t, () => {
    const client = ++opens
    events.push('open ' + client)
    return {
      client,
      async sql(text) {
        if (++started === 2) bothStarted.resolve()
        try {
          await (text === 'fast' ? fast : slow).promise
          return this.client
        } finally {
          events.push('finish ' + text)
        }
      },
      close: () => events.push('close ' + client),
    }
  })

  assert.equal(await db.connect, 1)
  const first = db.sql('fast')
  const second = assert.rejects(db.sql('slow'), /query failed/)
  await bothStarted.promise
  const closing = db.close()
  const next = db.connect
  fast.resolve()
  assert.equal(await first, 1)
  assert.deepEqual(events, ['open 1', 'finish fast'])
  slow.reject(new Error('query failed'))
  await Promise.all([second, closing])
  assert.equal(await next, 2)
  assert.deepEqual(events, ['open 1', 'finish fast', 'finish slow', 'close 1', 'open 2'])
})

test('a failed close releases cached clients and allows a fresh session', async (t) => {
  let opens = 0
  const db = connection(t, () => {
    const client = ++opens
    return {
      client,
      sql: () => client,
      async close() {
        if (client === 1) throw new Error('close failed')
      },
    }
  })
  assert.equal(await db.connect, 1)
  await assert.rejects(db.close(), /close failed/)
  assert.deepEqual(await Promise.all([db.connect, db.sql('SELECT 1')]), [2, 2])
})
