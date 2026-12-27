// Exercise shutdown while both named pools have work waiting for a connection.
import assert from 'node:assert/strict'
import { createRouga, loadConfig } from '../../dist/index.js'
import { fileURLToPath } from 'node:url'

const file = fileURLToPath(new URL('../env.rouga', import.meta.url))
const config = loadConfig(file, {}).POSTGRES
if (config?.driver !== 'postgres' || config.host !== '127.0.0.1' || config.database !== 'rouga_bench' ||
    config.username !== 'rouga' || config.url || !config.password) {
  throw new Error('Run npm run db:setup and use the isolated local benchmark database.')
}
const port = Number(process.env.BENCH_PG_PORT ?? config.port)
const names = ['APP', 'BILLING']
const db = createRouga({
  connections: Object.fromEntries(names.map(name => [name, {
    ...config, port, options: { max: 4, connectionTimeoutMillis: 15000 },
  }])),
})

let verified = 0
try {
  for (let cycle = 0; cycle < 12; cycle++) {
    const pools = await Promise.all(names.map(name => db(name).connect))
    assert.ok(pools[0] !== pools[1], 'Each name must have its own pool')
    const calls = names.map(name => Promise.all(Array.from({ length: 100 }, (_, id) =>
      db(name).sql('SELECT $1::int AS id, pg_backend_pid() AS pid', [id]),
    )))
    const closing = db.closeAll()
    const reopens = names.map(name => db(name).connect)
    const [rows, , fresh] = await Promise.all([Promise.all(calls), closing, Promise.all(reopens)])
    const prior = new Set()
    for (const [i, results] of rows.entries()) {
      assert.ok(fresh[i] !== pools[i], 'A reopened handle returned a closed pool')
      assert.equal(pools[i].totalCount, 0)
      const ids = new Set()
      for (const [id, [row]] of results.entries()) {
        assert.equal(row.id, id)
        assert.ok(Number.isInteger(row.pid) && !prior.has(row.pid))
        ids.add(row.pid)
        verified++
      }
      assert.ok(ids.size > 0 && ids.size <= 4)
      for (const pid of ids) prior.add(pid)
    }
  }
  assert.equal(verified, 2400)
  console.log('24 named pools drained successfully. Verified 2,400 queries and fresh pools after reopening.')
} catch (error) {
  // Avoid passing raw driver errors or connection details to CI logs.
  if (error.code === 'ERR_ASSERTION') throw error
  throw new Error('Pool lifecycle check failed. Check the local PostgreSQL service.')
} finally {
  await db.closeAll()
}
