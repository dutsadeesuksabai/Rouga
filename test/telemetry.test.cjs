const assert = require('node:assert/strict')
const { AsyncLocalStorage } = require('node:async_hooks')
const { setImmediate } = require('node:timers/promises')
const test = require('node:test')
const { createRouga } = require('rouga')
const { traceOperation } = require('../dist/telemetry.js')

test('routed tenant requests trace each physical operation once, coalescing simultaneous probes', async () => {
  const telemetry = tracer()
  const db = createRouga({
    connections: { SECRET_ONE: ':memory:', SECRET_TWO: ':memory:',
      PRIVATE: { primary: 'SECRET_ONE', readReplicas: ['SECRET_TWO'] } },
    tenants: { customer_001: 'PRIVATE' },
    tracer: telemetry,
  })
  const h = db.tenant('customer_001')
  try {
    await Promise.all([h.health(), h.health()])
    await h.read('SELECT 42')
    await h.write('CREATE TABLE users(id INT)')
    assert.equal(await h.connect, await h.withClient(client => client))
    await h.transaction(tx => tx.sql('INSERT INTO users VALUES (42)'))
    assert.equal((await h.sql('SELECT id FROM users'))[0].id, 42)
  } finally {
    await db.closeAll()
  }
  assert.deepEqual(telemetry.spans.map(s => s.name), ['rouga.health', 'rouga.health', 'rouga.read',
    'rouga.write', 'rouga.connect', 'rouga.withClient', 'rouga.transaction', 'rouga.sql', 'rouga.close', 'rouga.close'])
  assert.doesNotMatch(JSON.stringify(telemetry.spans), /SECRET|customer_001|PRIVATE|users|SELECT|INSERT/)
})

function tracer() {
  const context = new AsyncLocalStorage()
  const spans = []
  function startActiveSpan(name, options, callback) {
    const span = {
      name, ...options, parent: context.getStore()?.name, ends: 0,
      setAttribute(key, value) { this.attributes[key] = value },
      setStatus(status) { this.status = status },
      end() { this.ends++ },
    }
    spans.push(span)
    return context.run(span, () => callback(span))
  }
  return { startActiveSpan, spans, current: () => context.getStore() }
}

test('tracing is opt-in and leaves the uninstrumented promise unchanged', async () => {
  const promise = Promise.resolve(42)
  assert.equal(traceOperation(undefined, 'sqlite', 'sql', () => promise), promise)
})

test('OTel child spans use active context, stay open for async work, and restore their parent', async () => {
  const t = tracer()
  const result = await traceOperation(t, 'postgres', 'transaction', async () => {
    await setImmediate()
    assert.equal(t.current(), t.spans[0])
    const value = await traceOperation(t, 'mssql', 'sql', async () => {
      await setImmediate()
      assert.equal(t.current(), t.spans[1])
      assert.equal(t.spans[1].ends, 0)
      return 42
    })
    assert.equal(t.current(), t.spans[0])
    assert.equal(t.spans[0].ends, 0)
    assert.equal(t.spans[1].ends, 1)
    return value
  })
  assert.equal(t.current(), undefined)
  assert.equal(result, 42)
  assert.equal(t.spans.length, 2)
  const [parent, child] = t.spans
  assert.equal(child.parent, 'rouga.transaction')
  assert.equal(parent.attributes['db.system.name'], 'postgresql')
  assert.deepEqual(child.attributes, { 'db.system.name': 'microsoft.sql_server', 'db.operation.name': 'rouga.sql' })
  for (const span of t.spans) {
    assert.equal(span.kind, 2)
    assert.equal(span.status, undefined)
    assert.equal(span.ends, 1)
  }
})

test('failed spans report a bounded error type and preserve arbitrary thrown values without recording them', async () => {
  const t = tracer()
  const message = 'SECRET password=123 INSERT INTO audit'
  const error = Object.assign(new Error(message), { code: message, name: message })
  for (const reason of [error, message, null]) {
    await assert.rejects(traceOperation(t, message, message, async () => { throw reason }), value => value === reason)
  }
  for (const span of t.spans) {
    assert.equal(span.name, 'rouga.operation')
    assert.deepEqual(span.status, { code: 2 })
    assert.deepEqual(span.attributes, {
      'db.system.name': 'other', 'db.operation.name': 'rouga.operation', 'error.type': '_OTHER',
    })
    assert.equal(span.ends, 1)
  }
  assert.doesNotMatch(JSON.stringify(t.spans), /SECRET/)
})

