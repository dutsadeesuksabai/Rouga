const assert = require('node:assert/strict')
const test = require('node:test')
const { setImmediate } = require('node:timers/promises')
const { createRouga, parseConfig } = require('rouga')

const full = { code: 'ERR_ROUGA_QUEUE_FULL' }
const timeout = { code: 'ERR_ROUGA_QUEUE_TIMEOUT' }

function fixture(t, options = {}, opening) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  // Freeze monotonic time separately from the timer queue. A slow runner
  // must not cause a job to expire in the middle of a synchronous assertion.
  let now = 0
  t.mock.method(performance, 'now', () => now)
  const gate = Promise.withResolvers()
  const calls = []
  let opens = 0
  async function fake() {
    const client = ++opens
    if (opening && client === 1) await opening.promise
    return {
      client,
      async sql(text) {
        calls.push(text)
        if (text === 'hold') await gate.promise
        return text
      },
      transaction(work) {
        calls.push('begin')
        return work(this)
      },
      close() { calls.push('close ' + client) },
    }
  }
  const db = createRouga({
    maxConcurrency: 1, connections: { app: 'fake://app' }, adapters: { fake }, ...options,
  })
  t.after(() => {
    opening?.resolve()
    gate.resolve()
    return db.closeAll()
  })
  return { db, app: db('app'), calls, release: gate.resolve, elapse: ms => { now += ms } }
}

test('overdue writes are discarded even when promise callbacks run before timers', async t => {
  const { app, calls, release, elapse } = fixture(t, { maxQueue: 1, queueTimeoutMs: 100 })
  const active = app.sql('hold')
  await app.connect
  const expired = assert.rejects(app.sql('expired at admission'), timeout)
  elapse(101)
  const next = assert.rejects(app.sql('expired at release'), timeout)
  elapse(101)
  release()
  await Promise.all([active, expired, next])
  assert.equal(await app.sql('fresh'), 'fresh')
  assert.deepEqual(calls, ['hold', 'fresh'])
})

test('queue settings validate integer ranges in code and env.rouga', () => {
  const invalid = { code: 'ERR_ROUGA_CONFIG' }
  for (const [key, field, extra] of [
    ['maxQueue', 'MAX_QUEUE', []],
    ['queueTimeoutMs', 'QUEUE_TIMEOUT_MS', [0, 2_147_483_648]],
  ]) {
    for (const value of [-1, 1.5, 2 ** 53, NaN, Infinity, null, false, '2', ...extra]) {
      assert.throws(() => createRouga({ [key]: value }), invalid)
      const app = { driver: 'fake', [key]: value }
      assert.throws(() => createRouga({ connections: { app } }).names(), invalid)
    }
    for (const value of ['', '-1', '1.5', '2ms', '1e2', '0x10', '9007199254740992', ...extra]) {
      assert.throws(() => parseConfig('ROUGA_APP__' + field + '=' + value), invalid)
    }
  }
  const source = 'ROUGA_DB_2__MAX_QUEUE=0\nROUGA_DB_2__QUEUE_TIMEOUT_MS=2147483647'
  assert.deepEqual(parseConfig(source).DB_2, { maxQueue: 0, queueTimeoutMs: 2_147_483_647 })
  assert.deepEqual(parseConfig(source, {
    rouga_db_2__max_queue: '3', ROUGA_DB_2__QUEUE_TIMEOUT_MS: '1',
  }).DB_2, { maxQueue: 3, queueTimeoutMs: 1 })
})

test('without queue options, waiting work has no length limit or deadline', async (t) => {
  const { app, calls, release } = fixture(t)
  const active = app.sql('hold')
  const names = Array.from({ length: 256 }, (_, i) => 'job ' + i)
  const waiting = Promise.all(names.map(name => app.sql(name)))
  await setImmediate()
  t.mock.timers.tick(2_147_483_647)
  assert.deepEqual(calls, ['hold'])
  release()
  await active
  assert.deepEqual(await waiting, names)
  assert.deepEqual(calls, ['hold', ...names])
})

