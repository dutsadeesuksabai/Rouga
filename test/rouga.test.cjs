const assert = require('node:assert/strict')
const test = require('node:test')
const { mkdtempSync, writeFileSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { pathToFileURL } = require('node:url')
const rouga = require('rouga')
const { createRouga, RougaError } = rouga

test('CJS and ESM use the same callable, lazy default instance and env.rouga', async (t) => {
  const previous = process.cwd()
  const dir = mkdtempSync(join(tmpdir(), 'rouga-'))
  t.after(async () => {
    await rouga.closeAll()
    process.chdir(previous)
    rmSync(dir, { recursive: true, force: true })
  })
  process.chdir(dir)
  writeFileSync(
    'env.rouga',
    'ROUGA_DEMO_A__URL=sqlite::memory:\nROUGA_DEMO_B__DRIVER=sqlite\nROUGA_DEMO_B__DATABASE=:memory:',
  )
  const esm = await import('rouga')
  assert.equal(rouga, esm.default)
  assert.equal(rouga.rouga, esm.rouga)
  assert.equal(rouga('demo_a '), esm.default(' DEMO_A'))
  assert.deepEqual(
    rouga.names().filter((key) => key.startsWith('DEMO_')),
    ['DEMO_A', 'DEMO_B'],
  )
  assert.equal((await rouga('demo_a').sql('SELECT 1 AS answer'))[0].answer, 1)
})

test('two SQLite databases have isolated data, shared handles and bound parameters', async (t) => {
  const db = createRouga({
    connections: {
      DTBSQL1: 'sqlite::memory:',
      other: { driver: 'sqlite', database: ':memory:' },
    },
  })
  t.after(() => db.closeAll())
  const first = db('DTBSQL1 ')
  const second = db('OTHER')
  assert.equal(first.name, 'DTBSQL1')
  assert.equal(first.driver, 'sqlite')
  assert.equal(await first.connect, await db('dtbsql1').connect)
  assert.notEqual(await first.connect, await second.connect)
  await Promise.all([first, second].map((db) => db.sql('CREATE TABLE Test (value TEXT)')))
  const string = "x'); DROP TABLE Test; --"
  const written = await first.sql('INSERT INTO Test VALUES (?)', [string])
  assert.equal(written.changes, 1)
  assert.deepEqual(await second.sql('SELECT * FROM Test'), [])
  const rows = await first.sql('SELECT * FROM Test WHERE value = :value', { value: string })
  assert.equal(rows[0].value, string)
  assert.equal((await second.sql('INSERT INTO Test VALUES (?) RETURNING value', ['other']))[0].value, 'other')
  assert.equal((await first.connect).prepare('SELECT count(*) AS n FROM Test').get().n, 1)
  await first.close()
  await assert.rejects(first.sql('SELECT * FROM Test'), /no such table/)
  assert.equal((await second.sql('SELECT value FROM Test'))[0].value, 'other')
  await db.closeAll()
  await db.closeAll()
})

test('SQLite rejects multiple statements before the first write and accepts trailing comments', async (t) => {
  const db = createRouga({ connections: { demo: ':memory:' } })
  t.after(() => db.closeAll())
  const { sql } = db('demo')
  await sql('CREATE TABLE t (id INTEGER); /* migration */')
  await assert.rejects(sql('INSERT INTO t VALUES (1); SELECT * FROM t'), { code: 'ERR_ROUGA_SQL' })
  await assert.rejects(sql('SELECT 1\0 SELECT 2'), { code: 'ERR_ROUGA_SQL' })
  assert.deepEqual(await sql('SELECT * FROM t; -- empty'), [])
})

test('SQLite file URL and path work across close/reopen', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'rouga-'))
  const path = join(dir, 'my db.sqlite')
  const db = createRouga({
    connections: {
      file: pathToFileURL(path).href,
      other: { driver: 'sqlite', database: path },
    },
  })
  t.after(async () => {
    await db.closeAll()
    rmSync(dir, { recursive: true, force: true })
  })
  await db('file').sql('CREATE TABLE t AS SELECT 42 AS id')
  await db('file').close()
  assert.equal((await db('other').sql('SELECT * FROM t'))[0].id, 42)
})

test('only requested drivers are loaded, explicit driver wins, unknown names are safe', async () => {
  const db = createRouga({
    connections: {
      pg1: 'postgresql://example',
      pg2: { driver: 'neon', url: 'postgres://example' },
      SQL: 'sqlserver://db1',
      MYSQL: 'mysql://db2',
      ORA: 'oracledb://db3',
      mongo: 'mongodb+srv://db4',
      cache: 'rediss://db5',
      custom: 'http://secret:secret@unknown/',
      ambiguous: { host: 'db6' },
      malicious: { driver: 'node:fs' },
    },
  })
  assert.deepEqual(
    ['pg1', 'pg2', 'SQL', 'MYSQL', 'ORA', 'mongo', 'cache'].map((key) => db(key).driver),
    ['postgres', 'neon', 'mssql', 'mysql', 'oracle', 'mongodb', 'redis'],
  )
  assert.throws(() => db('missing'), { code: 'ERR_ROUGA_NOT_FOUND' })
  for (const key of ['malicious', 'ambiguous', 'custom']) {
    assert.throws(
      () => db(key),
      (error) =>
        error instanceof RougaError && error.code === 'ERR_ROUGA_DRIVER' && !error.message.includes('secret'),
    )
  }
  await assert.rejects(db('mongo').sql('SELECT 1'), { code: 'ERR_ROUGA_SQL' })
  await assert.rejects(db('SQL').sql('   '), { code: 'ERR_ROUGA_SQL' })
  await assert.rejects(db('MYSQL').sql('SELECT ?', 1), { code: 'ERR_ROUGA_PARAMS' })
  await db.closeAll()
})

