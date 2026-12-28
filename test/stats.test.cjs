const test = require('node:test')
const assert = require('node:assert/strict')
const { createRouga } = require('rouga')

test('per-name stats snapshots track admission, timeouts, rejection and drain without opening clients', async t => {
  const opening = Promise.withResolvers()
  const finish = Promise.withResolvers()
  let calls = 0
  const db = createRouga({
    connections: { a: 'fake://a', b: ':memory:' }, maxConcurrency: 1, maxQueue: 1, queueTimeoutMs: 20,
    adapters: { fake: async () => {
      calls++
      await opening.promise
      return {
        client: {}, sql: () => finish.promise,
        poolStats: () => ({ total: 7, idle: 3, busy: 4, waiting: -1, password: 'private' }),
      }
    } },
  })
  t.after(() => { opening.resolve(); finish.resolve(); return db.closeAll() })
  const before = db.stats()
  assert.equal(before.A.state, 'idle')
  assert.equal(calls, 0)
  const a = db('a')
  const query = a.sql('first')
  assert.equal(a.stats().state, 'opening')
  const waiting = assert.rejects(a.sql('second'), { code: 'ERR_ROUGA_QUEUE_TIMEOUT' })
  assert.equal(a.stats().queued, 1)
  await assert.rejects(a.sql('third'), { code: 'ERR_ROUGA_QUEUE_FULL' })
  opening.resolve()
  await a.connect
  const current = db.stats()
  assert.deepEqual(current.A.pool, { total: 7, idle: 3, busy: 4 })
  assert.equal(current.A.state, 'ready')
  assert.equal(current.A.active, 1)
  assert.equal(current.A.rejected, 1)
  assert.equal(current.B.active, 0)
  assert.equal(before.A.rejected, 0)
  await waiting
  assert.equal(a.stats().timedOut, 1)
  assert.equal(a.stats().queued, 0)
  const closing = db.closeAll()
  assert.equal(a.stats().state, 'closing')
  finish.resolve()
  await Promise.all([query, closing])
  assert.equal(a.stats().state, 'idle')
  assert.equal(a.stats().active, 0)
  assert.equal(a.stats().pool, undefined)
  assert.equal(calls, 1)
})

test('stats are available with no metrics provider and during telemetry errors', async t => {
  const db = createRouga({
    connections: { a: 'fake://a', b: ':memory:' },
    adapters: { fake: () => ({ client: {}, poolStats() { throw Error('sensitive') } }) },
  })
  t.after(() => db.closeAll())
  await db('a').connect
  assert.equal(db.stats().A.pool, undefined)
  assert.equal(db.stats().A.maxConcurrency, null)
  assert.equal(db.stats().B.maxConcurrency, 1)
  assert.equal(db.stats().B.maxQueue, null)
})
