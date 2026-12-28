// Run after npm run build and npm run db:up. A VM can supply its own generated
// loopback config as the first argument. Never read the application's env.rouga.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { createRouga, loadConfig } from '../dist/index.js'

const table = 'rouga_tx_' + randomUUID().replaceAll('-', '')
const engines = [
  {
    name: 'MSSQL', database: 'tempdb', username: 'sa', marker: '@id', sid: '@@SPID', duplicate: 'EREQUEST',
    info: "DB_NAME() AS db_name, CAST(SERVERPROPERTY('ProductVersion') AS varchar(128))",
    options: { pool: { min: 0, max: 4 }, options: { encrypt: true, trustServerCertificate: true } },
  },
  {
    name: 'MYSQL', database: 'rouga_bench', username: 'rouga', marker: '?', sid: 'CONNECTION_ID()',
    duplicate: 'ER_DUP_ENTRY',
    info: 'DATABASE() AS db_name, VERSION()', options: { connectionLimit: 4 },
  },
  {
    name: 'POSTGRES', database: 'rouga_bench', username: 'rouga', marker: '$1', sid: 'pg_backend_pid()',
    duplicate: '23505',
    info: "current_database() AS db_name, current_setting('server_version')",
    options: { max: 4, connectionTimeoutMillis: 15000 },
  },
]

function labConnections() {
  const file = process.argv[2] ?? fileURLToPath(new URL('./env.rouga', import.meta.url))
  const config = loadConfig(file, {})
  const connections = {}
  for (const { name, database, username, options } of engines) {
    const entry = config[name]
    if (entry?.driver !== name.toLowerCase() || entry.host !== '127.0.0.1' || !entry.port ||
        entry.database !== database || entry.username !== username || !entry.password || entry.url ||
        entry.maxConcurrency !== undefined || entry.maxQueue !== undefined || entry.queueTimeoutMs !== undefined) {
      throw new Error('Expected the isolated bench/setup.mjs configuration.')
    }
    // Ignore arbitrary native options that could override the isolated endpoint.
    connections[name] = { ...entry, options }
  }
  return connections
}

// Settle sibling operations before dropping their tables, even on failure.
async function parallel(jobs) {
  const results = await Promise.allSettled(jobs)
  const failure = results.find(result => result.status === 'rejected')
  if (failure) throw failure.reason
  return results.map(result => result.value)
}

async function setup(engine, index) {
  const { handle, name, database, info, marker } = engine
  const [row] = await handle.sql(`SELECT ${info} AS engine_version`)
  assert.equal(row.db_name, database)
  assert.match(row.engine_version, /^\d+\.\d+/)
  assert.doesNotMatch(row.engine_version, /mariadb/i)
  console.log(name, row.engine_version.match(/^[\d.]+/)[0])
  const storage = name === 'MYSQL' ? ' ENGINE=InnoDB' : ''
  await handle.sql(`CREATE TABLE ${table} (id INT NOT NULL PRIMARY KEY, payload INT NOT NULL)${storage}`)
  engine.created = true
  engine.pool = await handle.connect
  engine.payload = 100 + index
  engine.params = id => name === 'MSSQL' ? { id } : [id]
  engine.insert = (target, id) => target.sql(
    `INSERT INTO ${table} (id, payload) VALUES (${marker}, ${engine.payload})`, engine.params(id),
  )
  await engine.insert(handle, 0)
}

async function exerciseLimits(db) {
  // Hold two live transactions on each server until all six reach this barrier.
  // Each pool permits four native connections, so the tighter limit is Rouga's.
  const ready = Promise.withResolvers()
  const release = Promise.withResolvers()
  let entered = 0
  let released = false
  const timer = setTimeout(() => ready.reject(new Error('Transaction barrier timed out.')), 30000)
  const active = engines.flatMap(engine => {
    const sessions = new Set()
    return [1, 2].map(id => engine.handle.transaction(async tx => {
      const [before] = await tx.sql(`SELECT ${engine.sid} AS sid`)
      assert.ok(Number.isInteger(before.sid) && !sessions.has(before.sid))
      sessions.add(before.sid)
      if (++entered === engines.length * 2) ready.resolve()
      await release.promise
      await engine.insert(tx, id)
      const [after] = await tx.sql(
        `SELECT ${engine.sid} AS sid, payload FROM ${table} WHERE id = ${engine.marker}`, engine.params(id),
      )
      assert.equal(after.sid, before.sid)
      assert.equal(after.payload, engine.payload)
      return id
    }).then(result => assert.equal(result, id)))
  })
  try {
    await Promise.race([ready.promise, Promise.all(active)])
    assert.equal(entered, engines.length * 2)
    const queued = engines.flatMap(({ handle, pool, marker, params, payload, insert }) => {
      const native = handle.withClient(client => {
        assert.ok(released && client === pool, 'Native work escaped the queue or the original pool')
      })
      const transaction = handle.transaction(async tx => {
        assert.ok(released, 'Transaction escaped the queue')
        await insert(tx, 3)
      })
      const args = params(0)
      const query = handle.sql(`SELECT payload FROM ${table} WHERE id = ${marker}`, args)
        .then(rows => {
          assert.ok(released, 'Query escaped the queue')
          assert.equal(rows[0]?.payload, payload)
        })
      if (Array.isArray(args)) args[0] = -1
      else args.id = -1
      return [native, transaction, query]
    })
    const closing = db.closeAll()
    const fresh = engines.map(({ handle, pool }) =>
      handle.connect.then(next => assert.ok(next !== pool, 'Reopen reused a closed pool')))
    setImmediate(() => {
      released = true
      release.resolve()
    })
    await parallel([...active, ...queued, closing, ...fresh])
  } finally {
    clearTimeout(timer)
    release.resolve()
    await Promise.allSettled(active)
  }
}