test('reports missing optional packages with actionable install commands', async () => {
  const db = createRouga({
    connections: { example: { driver: 'absent' } },
    adapters: { absent: async (_, load) => ({ client: await load('@rouga/missing-fixture/client') }) },
  })
  await assert.rejects(db('example').connect, {
    code: 'ERR_ROUGA_DEPENDENCY',
    message: /npm install @rouga\/missing-fixture\./,
  })
})

test('explicit configuration replaces entire names, never merges credentials by accident', async () => {
  const db = createRouga({
    file: false,
    env: { ROUGA_DB__PASSWORD: 'secret', ROUGA_OTHER__URL: 'redis://example' },
    connections: { db: { driver: 'custom' } },
    adapters: { custom: (config) => ({ client: config }) },
  })
  assert.deepEqual(db.names(), ['DB', 'OTHER'])
  assert.deepEqual(await db('db').connect, { driver: 'custom' })
  await assert.rejects(db('db').sql('SELECT 1'), { code: 'ERR_ROUGA_SQL' })
  assert.throws(() => createRouga({ connections: { main: ':memory:', MAIN: ':memory:' } }).names(), {
    code: 'ERR_ROUGA_CONFIG',
  })
  await db.closeAll()
})

test('JSON and object spread do not open clients or expose secrets', async () => {
  let opened = 0
  const db = createRouga({
    connections: { db: 'custom://user:password@internal' },
    adapters: {
      custom: () => {
        opened++
        return { client: {} }
      },
    },
  })
  const handle = db('db')
  assert.deepEqual(JSON.parse(JSON.stringify(handle)), { name: 'DB', driver: 'custom' })
  assert.equal({ ...handle }.connect, undefined)
  await db.closeAll()
  assert.equal(opened, 0)
})

test('one shared opening attempt, error recovery and no query replay', async () => {
  let opened = 0,
    calls = 0
  const db = createRouga({
    connections: { test: 'custom://local' },
    adapters: {
      custom: async () => {
        if (++opened === 1) throw new Error('connection failed')
        return {
          client: {},
          sql() {
            calls++
            throw new Error('query failed')
          },
        }
      },
    },
  })
  const handle = db('test')
  assert.equal(opened, 0)
  await Promise.all(Array.from({ length: 20 }, () => assert.rejects(handle.connect, /connection failed/)))
  assert.equal(opened, 1)
  const clients = await Promise.all(Array.from({ length: 20 }, () => handle.connect))
  assert.ok(clients.every((client) => client === clients[0]))
  await assert.rejects(handle.sql('INSERT INTO t VALUES (1)'), /query failed/)
  assert.equal(calls, 1)
  assert.equal(opened, 2)
  await db.closeAll()
})

test('close drains managed queries once and later calls reopen a fresh client', async () => {
  const blocker = Promise.withResolvers()
  const events = []
  let id = 0
  const db = createRouga({
    connections: { db: { driver: 'slow' } },
    adapters: {
      slow: () => {
        const client = ++id
        events.push('open' + client)
        return {
          client,
          async sql() {
            await blocker.promise
            events.push('done' + client)
            return client
          },
          close() {
            events.push('close' + client)
          },
        }
      },
    },
  })
  const handle = db('db')
  const query = handle.sql('SELECT 1')
  const close = handle.close()
  assert.equal(close, handle.close())
  const next = handle.sql('SELECT 2')
  blocker.resolve()
  assert.deepEqual(await Promise.all([query, close, next]), [1, undefined, 2])
  await db.closeAll()
  assert.deepEqual(events, ['open1', 'done1', 'close1', 'open2', 'done2', 'close2'])
})

test('closeAll attempts all closes even if one fails', async () => {
  const closed = []
  const db = createRouga({
    connections: { a: 'custom://a', b: 'custom://b' },
    adapters: {
      custom: ({ url }) => ({
        client: url,
        close() {
          closed.push(url)
          if (url.endsWith('a')) throw new Error('close failed')
        },
      }),
    },
  })
  await Promise.all([db('a').connect, db('b').connect])
  await assert.rejects(db.closeAll(), AggregateError)
  assert.deepEqual(closed.sort(), ['custom://a', 'custom://b'])
  await db.closeAll()
})
