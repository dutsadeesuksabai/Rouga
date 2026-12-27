import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { cpus } from 'node:os'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const { values } = parseArgs({ options: {
  rounds: { type: 'string', default: '6' },
  iterations: { type: 'string', default: '500' },
  warmup: { type: 'string', default: '100' },
  width: { type: 'string', default: '4' },
  pool: { type: 'string' },
  output: { type: 'string' },
} })
const { output, ...counts } = values
const settings = {}
for (const [key, raw] of Object.entries(counts)) {
  const n = Number(raw)
  assert.ok(Number.isSafeInteger(n) && n > 0 && n <= 1_000_000, '--' + key + ' must be an integer from 1 to 1000000')
  settings[key] = n
}
const { iterations, width, rounds, warmup, pool: poolMax = 1 } = settings
assert.ok(poolMax <= 16, '--pool must be 1–16')
assert.ok(width >= 2 && width <= 64 && iterations % width === 0, '--width must be 2–64 and divide --iterations')
assert.ok(rounds <= 100, 'Use at most 100 rounds')

const read = path => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))
const versions = { ...read('./package.json').dependencies, checkout: read('../../package.json').version }
for (const [pkg, pinned] of Object.entries(versions)) {
  const manifest = pkg === 'checkout' ? '../../package.json' : './node_modules/' + pkg + '/package.json'
  assert.equal(read(manifest).version, pinned, 'Run npm ci --prefix bench/orm')
  const require = createRequire(new URL(manifest, import.meta.url))
  assert.equal(require('pg/package.json').version, versions.pg, pkg + ' must use the pinned pg version')
}

const worker = fileURLToPath(new URL('./worker.mjs', import.meta.url))
const names = ['pg', 'checkout', 'published', 'drizzle', 'sequelize', 'typeorm']
const startedAt = new Date().toISOString()
const runs = []
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
  !/^(PG|ROUGA_|NODE_OPTIONS|NODE_COMPILE_CACHE|NODE_PATH|DEBUG)/i.test(key)))
for (let round = 0; round < rounds; round++) {
  // Rotate first and last place. In six rounds every implementation visits every slot.
  const shift = round % names.length
  for (const name of [...names.slice(shift), ...names.slice(0, shift)]) {
    console.error('Round %d/%d · %s', round + 1, rounds, name)
    const child = spawnSync(process.execPath, ['--expose-gc', worker, name, JSON.stringify(settings)], {
      env, encoding: 'utf8', timeout: 180000, windowsHide: true,
    })
    // Don't forward arbitrary driver errors, stack traces or connection details.
    let sample
    try {
      sample = JSON.parse(child.stdout)
    } catch {
      throw new Error(name + ' worker failed or timed out. Check the build and dependencies.')
    }
    if (sample.failed || child.status !== 0) {
      const code = sample.code ? ' (' + sample.code + ')' : ''
      throw new Error(name + ' failed at ' + sample.failed + code + '. Check the local PostgreSQL lab.')
    }
    runs.push({ name, round: round + 1, ...sample })
  }
}

function median(values) {
  const sorted = values.sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

const summary = names.map(name => {
  const samples = runs.filter(run => run.name === name)
  const metric = select => Number(median(samples.map(select)).toFixed(6))
  return {
    name,
    firstQueryMs: metric(s => s.firstQueryMs),
    ...(poolMax > 1 && {
      poolFillMs: metric(s => s.poolFillMs),
      minBatchBackends: Math.min(...samples.map(s => s.batchBackends)),
      singleMs: metric(s => s.singleMs),
      queuedMs: metric(s => s.queuedMs),
    }),
    heapDeltaBytes: metric(s => s.heapDeltaBytes),
    rssDeltaBytes: metric(s => s.rssDeltaBytes),
    singleP50Ms: metric(s => s.single.p50Ms),
    singleP95Ms: metric(s => s.single.p95Ms),
    singleQps: metric(s => s.single.queriesPerSecond),
    batchP50Ms: metric(s => s.queued.p50Ms),
    batchP95Ms: metric(s => s.queued.p95Ms),
    batchQps: metric(s => s.queued.queriesPerSecond),
  }
})

const serverVersions = new Set(runs.filter(r => r.name === 'pg').map(r => r.serverVersionNum))
assert.equal(serverVersions.size, 1, 'PostgreSQL version changed between runs')
const result = {
  startedAt, platform: process.platform, arch: process.arch, cpu: cpus()[0]?.model,
  node: process.version, serverVersionNum: runs.find(r => r.name === 'pg').serverVersionNum,
  versions, settings, poolMax,
  verifiedSelects: runs.length * (1 + warmup + iterations * 2),
  summary, runs,
}
const json = JSON.stringify(result, null, 2) + '\n'
if (output) {
  writeFileSync(output, json)
  console.table(summary)
} else {
  process.stdout.write(json)
}