async function verifyRollback({ handle, insert, payload, duplicate }) {
  const cancel = new Error('Cancel this write')
  await assert.rejects(handle.transaction(async tx => {
    await insert(tx, 4)
    throw cancel
  }), error => error === cancel)

  // A caught primary key violation must still roll back the earlier insert.
  let failure
  await assert.rejects(handle.transaction(async tx => {
    await insert(tx, 5)
    try { await insert(tx, 0) } catch (error) { failure = error }
  }), error => error === failure && error.code === duplicate)
  const rows = await handle.sql(`SELECT id, payload FROM ${table} ORDER BY id`)
  assert.deepEqual(rows.map(row => [row.id, row.payload]), [0, 1, 2, 3].map(id => [id, payload]))
}

async function exerciseBoundedQueues(connections) {
  const db = createRouga({ connections, maxConcurrency: 1, maxQueue: 1, queueTimeoutMs: 80 })
  const ready = Promise.withResolvers()
  const release = Promise.withResolvers()
  let entered = 0
  const active = engines.map(({ name, insert }) => db(name).transaction(async tx => {
    await insert(tx, 6)
    if (++entered === engines.length) ready.resolve()
    await release.promise
    await insert(tx, 7)
  }))
  // Unblock cleanup if a regression leaves queued work waiting indefinitely.
  const guard = setTimeout(release.resolve, 30000)
  try {
    await Promise.race([ready.promise, Promise.all(active)])
    await parallel(engines.flatMap(({ name, insert }) => [
      assert.rejects(insert(db(name), 8), { code: 'ERR_ROUGA_QUEUE_TIMEOUT' }),
      assert.rejects(insert(db(name), 9), { code: 'ERR_ROUGA_QUEUE_FULL' }),
    ]))
    release.resolve()
    await parallel(active)
    await parallel(engines.map(({ name, insert }) => insert(db(name), 10)))
  } finally {
    clearTimeout(guard)
    release.resolve()
    await Promise.allSettled(active)
    await db.closeAll()
  }

  // Read from the original pools after drain. Neither rejected write may run late.
  await parallel(engines.map(async ({ handle, payload }) => {
    const rows = await handle.sql(`SELECT id, payload FROM ${table} WHERE id >= 6 ORDER BY id`)
    assert.deepEqual(rows.map(row => [row.id, row.payload]), [6, 7, 10].map(id => [id, payload]))
  }))
}

let phase = 'local configuration'
try {
  const connections = labConnections()
  const db = createRouga({ connections, maxConcurrency: 2 })
  try {
    for (const engine of engines) engine.handle = db(engine.name)
    phase = 'scratch table setup'
    await parallel(engines.map(setup))
    phase = 'six concurrent transactions, queue, close and reopen'
    await exerciseLimits(db)
    phase = 'callback and SQL rollback'
    await parallel(engines.map(verifyRollback))
    phase = 'queue overflow, timeout and recovery'
    await exerciseBoundedQueues(connections)
    phase = 'cleanup'
  } finally {
    try {
      await parallel(engines.filter(e => e.created).map(e => e.handle.sql(`DROP TABLE ${table}`)))
    } finally {
      await db.closeAll()
    }
  }
  console.log('Passed on all three engines. Six simultaneous sessions, twelve commits and six rollbacks.')
  console.log('Nine queued jobs drained. Three timed out and three were rejected at capacity. No late writes.')
} catch (error) {
  // Driver messages, connection objects and assertion diffs can contain credentials.
  const code = /^[A-Z0-9_]{2,40}$/.test(error?.code) ? ` (${error.code})` : ''
  console.error(`Transaction checks failed during ${phase}${code}. Check the local Compose services.`)
  process.exitCode = 1
}