test('zero queue fails fast and each name can override queue size and deadline independently', async (t) => {
  const { db, app, calls, release } = fixture(t, {
    maxQueue: 1, queueTimeoutMs: 10,
    connections: {
      app: { driver: 'fake', maxQueue: 0 },
      short: { driver: 'fake', maxQueue: 2 },
    },
    env: { ROUGA_LONG__DRIVER: 'fake', ROUGA_LONG__QUEUE_TIMEOUT_MS: '30' },
  })
  const short = db('short')
  const long = db('long')
  const active = Promise.all([app.sql('hold'), short.sql('hold'), long.sql('hold')])
  const expired = Promise.all([
    assert.rejects(short.transaction(tx => tx.sql('late txn')), timeout),
    assert.rejects(short.withClient(() => calls.push('late native')), timeout),
  ])
  const accepted = long.sql('accepted')
  await Promise.all([
    assert.rejects(db(' APP ').sql('overflow'), full),
    assert.rejects(app.transaction(tx => tx.sql('overflow txn')), full),
    assert.rejects(app.withClient(() => calls.push('overflow native')), full),
    assert.rejects(short.sql('overflow'), full),
    assert.rejects(long.sql('overflow'), full),
  ])
  assert.equal(typeof await app.connect, 'number')
  t.mock.timers.tick(10)
  await expired
  assert.deepEqual(calls, ['hold', 'hold', 'hold'])
  release()
  await active
  assert.equal(await accepted, 'accepted')
  assert.equal(await app.sql('free'), 'free')
  assert.deepEqual(calls, ['hold', 'hold', 'hold', 'accepted', 'free'])
})

test('an expired head frees one queue position, preserving FIFO across mixed operations', async (t) => {
  const { app, calls, release } = fixture(t, { maxQueue: 3, queueTimeoutMs: 10 })
  const active = app.sql('hold')
  await app.connect
  const expired = assert.rejects(app.sql('expired'), timeout)
  t.mock.timers.tick(6)
  const txn = app.transaction(tx => tx.sql('first'))
  const native = app.withClient(() => calls.push('second'))
  await assert.rejects(app.sql('too early'), full)
  t.mock.timers.tick(4)
  await expired
  const last = app.sql('third')
  await assert.rejects(app.sql('still full'), full)
  assert.deepEqual(calls, ['hold'])
  release()
  await Promise.all([active, txn, native, last])
  assert.deepEqual(calls, ['hold', 'begin', 'first', 'second', 'third'])
  t.mock.timers.tick(20)
  assert.equal(await app.sql('next'), 'next')
})

test('close drains running work when the entire queue expires and a new call waits for reopen', async (t) => {
  const { app, calls, release } = fixture(t, { maxQueue: 2, queueTimeoutMs: 10 })
  const active = app.sql('hold')
  assert.equal(await app.connect, 1)
  const expired = Promise.all([
    assert.rejects(app.sql('late write'), timeout),
    assert.rejects(app.withClient(() => calls.push('late callback')), timeout),
  ])
  const closing = app.close()
  const fresh = app.sql('fresh')
  t.mock.timers.tick(20)
  await expired
  assert.deepEqual(calls, ['hold'])
  release()
  await Promise.all([active, closing, fresh])
  assert.equal(await app.connect, 2)
  assert.deepEqual(calls, ['hold', 'close 1', 'fresh'])
})

test('waiting can time out during cold open, and a failed open leaves no stranded slots', async (t) => {
  const opening = Promise.withResolvers()
  const { app, calls } = fixture(t, { maxQueue: 1, queueTimeoutMs: 10 }, opening)
  const offline = new Error('offline')
  const first = assert.rejects(app.sql('opening'), offline)
  const expired = assert.rejects(app.sql('expired'), timeout)
  await assert.rejects(app.sql('overflow'), full)
  t.mock.timers.tick(10)
  await expired
  const replacement = assert.rejects(app.transaction(tx => tx.sql('never')), offline)
  opening.reject(offline)
  await Promise.all([first, replacement])
  assert.deepEqual(calls, [])
  t.mock.timers.tick(20)
  await Promise.all([app.sql('retry'), app.sql('next')])
  assert.equal(await app.connect, 2)
  assert.deepEqual(calls, ['retry', 'next'])
})

test('SQLite commits the running transaction and never executes a timed-out or rejected write', async (t) => {
  const { app, release } = fixture(t, {
    connections: { app: ':memory:' }, maxConcurrency: 4, maxQueue: 1, queueTimeoutMs: 10,
  })
  await app.sql('CREATE TABLE items (id INTEGER)')
  const start = Promise.withResolvers()
  const finish = Promise.withResolvers()
  const active = app.transaction(async tx => {
    await tx.sql('INSERT INTO items VALUES (1)')
    start.resolve()
    await finish.promise
    await tx.sql('INSERT INTO items VALUES (2)')
  })
  await start.promise
  try {
    const rejected = assert.rejects(app.sql('INSERT INTO items VALUES (3)'), timeout)
    await assert.rejects(app.sql('INSERT INTO items VALUES (4)'), full)
    t.mock.timers.tick(10)
    await rejected
    const accepted = app.sql('INSERT INTO items VALUES (5)')
    finish.resolve()
    await Promise.all([active, accepted])
    const rows = await app.sql('SELECT id FROM items ORDER BY id')
    assert.deepEqual(rows.map(row => row.id), [1, 2, 5])
  } finally {
    release()
    finish.resolve()
  }
})
