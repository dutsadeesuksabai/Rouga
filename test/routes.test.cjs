const assert = require('node:assert/strict')
const test = require('node:test')
const { createRouga, parseConfig } = require('rouga')

function fixture(t, { probe = () => true, execute = name => name, route = {}, more = {} } = {}) {
  const events = []
  const db = createRouga({
    connections: {
      a: 'fake://a', b: 'fake://b', c: 'fake://c', ...more,
      app: { primary: 'a', failover: ['b', 'c'], ...route },
    },
    adapters: { fake({ url }) {
      const name = url.slice(7)
      events.push(name + ':open')
      const sql = (text, args) => { events.push(name + ':' + text); return execute(name, text, args) }
      return {
        client: name, sql, transaction: work => work({ sql }),
        ping() { events.push(name + ':ping'); return probe(name) },
        close() { events.push(name + ':close') },
      }
    } },
  })
  t.after(() => db.closeAll())
  return { db, app: db('app'), events }
}

test('routes validate physical targets and local configuration without opening pools', t => {
  const { app, events } = fixture(t)
  assert.deepEqual(events, [])
  assert.deepEqual(JSON.parse(JSON.stringify(app)), { name: 'APP', driver: 'fake' })
  assert.deepEqual(parseConfig('ROUGA_APP__PRIMARY=main\nROUGA_APP__FAILOVER=one, two\nROUGA_APP__PROBE_TIMEOUT_MS=300').APP,
    { primary: 'MAIN', failover: ['ONE', 'TWO'], probeTimeoutMs: 300 })
  for (const config of [
    { primary: 'broken' }, { primary: 'app' }, { primary: 'other' }, { primary: 'a', failover: [' A '] },
    { primary: 'a', failover: ['pg'] }, { primary: 'a', driver: 'pg' }, { primary: 'a', failover: 'b' },
    { primary: 'a', probeTimeoutMs: 0 }, { failover: ['a'] },
  ]) {
    assert.throws(() => createRouga({ connections: {
      app: config, a: ':memory:', pg: 'pg://localhost', other: { primary: 'app' },
    } })('app'), { code: /^ERR_ROUGA_(?:CONFIG|NOT_FOUND)$/ })
  }
})

test('failover uses the first healthy writer, restores primary, and keeps transactions pinned', async t => {
  let healthy = false
  const { db, app, events } = fixture(t, { probe: name => healthy || name === 'b' })
  assert.equal(await app.sql('update'), 'b')
  assert.equal(await app.connect, 'b')
  assert.equal(await app.withClient(client => client), 'b')
  await app.transaction(async tx => {
    assert.equal(await tx.sql('before'), 'b')
    healthy = true
    assert.equal(await tx.sql('after'), 'b')
    await assert.rejects(app.close(), { code: 'ERR_ROUGA_TRANSACTION' })
    await assert.rejects(db.closeAll(), { code: 'ERR_ROUGA_TRANSACTION' })
  })
  assert.equal(await app.sql('new'), 'a')
  assert.equal(events.some(value => value.startsWith('c:')), false)
})

test('no write, callback or transaction is replayed after dispatch, even after a connection failure', async t => {
  const failure = Object.assign(new Error('unknown outcome'), { code: 'ECONNRESET' })
  let attempts = 0
  const fail = () => { attempts++; throw failure }
  const { app, events } = fixture(t, { execute: fail })
  await assert.rejects(app.sql('insert'), e => e === failure)
  await assert.rejects(app.transaction(tx => tx.sql('delete')), e => e === failure)
  await assert.rejects(app.withClient(fail), e => e === failure)
  assert.equal(attempts, 3)
  assert.equal(events.every(s => s.startsWith('a:')), true)
})

test('unavailable routes fail closed and discard probe errors', async t => {
  const { app, events } = fixture(t, { probe: () => { throw Error('secret') } })
  await assert.rejects(app.sql('write'), e => e.code === 'ERR_ROUGA_UNAVAILABLE' && !e.message.includes('secret'))
  assert.equal((await app.health()).status, 'down')
  assert.equal(events.some(x => x.includes('write')), false)
})

test('preflight timeout only switches before dispatch and does not close a live probe', async t => {
  const gate = Promise.withResolvers()
  const { db, app, events } = fixture(t, {
    route: { probeTimeoutMs: 10 }, probe: name => name === 'a' ? gate.promise : true,
  })
  try {
    assert.equal(await app.sql('insert'), 'b')
    assert.equal(db('a').stats().active, 1)
  } finally { gate.resolve() }
  await db.closeAll()
  assert.ok(!events.includes('a:insert'))
  assert.ok(events.includes('a:close'))
})

test('saturation stays on primary without rerouting an overloaded queue', async t => {
  const gate = Promise.withResolvers()
  const { db, app, events } = fixture(t, {
    more: { a: { url: 'fake://a', maxConcurrency: 1, maxQueue: 0 } },
    execute: () => gate.promise,
  })
  const live = db('a').sql('hold')
  try {
    await assert.rejects(app.sql('insert'), { code: 'ERR_ROUGA_QUEUE_FULL' })
    assert.equal(events.every(s => s.startsWith('a:')), true)
  } finally { gate.resolve(); await live }
})

test('shutdown drains preflights and queued bindings before closing shared pools once', async t => {
  const gate = Promise.withResolvers()
  const { db, app, events } = fixture(t, {
    probe: () => gate.promise, execute: (name, text, args) => args[0],
    route: { maxConcurrency: 1 },
  })
  const values = [1]
  const first = app.sql('first', values)
  const second = app.sql('second', values)
  assert.equal(app.stats().queued, 1)
  const closing = db.closeAll()
  const later = app.sql('later', [2])
  values[0] = 42
  gate.resolve(true)
  assert.deepEqual(await Promise.all([first, second, closing, later]), [1, 1, undefined, 2])
  assert.deepEqual(events.filter(x => x !== 'a:ping'), ['a:open', 'a:first', 'a:second', 'a:close', 'a:open', 'a:later'])
})
