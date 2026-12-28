const assert = require('node:assert/strict')
const test = require('node:test')
const { createRouga } = require('rouga')

test('SQLite binds each call before shared positional and named inputs are reused', async (t) => {
  const db = createRouga({ connections: { east: ':memory:', west: ':memory:' } })
  t.after(() => db.closeAll())
  const values = [0]
  const named = { id: 0 }
  async function batch() {
    const jobs = Array.from({ length: 60 }, (_, id) => {
      values[0] = named.id = id
      return id % 2
        ? db(' EAST ').sql('SELECT :id AS id', named)
        : db('WEST').sql('SELECT ? AS id', values)
    })
    const rows = await Promise.all(jobs)
    rows.forEach(([row], id) => assert.equal(row.id, id))
  }
  await batch()
  await batch()
  const closing = db.closeAll()
  await Promise.all([batch(), closing])
})

test('delayed readers respect the named database and argument snapshot even on warm pools', async (t) => {
  const opens = []
  const token = () => 'token'
  const options = { database: 'first', token }
  const db = createRouga({
    connections: {
      east: { driver: 'slow', options },
      west: { driver: 'slow', options: { database: 'second', token } },
    },
    adapters: {
      slow(config) {
        const { database, token: provider } = config.options
        assert.equal(provider, token)
        opens.push(database)
        return {
          client: database,
          async sql(text, params) {
            await Promise.resolve()
            return [database, params.id, params.value]
          },
        }
      },
    },
  })
  t.after(() => db.closeAll())
  const east = db('east')
  const west = db('west')
  const opening = east.connect
  options.database = 'second'
  assert.equal(await opening, 'first')
  await west.connect
  const value = Buffer.from('driver value')
  const params = { id: 1, value }
  const a = east.sql('select', params)
  params.id = 2
  const b = west.sql('select', params)
  params.id = 3
  const [one, two] = await Promise.all([a, b])
  assert.deepEqual(one, ['first', 1, value])
  assert.deepEqual(two, ['second', 2, value])
  assert.equal(one[2], value)
  await east.close()
  assert.equal(await east.connect, 'first')
  assert.deepEqual(opens, ['first', 'second', 'first'])
})

test('concurrent requests stay on the selected SQLite database, even after a failed statement', async (t) => {
  const db = createRouga({ connections: { east: ':memory:', west: ':memory:' } })
  t.after(() => db.closeAll())
  await Promise.all(['east', 'west'].map(name =>
    db(name).sql('CREATE TABLE marker AS SELECT ? AS region', [name]),
  ))
  const jobs = Array.from({ length: 256 }, async (_, id) => {
    const name = id % 2 ? 'east' : 'west'
    const handle = db(id % 3 ? name : ' ' + name.toUpperCase() + ' ')
    await Promise.resolve()
    if (id === 17) await assert.rejects(handle.sql('SELECT * FROM missing_table'), /no such table/)
    const [row] = await handle.sql('SELECT region, ? AS id FROM marker', [id])
    assert.equal(row.region, name)
    assert.equal(row.id, id)
  })
  await Promise.all(jobs)
})

test('withClient keeps a native SQLite operation open across closeAll and gates new work', async (t) => {
  const db = createRouga({ connections: { app: ':memory:' } })
  t.after(() => db.closeAll())
  const handle = db('app')
  const entered = Promise.withResolvers()
  const resume = Promise.withResolvers()
  const first = handle.withClient(async client => {
    entered.resolve(client)
    await resume.promise
    return client.prepare('SELECT 42 AS value').get().value
  })
  const closing = db.closeAll()
  const next = handle.withClient(client => client)
  const original = await entered.promise
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(original.isOpen, true)
  resume.resolve()
  assert.equal(await first, 42)
  await closing
  assert.equal(original.isOpen, false)
  assert.notEqual(await next, original)
})

test('a blocked callback drains per name without serializing other clients or queries', async (t) => {
  const started = Promise.withResolvers()
  const release = Promise.withResolvers()
  const closed = []
  let opens = 0
  const db = createRouga({
    connections: { a: 'fake://a', b: 'fake://b' },
    adapters: { fake: ({ url }) => {
      const client = { url, generation: ++opens }
      return { client, sql: () => client, close: () => closed.push(client) }
    } },
  })
  t.after(() => db.closeAll())
  const a = db('a')
  const b = db('b')
  const hold = a.withClient(async client => {
    started.resolve(client)
    await release.promise
    throw new Error('callback failed')
  })
  const first = await started.promise
  assert.equal(await a.sql('select'), first)
  assert.equal(await a.connect, first)
  assert.equal(await a.withClient(client => client), first)
  const closing = a.close()
  assert.equal(a.close(), closing)
  const pending = a.withClient(client => client)
  const other = await b.withClient(client => client)
  assert.equal(other.url, 'fake://b')
  await b.close()
  assert.deepEqual(closed, [other])
  release.resolve()
  await assert.rejects(hold, /callback failed/)
  await closing
  assert.deepEqual(closed, [other, first])
  const fresh = await pending
  assert.equal(fresh.url, 'fake://a')
  assert.notEqual(fresh, first)
  assert.equal(opens, 3)
})

test('withClient rejects invalid work before opening and releases on open or callback failure', async (t) => {
  let opens = 0
  let calls = 0
  let closed = 0
  const db = createRouga({
    connections: { logs: 'fake://logs' },
    adapters: { fake: () => {
      if (++opens === 1) throw new Error('offline')
      return { client: 'ok', close() { closed++ } }
    } },
  })
  t.after(() => db.closeAll())
  const handle = db('logs')
  await assert.rejects(handle.withClient(null), TypeError)
  assert.equal(opens, 0)
  const fail = () => { calls++; throw new Error('sync callback error') }
  await assert.rejects(handle.withClient(fail), /offline/)
  await assert.rejects(handle.withClient(fail), /sync callback error/)
  assert.equal(calls, 1)
  assert.equal(await handle.withClient(value => value), 'ok')
  await handle.close()
  assert.equal(closed, 1)
})