test('faulty instrumentation never replays work or replaces application results', async () => {
  const fault = new Error('tracer broke')
  let ends = 0
  const bad = {
    setAttribute() { throw fault },
    setStatus() { return Promise.reject(fault) },
    end() { ends++; throw fault },
  }
  for (const startActiveSpan of [
    () => { throw fault },
    () => Promise.reject(fault),
    (_name, _options, start) => { start(bad); start(bad); throw fault },
    (_name, _options, start) => { start(bad); return 'surprise' },
    async (_name, _options, start) => { await setImmediate(); start(bad) },
  ]) {
    let calls = 0
    const expected = new Error('database error')
    const run = fn => traceOperation({ startActiveSpan }, 'mysql', 'write', () => {
      calls++
      return fn()
    })
    assert.equal(await run(async () => 42), 42)
    await assert.rejects(run(() => { throw expected }), error => error === expected)
    await setImmediate()
    assert.equal(calls, 2)
  }
  assert.equal(ends, 6)
})

test('opt-in registry traces the whole transaction and omits database and application data', async t => {
  const telemetry = tracer()
  const options = { connections: { PRIVATE_TENANT: ':memory:' } }
  const db = createRouga({ ...options, tracer: telemetry })
  const silent = createRouga(options)
  t.after(() => Promise.all([db.closeAll(), silent.closeAll()]))
  await silent('PRIVATE_TENANT').sql('SELECT 1')
  assert.equal(telemetry.spans.length, 0)
  const app = db('PRIVATE_TENANT')
  await app.sql('CREATE TABLE private_table (id TEXT PRIMARY KEY)')
  const reason = new Error('PRIVATE_REASON')
  let parent
  await assert.rejects(app.transaction(async tx => {
    parent = telemetry.current()
    await tx.sql('INSERT INTO private_table VALUES (?)', ['PRIVATE_VALUE'])
    throw reason
  }), error => error === reason)
  assert.equal(parent.name, 'rouga.transaction')
  assert.equal(parent.ends, 1)
  assert.deepEqual(parent.status, { code: 2 })
  assert.equal(telemetry.current(), undefined)
  assert.equal((await app.sql('SELECT count(*) AS n FROM private_table'))[0].n, 0)
  await assert.rejects(app.sql('SELECT * FROM private_missing'), { code: 'ERR_SQLITE_ERROR' })
  const queries = telemetry.spans.filter(span => span.name === 'rouga.sql')
  assert.equal(queries.at(-1).attributes['db.system.name'], 'sqlite')
  assert.equal(queries.at(-1).attributes['error.type'], '_OTHER')
  assert.ok(queries.some(span => !span.status))
  assert.ok(telemetry.spans.every(span => span.ends === 1))
  assert.doesNotMatch(JSON.stringify(telemetry.spans), /PRIVATE_|INSERT INTO|SELECT |CREATE TABLE/i)
})

test('a tracer throwing after its callback cannot duplicate a write or hide an error', async t => {
  const db = createRouga({
    connections: { A: ':memory:' },
    tracer: {
      startActiveSpan(_name, _options, start) {
        start({ end() {} })
        throw new Error('instrumentation failed')
      },
    },
  })
  t.after(() => db.closeAll())
  const app = db('A')
  await app.sql('CREATE TABLE entries (id INTEGER)')
  const result = await app.transaction(tx => tx.sql('INSERT INTO entries VALUES (1)'))
  assert.equal(result.changes, 1)
  await assert.rejects(app.sql('SELECT * FROM missing'), { code: 'ERR_SQLITE_ERROR' })
  assert.deepEqual((await app.sql('SELECT id FROM entries')).map(row => row.id), [1])
})
