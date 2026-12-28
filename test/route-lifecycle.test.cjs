const assert = require('node:assert/strict')
const test = require('node:test')
const { createRouga } = require('rouga')

const reentry = { code: 'ERR_ROUGA_TRANSACTION' }

test('closeAll drains a routed native acquisition across failover before closing either pool', async t => {
  const started = Promise.withResolvers()
  const gate = Promise.withResolvers()
  const events = []
  const db = createRouga({
    connections: { a: 'fake://a', b: 'fake://b', app: { primary: 'a', failover: ['b'] } },
    adapters: { fake({ url }) {
      events.push('open ' + url)
      return {
        client: url,
        ping() {
          if (url.endsWith('b')) return true
          started.resolve()
          return gate.promise
        },
        close() { events.push('close ' + url) },
      }
    } },
  })
  t.after(() => { gate.resolve(false); return db.closeAll() })
  const native = db('app').connect
  await started.promise
  const closing = db.closeAll()
  gate.resolve(false)
  assert.equal(await native, 'fake://b')
  await closing
  assert.deepEqual(events.slice(0, 2), ['open fake://a', 'open fake://b'])
  assert.deepEqual(events.slice(2).sort(), ['close fake://a', 'close fake://b'])
  assert.equal(db('b').stats().state, 'idle')
})

test('shutdown rejects nested route waits but allows external requests to reopen', async t => {
  const entered = Promise.withResolvers()
  const resume = Promise.withResolvers()
  const db = createRouga({
    connections: { a: ':memory:', b: ':memory:', main: { primary: 'a' }, alt: { primary: 'b' } },
  })
  t.after(() => { resume.resolve(); return db.closeAll() })
  const work = db('main').withClient(async () => {
    entered.resolve()
    await resume.promise
    const alt = db('alt') // First lookup during shutdown.
    await assert.rejects(alt.sql('SELECT 1'), reentry)
    await assert.rejects(alt.connect, reentry)
  })
  await entered.promise
  const closing = db.closeAll()
  const later = db('main').sql('SELECT 42 AS id')
  resume.resolve()
  await work
  await closing
  assert.equal((await later)[0].id, 42)
  assert.equal(db('a').stats().state, 'ready')
})

test('a physical callback cannot wait behind a route that needs its slot', async t => {
  const entered = Promise.withResolvers()
  const resume = Promise.withResolvers()
  const db = createRouga({
    maxConcurrency: 1, connections: { a: ':memory:', app: { primary: 'a' } },
  })
  t.after(() => { resume.resolve(); return db.closeAll() })
  const app = db('app')
  const work = db('a').withClient(async () => {
    entered.resolve()
    await resume.promise
    await assert.rejects(app.sql('SELECT 1'), reentry)
    await assert.rejects(app.close(), reentry)
  })
  await entered.promise
  const waiting = app.sql('SELECT 42 AS id')
  // Raw access in the outer context bypasses both managed limits.
  assert.equal(await app.connect, await db('a').connect)
  assert.equal(db('a').stats().queued, 1)
  resume.resolve()
  await work
  assert.equal((await waiting)[0].id, 42)
})
