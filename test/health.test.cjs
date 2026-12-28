const assert = require('node:assert/strict')
const test = require('node:test')
const { createRouga } = require('rouga')

test('registry probes every name independently, omits raw errors and actually executes SQL', async t => {
  const calls = []
  const db = createRouga({
    connections: {
      db: ':memory:', sql: 'test://sql', fail: 'test://fail', down: 'test://down',
      native: 'test://native', missing: 'unknown://user:secret@localhost',
    },
    adapters: { test: ({ url }) => {
      if (url.endsWith('fail')) throw Error('secret')
      if (url.endsWith('down')) return { client: {}, ping: () => false }
      if (url.endsWith('native')) return { client: {} }
      return { client: {}, sql: text => calls.push(text) }
    } },
  })
  t.after(() => db.closeAll())
  const results = await db.health()
  assert.deepEqual(Object.keys(results), db.names())
  assert.deepEqual(Object.values(results).map(x => x.status), ['up', 'up', 'down', 'down', 'unsupported', 'down'])
  assert.ok(Object.values(results).every(x => x.latencyMs >= 0))
  assert.doesNotMatch(JSON.stringify(results), /secret/)
  assert.deepEqual(calls, ['SELECT 1'])
  await assert.rejects(db.health({ timeoutMs: 0 }), { code: 'ERR_ROUGA_CONFIG' })
  await assert.rejects(db('db').health({ timeoutMs: 2 ** 31 }), { code: 'ERR_ROUGA_CONFIG' })
})

test('concurrent probes share a round trip with separate deadlines and drain before close', async t => {
  const gate = Promise.withResolvers()
  let probes = 0
  let closed = false
  const a = createRouga({
    connections: { a: 'test://a' }, maxConcurrency: 1,
    adapters: { test: () => ({
      client: {}, ping() { probes++; return gate.promise }, close() { closed = true },
    }) },
  })('a')
  t.after(() => { gate.resolve(); return a.close() })
  const slow = a.health()
  assert.equal((await a.health({ timeoutMs: 5 })).status, 'timeout')
  const close = a.close()
  assert.equal((await a.health()).status, 'busy')
  assert.equal(closed, false)
  gate.resolve()
  assert.equal((await slow).status, 'up')
  await close
  assert.equal(closed, true)
  assert.equal(probes, 1)
})

test('a saturated handle reports busy instead of queueing or probing inside a transaction', async t => {
  const a = createRouga({ connections: { a: ':memory:' } })('a')
  t.after(() => a.close())
  const started = Promise.withResolvers()
  const gate = Promise.withResolvers()
  const tx = a.transaction(async () => {
    started.resolve((await a.health()).status)
    await gate.promise
  })
  try {
    assert.equal(await started.promise, 'busy')
    assert.equal((await a.health()).status, 'busy')
  } finally { gate.resolve(); await tx }
  assert.equal((await a.health()).status, 'up')
})
