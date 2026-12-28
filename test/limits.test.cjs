const assert = require('node:assert/strict')
const test = require('node:test')
const { setImmediate } = require('node:timers/promises')
const { createRouga, parseConfig } = require('rouga')

function registry(t, fake, options = {}, gates = []) {
  const db = createRouga({ connections: { app: 'fake://app' }, adapters: { fake }, ...options })
  t.after(() => {
    for (const gate of gates) gate.resolve()
    return db.closeAll()
  })
  return db
}

test('SQL, transactions through commit, and native callbacks drain in FIFO order before reopening', async (t) => {
  const query = Promise.withResolvers()
  const commit = Promise.withResolvers()
  const native = Promise.withResolvers()
  const log = []
  let opens = 0
  const db = registry(t, () => {
    const client = ++opens
    log.push('open ' + client)
    async function sql(text, params) {
      log.push(text)
      if (text === 'hold') await query.promise
      return params?.[0] ?? client
    }
    return {
      client, sql,
      async transaction(work) {
        log.push('begin')
        const value = await work({ sql })
        log.push('commit')
        await commit.promise
        return value
      },
      close() { log.push('close ' + client) },
    }
  }, { maxConcurrency: 1 }, [query, commit, native])
  const app = db('app')
  const args = [42]
  const accepted = Promise.all([
    app.sql('hold'),
    db(' APP ').transaction(tx => tx.sql('inside')),
    app.withClient(async client => {
      log.push('native')
      await native.promise
      return client
    }),
    app.sql('queued', args),
  ])
  args[0] = 99
  assert.equal(await app.connect, 1) // Raw lookups do not consume a slot.
  const closing = app.close()
  const next = app.sql('fresh')
  await setImmediate()
  assert.deepEqual(log, ['open 1', 'hold'])
  query.resolve()
  await setImmediate()
  assert.deepEqual(log, ['open 1', 'hold', 'begin', 'inside', 'commit'])
  commit.resolve()
  await setImmediate()
  assert.deepEqual(log, ['open 1', 'hold', 'begin', 'inside', 'commit', 'native'])
  native.resolve()
  assert.deepEqual(await accepted, [1, 1, 1, 42])
  await closing
  assert.equal(await next, 2)
  assert.deepEqual(log.slice(6), ['queued', 'close 1', 'open 2', 'fresh'])
})

test('each name has its own budget with smaller and larger overrides, including env.rouga', async (t) => {
  const gate = Promise.withResolvers()
  const starts = { a: [], b: [], slow: [], fast: [] }
  const db = registry(t, ({ database }) => ({
    client: database,
    sql(text) {
      starts[database].push(text)
      return gate.promise
    },
  }), {
    maxConcurrency: 2,
    connections: {
      a: { driver: 'fake', database: 'a' },
      b: { driver: 'fake', database: 'b' },
      slow: { driver: 'fake', database: 'slow', maxConcurrency: 1 },
    },
    env: { ROUGA_FAST__DRIVER: 'fake', ROUGA_FAST__DATABASE: 'fast', ROUGA_FAST__MAX_CONCURRENCY: '3' },
  }, [gate])
  const batch = ['one', 'two', 'three', 'four']
  const jobs = Object.keys(starts).flatMap(name => batch.map(text => db(name).sql(text)))
  await setImmediate()
  assert.deepEqual(starts, {
    a: ['one', 'two'], b: ['one', 'two'], slow: ['one'], fast: ['one', 'two', 'three'],
  })
  gate.resolve()
  await Promise.all(jobs)
  for (const texts of Object.values(starts)) assert.deepEqual(texts, batch)
})

test('without a limit all managed calls can start before the first finishes', async (t) => {
  const gate = Promise.withResolvers()
  let started = 0
  const app = registry(t, () => ({
    client: {},
    sql() { started++; return gate.promise },
  }), {}, [gate])('app')
  const jobs = Array.from({ length: 64 }, () => app.sql('select'))
  await setImmediate()
  assert.equal(started, jobs.length)
  gate.resolve()
  await Promise.all(jobs)
})

test('sync SQL, async callback and transaction errors each release their slot', async (t) => {
  const app = registry(t, () => ({
    client: {},
    sql(text) {
      if (text !== 'ok') throw new Error(text)
      return text
    },
    transaction(work) { return work(this) },
  }), { maxConcurrency: 1 })('app')
  const results = await Promise.allSettled([
    app.sql('sql failed'),
    app.withClient(async () => { throw new Error('native failed') }),
    app.transaction(tx => tx.sql('transaction failed')),
    app.sql('ok'),
  ])
  assert.deepEqual(results.map(r => r.reason?.message ?? r.value), [
    'sql failed', 'native failed', 'transaction failed', 'ok',
  ])
})

test('queued callers share a failed cold open and leave no stranded waiters on retry', async (t) => {
  const offline = new Error('offline')
  let opens = 0
  const app = registry(t, async () => {
    if (++opens === 1) throw offline
    return { client: 2, sql: () => 2, transaction(work) { return work(this) } }
  }, { maxConcurrency: 1 })('app')
  const batch = () => [app.sql('select'), app.transaction(tx => tx.sql('select')), app.withClient(c => c), app.connect]
  const failed = await Promise.allSettled(batch())
  for (const result of failed) assert.equal(result.reason, offline)
  assert.equal(opens, 1)
  assert.deepEqual(await Promise.all(batch()), [2, 2, 2, 2])
  assert.equal(opens, 2)
})

test('MAX_CONCURRENCY parses separately from driver options and accepts field overrides', () => {
  const source = 'ROUGA_EAST_2__MAX_CONCURRENCY=3\nROUGA_EAST_2__OPTIONS={"max":10}'
  assert.deepEqual(parseConfig(source).EAST_2, { maxConcurrency: 3, options: { max: 10 } })
  assert.equal(parseConfig(source, { rouga_east_2__max_concurrency: '1' }).EAST_2.maxConcurrency, 1)
})

test('limits must be positive safe integers at registry, connection and environment level', () => {
  const invalid = { code: 'ERR_ROUGA_CONFIG' }
  for (const maxConcurrency of [0, -1, 1.5, NaN, Infinity, 2 ** 53, '2', null, false]) {
    assert.throws(() => createRouga({ maxConcurrency }), invalid)
    assert.throws(() => createRouga({ connections: { app: { driver: 'fake', maxConcurrency } } }).names(), invalid)
  }
  for (const value of ['', '0', '-1', '1.5', '1e2', '0x10', '2x', '9007199254740992']) {
    assert.throws(() => parseConfig('ROUGA_APP__MAX_CONCURRENCY=' + value), invalid)
  }
})
