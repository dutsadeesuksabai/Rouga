import { randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { cpus } from 'node:os'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { createRouga } from 'rouga'

const require = createRequire(import.meta.url)
const { values: { summary: summaryPath } } = parseArgs({ options: { summary: { type: 'string' } } })
const file = fileURLToPath(new URL('./env.rouga', import.meta.url))
const env = process.env.BENCH_PG_PORT ? { ROUGA_POSTGRES__PORT: process.env.BENCH_PG_PORT } : {}
const db = createRouga({ file, env })
const table = 'rouga_bench_' + randomUUID().replaceAll('-', '')
const rowCount = 32
const engines = [
  {
    name: 'MSSQL',
    driver: 'mssql',
    versionSql: "SELECT CAST(SERVERPROPERTY('ProductVersion') AS varchar(128)) AS server_version",
    marker: '@id',
    async direct(pool, text, params) {
      return (await pool.request().input('id', params.id).query(text)).recordset
    },
  },
  {
    name: 'MYSQL',
    driver: 'mysql2',
    versionSql: 'SELECT VERSION() AS server_version',
    marker: '?',
    async direct(pool, text, params) {
      return (await pool.execute(text, params))[0]
    },
  },
  {
    name: 'POSTGRES',
    driver: 'pg',
    versionSql: 'SHOW server_version',
    marker: '$1',
    async direct(pool, text, params) {
      return (await pool.query(text, params)).rows
    },
  },
]
const keys = [...engines.map((engine) => engine.name), 'batch']
const paths = ['direct', 'rouga']

class BenchmarkError extends Error {}

function setting(key, fallback) {
  const value = Number(process.env[key] ?? fallback)
  if (!Number.isSafeInteger(value) || value < 1)
    throw new BenchmarkError(`${key} must be a positive integer.`)
  return value
}

// Raw driver errors may include a connection string or credentials.
function failure(stage, error) {
  if (error instanceof BenchmarkError) return error
  const code = /^[A-Z0-9_]{2,40}$/.test(error?.code) ? ` (${error.code})` : ''
  return new BenchmarkError(
    `${stage} failed${code}. Check the drivers, bench/env.rouga and container health.`,
  )
}

// Let every in-flight operation settle before attempting cleanup on failure.
async function parallel(jobs) {
  try {
    return await Promise.all(jobs)
  } catch (error) {
    await Promise.allSettled(jobs)
    throw error
  }
}

async function connect(engine, index) {
  const { name, driver, versionSql, marker } = engine
  try {
    if (db(name).driver !== name.toLowerCase()) throw new BenchmarkError(`Wrong driver for ${name}.`)
    const driverVersion = require(`${driver}/package.json`).version
    engine.pool = await db(name).connect
    const [row] = await db(name).sql(versionSql)
    const version = row?.server_version
    if (!/^\d+\.\d+/.test(version) || /mariadb/i.test(version)) {
      throw new BenchmarkError(`Unexpected ${name} server version.`)
    }
    engine.offset = (index + 1) * 1000
    engine.text = `SELECT id, payload FROM ${table} WHERE id = ${marker}`
    return [name, { driver, driverVersion, serverVersion: version }]
  } catch (error) {
    throw failure(`${name} connection or version check`, error)
  }
}

async function seed(engine) {
  const { name, offset } = engine
  try {
    // Only the random identifier and generated integer fixtures are interpolated.
    await db(name).sql(`CREATE TABLE ${table} (id INT NOT NULL PRIMARY KEY, payload INT NOT NULL)`)
    engine.created = true
    const values = Array.from({ length: rowCount }, (_, id) => `(${id}, ${offset + id})`)
    await db(name).sql(`INSERT INTO ${table} (id, payload) VALUES ${values.join(', ')}`)
  } catch (error) {
    throw failure(`${name} scratch table setup`, error)
  }
}

async function cleanup() {
  const drops = engines
    .filter((e) => e.created)
    .map(async ({ name }) => {
      try {
        await db(name).sql(`DROP TABLE ${table}`)
      } catch (error) {
        throw failure(`${name} cleanup of ${table}`, error)
      }
    })
  const results = await Promise.allSettled(drops)
  await db.closeAll()
  const failed = results.find((result) => result.status === 'rejected')
  if (failed) throw failed.reason
}

async function lookup(engine, path, id) {
  const { name, text, pool, direct } = engine
  const params = name === 'MSSQL' ? { id } : [id]
  try {
    const start = performance.now()
    const rows = path === 'direct' ? await direct(pool, text, params) : await db(name).sql(text, params)
    return { rows, engine, ms: performance.now() - start }
  } catch (error) {
    throw failure(`${name} ${path} query`, error)
  }
}

async function measure(path, iterations) {
  const samples = Object.fromEntries(keys.map((key) => [key, []]))
  const order = engines.slice()
  for (let i = 0; i < iterations; i++) {
    const id = (i * 17 + 3) % rowCount
    const start = performance.now()
    const results = await parallel(order.map((engine) => lookup(engine, path, id)))
    samples.batch.push(performance.now() - start)
    for (const { engine, rows, ms } of results) {
      if (rows?.length !== 1 || rows[0].id !== id || rows[0].payload !== engine.offset + id) {
        throw new BenchmarkError(`${engine.name} ${path} returned an incorrect row for id ${id}.`)
      }
      samples[engine.name].push(ms)
    }
    // Rotate dispatch order identically for both paths.
    order.push(order.shift())
  }
  return samples
}

function stats(samples, width) {
  const sorted = samples.slice().sort((a, b) => a - b)
  const n = sorted.length
  const totalMs = samples.reduce((a, b) => a + b, 0)
  return {
    medianMs: (sorted[Math.floor((n - 1) / 2)] + sorted[Math.floor(n / 2)]) / 2,
    p95Ms: sorted[Math.ceil(n * 0.95) - 1],
    // Only the batch includes the time waiting for the slowest of all three queries.
    ...(width > 1 && { queriesPerSecond: (n * width * 1000) / totalMs }),
    totalMs,
    queries: n * width,
  }
}

function summarize(rounds) {
  return Object.fromEntries(
    keys.map((key) => {
      const [direct, rouga] = paths.map((path) =>
        stats(
          rounds.flatMap((round) => round[path][key]),
          key === 'batch' ? engines.length : 1,
        ),
      )
      const pairedMedianDeltasMs = rounds.map((round) =>
        stats(round.rouga[key], 1).medianMs - stats(round.direct[key], 1).medianMs,
      )
      const delta = {
        medianMs: rouga.medianMs - direct.medianMs,
        medianPercent: 100 * (rouga.medianMs / direct.medianMs - 1),
        p95Percent: 100 * (rouga.p95Ms / direct.p95Ms - 1),
        ...(key === 'batch' && {
          throughputPercent: 100 * (rouga.queriesPerSecond / direct.queriesPerSecond - 1),
        }),
        pairedMedianDeltasMs,
      }
      return [key, { direct, rouga, delta }]
    }),
  )
}

async function run() {
  const config = {
    rounds: setting('BENCH_ROUNDS', 12),
    iterations: setting('BENCH_ITERATIONS', 250),
    warmup: setting('BENCH_WARMUP', 100),
    rowCount,
    concurrency: engines.length,
  }
  if (config.rounds % 2) throw new BenchmarkError('BENCH_ROUNDS must be even to balance execution order.')
  const rounds = []
  let versions
  try {
    versions = Object.fromEntries(await parallel(engines.map(connect)))
    console.table(versions)
    await parallel(engines.map(seed))
    for (const path of paths) await measure(path, config.warmup)
    for (let i = 0; i < config.rounds; i++) {
      const order = i % 2 ? paths.slice().reverse() : paths.slice()
      const round = { order }
      for (const path of order) round[path] = await measure(path, config.iterations)
      rounds.push(round)
      console.log(`Round ${i + 1}/${config.rounds} complete`)
    }
  } finally {
    await cleanup()
  }
  const summary = summarize(rounds)
  const report = {
    generatedAt: new Date().toISOString(),
    runtime: {
      rouga: require('../package.json').version,
      node: process.version,
      platform: process.platform,
      arch: process.arch,
      cpu: cpus()[0]?.model,
    },
    config,
    versions,
    methodology: {
      workload: 'Indexed point lookup by bound id on a seeded table. One concurrent query per database.',
      sequence: 'Each path uses (iteration * 17 + 3) modulo rowCount and rotates engine dispatch order.',
      timing:
        'Milliseconds. Per-engine active request time and Promise.all batch wall time, excluding validation.',
      throughput: 'All three queries per batch divided by total measured batch wall time.',
      statistics:
        'All measured samples pooled by path. Nearest-rank p95. Deltas are Rouga relative to direct.',
    },
    summary,
    rounds: summaryPath ? undefined : rounds,
  }
  await mkdir(new URL('./results/', import.meta.url), { recursive: true })
  await writeFile(
    summaryPath || new URL('./results/databases.json', import.meta.url),
    JSON.stringify(report, null, 2) + '\n',
  )
  console.table(
    keys.flatMap((key) =>
      paths.map((path) => {
        const { medianMs, p95Ms, queriesPerSecond } = summary[key][path]
        return {
          key,
          path,
          medianMs: medianMs.toFixed(3),
          p95Ms: p95Ms.toFixed(3),
          queriesPerSecond: queriesPerSecond?.toFixed(1) ?? '',
          medianDeltaPct: path === 'rouga' ? summary[key].delta.medianPercent.toFixed(2) : '',
        }
      }),
    ),
  )
  console.log('Report saved to', summaryPath || 'bench/results/databases.json')
}

try {
  await run()
} catch (error) {
  console.error(failure('Benchmark', error).message)
  process.exitCode = 1
}
