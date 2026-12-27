import { readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'

const [name, settings] = process.argv.slice(2)
const { warmup, iterations, width, pool: poolMax = 1 } = JSON.parse(settings)
const sqlText = 'SELECT $1::int AS id, pg_backend_pid() AS pid'
const fillText = sqlText + ' FROM pg_sleep(0.025)'
const checkout = new URL('../../dist/index.js', import.meta.url)
const published = new URL('./node_modules/rouga/dist/index.js', import.meta.url)
let stage = 'configuration'
let close
let version
let fillQuery

function localConfig() {
  const env = parseEnv(readFileSync(new URL('../env.rouga', import.meta.url), 'utf8'))
  const host = env.ROUGA_POSTGRES__HOST
  const database = env.ROUGA_POSTGRES__DATABASE
  const user = env.ROUGA_POSTGRES__USERNAME
  const password = env.ROUGA_POSTGRES__PASSWORD
  const port = Number(process.env.BENCH_PG_PORT ?? env.ROUGA_POSTGRES__PORT)
  if (host !== '127.0.0.1' || database !== 'rouga_bench' || user !== 'rouga' || !password ||
      env.ROUGA_POSTGRES__DRIVER !== 'postgres' || !Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error()
  return { host, database, user, password, port }
}

// Include the actual driver and ORM imports, pool initialization, any discovery
// queries and the first bound SELECT in one clock, even for lazy connections.
async function open(config) {
  const { user, ...address } = config
  const options = { max: poolMax, connectionTimeoutMillis: 15000 }
  switch (name) {
    case 'checkout':
    case 'published': {
      const { createRouga } = await import(name === 'checkout' ? checkout : published)
      const db = createRouga({
        connections: { REPORTS: { driver: 'pg', ...address, username: user, options } },
      })
      close = () => db.closeAll()
      if (poolMax > 1) fillQuery = id => db('REPORTS').sql(fillText, [id])
      return id => db('REPORTS').sql(sqlText, [id])
    }
    case 'pg': {
      const { Pool } = await import('pg')
      const pool = new Pool({ ...config, ...options })
      close = () => pool.end()
      version = async () => (await pool.query('SHOW server_version_num')).rows[0].server_version_num
      if (poolMax > 1) fillQuery = id => pool.query(fillText, [id])
      return id => pool.query(sqlText, [id])
    }
    case 'drizzle': {
      const [{ Pool }, { drizzle }, { sql }] = await Promise.all([
        import('pg'), import('drizzle-orm/node-postgres'), import('drizzle-orm'),
      ])
      const pool = new Pool({ ...config, ...options })
      close = () => pool.end()
      const db = drizzle(pool)
      if (poolMax > 1) fillQuery = id => db.execute(sql`SELECT ${id}::int AS id, pg_backend_pid() AS pid FROM pg_sleep(0.025)`)
      return id => db.execute(sql`SELECT ${id}::int AS id, pg_backend_pid() AS pid`)
    }
    case 'sequelize': {
      const { Sequelize, QueryTypes } = await import('sequelize')
      const db = new Sequelize({
        dialect: 'postgres', ...address, username: user, logging: false,
        pool: { max: poolMax, min: 0, acquire: 15000 },
        dialectOptions: { connectionTimeoutMillis: 15000 },
      })
      close = () => db.close()
      if (poolMax > 1) fillQuery = id => db.query(fillText, { bind: [id], type: QueryTypes.SELECT })
      return id => db.query(sqlText, { bind: [id], type: QueryTypes.SELECT })
    }
    case 'typeorm': {
      const { DataSource } = await import('typeorm')
      const db = new DataSource({
        type: 'postgres', ...address, username: user, poolSize: poolMax,
        connectTimeoutMS: 15000, installExtensions: false, logging: false,
      })
      close = () => db.isInitialized && db.destroy()
      await db.initialize()
      if (poolMax > 1) fillQuery = id => db.query(fillText, [id])
      return id => db.query(sqlText, [id])
    }
    default:
      throw new Error()
  }
}

function check(result, id, expected) {
  const rows = result.rows ?? result
  const pid = rows[0]?.pid
  if (rows.length !== 1 || rows[0].id !== id || !Number.isInteger(pid) || pid <= 0 ||
      (expected !== undefined && (expected instanceof Set ? !expected.has(pid) : expected !== pid))) {
    stage = 'row or connection reuse validation'
    throw new Error()
  }
  return pid
}

async function fillPool(initialPid) {
  const seen = new Set([initialPid])
  const start = performance.now()
  // A slow initial handshake may leave the first wave with fewer than N distinct
  // connections. Require N in a single wave and never accept a replacement PID.
  for (let attempt = 1; attempt <= 8; attempt++) {
    const responses = await Promise.allSettled(Array.from({ length: poolMax }, (_, i) => fillQuery(-i - 1)))
    const pids = new Set()
    for (const [i, response] of responses.entries()) {
      if (response.status === 'rejected') throw response.reason
      const pid = check(response.value, -i - 1)
      pids.add(pid)
      seen.add(pid)
    }
    if (seen.size > poolMax) throw new Error()
    if (pids.size === poolMax) {
      return { pids, poolFillMs: performance.now() - start, poolFillQueries: attempt * poolMax }
    }
  }
  throw new Error()
}

function stats(samples, totalMs, queries) {
  samples.sort((a, b) => a - b)
  return {
    p50Ms: samples[Math.ceil(samples.length * 0.5) - 1],
    p95Ms: samples[Math.ceil(samples.length * 0.95) - 1],
    queriesPerSecond: queries * 1000 / totalMs,
  }
}

function afterGC() {
  global.gc()
  return process.memoryUsage()
}

async function run() {
  const config = localConfig()
  stage = 'import and first query'
  const baseline = afterGC()
  const start = performance.now()
  const query = await open(config)
  const first = await query(0)
  const firstQueryMs = performance.now() - start
  const pid = check(first, 0)
  stage = 'warm-up'
  let id = 0
  let expected = pid
  let fill
  if (poolMax > 1) {
    id++
    check(await query(id), id, pid)
    stage = 'pool fill and PID validation'
    fill = await fillPool(pid)
    expected = fill.pids
    stage = 'warm-up'
  }
  while (id < warmup) {
    id++
    check(await query(id), id, expected)
  }

  // Collect before allocating the timing arrays and outside either timer.
  const warm = afterGC()
  const heapDeltaBytes = warm.heapUsed - baseline.heapUsed
  const rssDeltaBytes = warm.rss - baseline.rss
  const single = new Float64Array(iterations)
  const queued = new Float64Array(iterations / width)

  stage = 'single query'
  const singleStart = performance.now()
  for (let i = 0; i < single.length; i++) {
    const begin = performance.now()
    const result = await query(++id)
    single[i] = performance.now() - begin
    check(result, id, expected)
  }
  const singleMs = performance.now() - singleStart

  // Batches wider than the pool also exercise its queue.
  stage = 'queued queries'
  const batchPids = poolMax > 1 ? new Set() : undefined
  const queuedStart = performance.now()
  for (let i = 0; i < queued.length; i++) {
    const begin = performance.now()
    const requests = []
    for (let j = 0; j < width; j++) requests.push(query(++id))
    const batch = await Promise.all(requests)
    queued[i] = performance.now() - begin
    for (let j = 0; j < width; j++) {
      const backend = check(batch[j], id - width + 1 + j, expected)
      batchPids?.add(backend)
    }
  }
  const queuedMs = performance.now() - queuedStart
  return {
    firstQueryMs, heapDeltaBytes, rssDeltaBytes,
    ...(fill && {
      poolFillMs: fill.poolFillMs, poolFillQueries: fill.poolFillQueries,
      batchBackends: batchPids.size, singleMs, queuedMs,
    }),
    single: stats(single, singleMs, iterations),
    queued: stats(queued, queuedMs, iterations),
  }
}

try {
  const data = await run()
  if (version) {
    stage = 'server version'
    data.serverVersionNum = Number(await version())
    if (!Number.isSafeInteger(data.serverVersionNum)) throw new Error()
  }
  stage = 'close'
  await close()
  console.log(JSON.stringify(data))
} catch (error) {
  // Driver messages and stack traces may contain credentials.
  const code = /^[A-Z0-9_]{2,40}$/.test(error?.code) ? error.code : undefined
  if (stage !== 'close') {
    try { await close?.() } catch {}
  }
  console.log(JSON.stringify({ failed: stage, code }))
  process.exitCode = 1
}
