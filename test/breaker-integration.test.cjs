const assert = require('node:assert/strict')
const test = require('node:test')
const { createRouga, parseConfig } = require('rouga')
const config = { failureThreshold: 1, resetTimeoutMs: 1000 }
const blocked = { code: 'ERR_ROUGA_CIRCUIT_OPEN' }
const failure = Object.assign(Error('transport'), { code: 'ECONNRESET' })

test('validate breaker config and allow named overrides in env.rouga', () => {
  for (const value of [true, null, {}, { ...config, resetTimeoutMs: 0 }, { ...config, failureThreshold: 1.2 },
    { ...config, name: 'ignored' }, { ...config, isFailure: 'code' }]) {
    assert.throws(() => createRouga({ circuit: value }), { code: 'ERR_ROUGA_CONFIG' })
  }
  assert.throws(() => parseConfig('ROUGA_X__CIRCUIT=oops'), { code: 'ERR_ROUGA_CONFIG' })
  const settings = parseConfig('ROUGA_X__CIRCUIT=' + JSON.stringify(config) + '\nROUGA_Y__CIRCUIT=false')
  assert.deepEqual(settings.X.circuit, config)
  assert.equal(settings.Y.circuit, false)
})

test('after a refusal, queued work is rejected before dispatch and another name stays usable', async t => {
  let now = 0
  t.mock.method(performance, 'now', () => now)
  let hits = 0
  const db = createRouga({
    connections: { a: 'fake://a', b: { driver: 'fake', circuit: false } },
    maxConcurrency: 1, circuit: config, adapters: { fake: () => ({
      client: true, ping: () => true,
      sql() { if (!hits++) throw failure; return 1 },
    }) },
  })
  t.after(() => db.closeAll())
  const a = db('a')
  await Promise.all([
    assert.rejects(a.sql('first'), failure),
    assert.rejects(a.write('write'), blocked),
    assert.rejects(a.withClient(() => assert.fail()), blocked),
  ])
  assert.equal(hits, 1)
  assert.equal(a.stats().circuit, 'open')
  assert.equal((await a.health()).status, 'down')
  await assert.rejects(a.connect, blocked)
  assert.equal(db('b').stats().circuit, undefined)
  assert.equal(await db('b').sql('ok'), 1)
  now = 1000
  assert.equal(a.stats().circuit, 'half-open')
  assert.equal((await a.health()).status, 'up')
  assert.equal(a.stats().circuit, 'closed')
  assert.equal(await a.read('trial'), 1)
})

test('application callback failures do not trip the breaker, driver failures in a transaction do', async t => {
  const db = createRouga({
    circuit: config, connections: { a: 'fake://a' },
    adapters: { fake: () => ({ client: {}, sql() { throw failure }, transaction(work) { return work(this) } }) },
  })
  t.after(() => db.closeAll())
  const a = db('a')
  await assert.rejects(a.transaction(() => { throw failure }), failure)
  await assert.rejects(a.withClient(() => { throw failure }), failure)
  assert.equal(a.stats().circuit, 'closed')
  await assert.rejects(a.transaction(tx => tx.sql('failed')), failure)
  assert.equal(a.stats().circuit, 'open')
})

test('unhealthy primary is isolated before dispatch and retried only after cooldown', async t => {
  let calls = 0
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const db = createRouga({
    circuit: config,
    connections: { a: 'test://a', b: 'test://b', app: { primary: 'a', failover: ['b'] } },
    adapters: { test: ({ url }) => ({
      client: url, ping: () => url.endsWith('b') || ++calls > 1, sql: () => url,
    }) },
  })
  t.after(() => db.closeAll())
  assert.equal(await db('app').write('first'), 'test://b')
  assert.equal(await db('app').write('second'), 'test://b')
  assert.equal(calls, 1)
  now = 1000
  assert.equal(await db('app').write('third'), 'test://a')
  assert.equal(calls, 2)
})
