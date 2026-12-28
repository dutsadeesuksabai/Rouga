const assert = require('node:assert/strict')
const test = require('node:test')
const { createCircuit, isConnectionFailure } = require('../dist/circuit.js')

const blocked = { code: 'ERR_ROUGA_CIRCUIT_OPEN' }
const offline = Object.assign(new Error('unavailable'), { code: 'ECONNREFUSED' })
const fail = () => Promise.reject(offline)
const never = () => assert.fail('rejected work must never start')

function setup(t, options = {}) {
  let now = 100
  t.mock.method(performance, 'now', () => now)
  const circuit = createCircuit({ failureThreshold: 1, resetTimeoutMs: 50, ...options })
  return { ...circuit, advance(ms) { now += ms } }
}

test('circuit recognizes transport and shutdown errors, leaving SQL and queue errors alone', () => {
  for (const code of [
    'ECONNREFUSED', 'ECONNRESET', 'ENOTFOUND', 'ETIMEDOUT', 'ESOCKET', 'ECONNCLOSED',
    'PROTOCOL_CONNECTION_LOST', 'ER_SERVER_SHUTDOWN', '08006', '57P01', '57P03',
  ]) {
    assert.equal(isConnectionFailure({ code }), true, code)
  }
  assert.equal(isConnectionFailure({ sqlState: '08S01' }), true)
  assert.equal(isConnectionFailure({ name: 'ConnectionError', code: 'ETIMEOUT' }), true)
  assert.equal(isConnectionFailure(new Error('wrapped', { cause: offline })), true)
  const cycle = {}
  cycle.cause = cycle
  for (const error of [
    undefined, null, 'ECONNREFUSED', cycle, new Error('ECONNRESET'), { code: 23505 },
    { name: 'RequestError', code: 'ETIMEOUT' }, { code: 'EREQUEST' }, { code: 'ER_DUP_ENTRY' },
    { code: '23505' }, { code: '42601' }, { code: '57014' }, { code: 'ERR_ROUGA_PARAMS' },
    { code: 'ERR_ROUGA_QUEUE_FULL' }, { code: 'ERR_ROUGA_QUEUE_TIMEOUT' },
  ]) assert.equal(isConnectionFailure(error), false)
})

test('only counted failures trip a circuit, a success clears them, and other circuits stay independent', async t => {
  const { run, state } = setup(t, { failureThreshold: 2 })
  const other = createCircuit({ failureThreshold: 1, resetTimeoutMs: 50 })
  assert.equal(state(), 'closed')
  await assert.rejects(run(fail), e => e === offline)
  assert.equal(await run(async () => 42), 42)
  await assert.rejects(run(fail), e => e === offline)
  await assert.rejects(run(async () => { throw new Error('syntax') }), /syntax/)
  assert.equal(state(), 'closed')
  await assert.rejects(run(fail), e => e === offline)
  assert.equal(state(), 'open')
  await assert.rejects(run(never), blocked)
  assert.equal(await other.run(async () => 'healthy'), 'healthy')
})

test('a single probe runs after cooldown and a failed probe starts a full new cooldown', async t => {
  const { run, state, advance } = setup(t, { failureThreshold: 2 })
  let calls = 0
  const attempt = () => { calls++; return fail() }
  await assert.rejects(run(attempt), offline)
  await assert.rejects(run(attempt), offline)
  advance(49)
  await assert.rejects(run(never), blocked)
  advance(1)
  assert.equal(state(), 'half-open')
  const deferred = Promise.withResolvers()
  const probe = run(() => { calls++; return deferred.promise })
  advance(500)
  await Promise.all(Array.from({ length: 16 }, () => assert.rejects(run(never), blocked)))
  assert.equal(calls, 3)
  deferred.reject(offline)
  await assert.rejects(probe, e => e === offline)
  assert.equal(state(), 'open')
  advance(49)
  await assert.rejects(run(never), blocked)
  advance(1)
  assert.equal(await run(async () => 'recovered'), 'recovered')
  assert.equal(state(), 'closed')
  await assert.rejects(run(attempt), offline)
  assert.equal(state(), 'closed')
  assert.equal(calls, 4)
})

test('stale settlements cannot invalidate a later trip, probe or recovery', async t => {
  const { run, state, advance } = setup(t)
  const pending = Array.from({ length: 3 }, () => Promise.withResolvers())
  const results = pending.map(item => run(() => item.promise))
  await assert.rejects(run(fail), offline)
  pending[0].resolve(10)
  assert.equal(await results[0], 10)
  assert.equal(state(), 'open')
  advance(50)
  const deferred = Promise.withResolvers()
  const probe = run(() => deferred.promise)
  pending[1].reject(offline)
  await assert.rejects(results[1], offline)
  assert.equal(state(), 'half-open')
  await assert.rejects(run(never), blocked)
  deferred.resolve(42)
  assert.equal(await probe, 42)
  pending[2].reject(offline)
  await assert.rejects(results[2], offline)
  assert.equal(state(), 'closed')
})

test('filters can exclude user errors, custom classifier failures cannot mask a driver error', async t => {
  const custom = new Error('custom availability error')
  const { run, state, advance } = setup(t, {
    isFailure(error) {
      if (error === offline) throw new Error('broken classifier')
      return error === custom
    },
  })
  const sync = () => { throw custom }
  await assert.rejects(run(fail), e => e === offline)
  await assert.rejects(run(sync, () => false), e => e === custom)
  assert.equal(state(), 'closed')
  await assert.rejects(run(sync), e => e === custom)
  assert.equal(state(), 'open')
  advance(50)
  await assert.rejects(run(sync, () => false), e => e === custom)
  assert.equal(state(), 'half-open')
  await assert.rejects(run(fail), e => e === offline)
  assert.equal(state(), 'half-open')
  assert.equal(await run(async () => 3), 3)
  assert.equal(state(), 'closed')
})
