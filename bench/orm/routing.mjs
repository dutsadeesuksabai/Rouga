// Separate router work from database/network latency. This is not a SQL throughput benchmark.
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { createRouga as checkout } from '../../dist/index.js'
import { createRouga as published } from 'rouga'

const rounds = 12
const iterations = 100_000
const client = Object.freeze({ id: 42 })
const adapter = () => ({ client, sql: (_, args) => Promise.resolve(args[0]) })
const options = { adapters: { fixture: adapter }, connections: { DB: 'fixture://local' } }
const databases = { published: published(options), checkout: checkout(options) }
const ops = {
  connect: (db) => db('DB').connect,
  sql: (db) => db('DB').sql('SELECT $1', [client]),
}

async function sample(db, op, count) {
  const start = process.hrtime.bigint()
  for (let n = 0; n < count; n++) {
    if (await op(db) !== client) throw new Error('Unexpected routing result')
  }
  return Number(process.hrtime.bigint() - start) / count
}

const result = { node: process.version, platform: process.platform, arch: process.arch, rounds, iterations, operations: {} }
try {
  for (const [key, op] of Object.entries(ops)) {
    const order = Object.keys(databases)
    const times = { published: [], checkout: [] }
    for (const name of order) {
      assert.equal(await databases[name]('DB').connect, client)
      await sample(databases[name], op, 20000)
    }
    for (let n = 0; n < rounds; n++) {
      for (const name of order) times[name].push(await sample(databases[name], op, iterations))
      order.reverse()
    }
    const metrics = result.operations[key] = {}
    for (const [name, ns] of Object.entries(times)) {
      const sorted = ns.toSorted((a, b) => a - b)
      const medianNs = (sorted[rounds / 2 - 1] + sorted[rounds / 2]) / 2
      metrics[name] = { medianNs, ns }
      console.log(key, name, medianNs.toFixed(2), 'ns/call')
    }
  }
  if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify(result, null, 2) + '\n')
} finally {
  await Promise.all(Object.values(databases).map(db => db.closeAll()))
}
