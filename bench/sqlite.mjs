import assert from 'node:assert/strict'
import { createRouga } from 'rouga'

const rouga = createRouga({ connections: { DB: ':memory:' } })
const handle = rouga('DB')
const sqlite = await handle.connect
const sql = 'SELECT ? AS value'
const params = [42]
const methods = {
  // All paths prepare a new statement and materialize one row on the same database.
  direct: () => sqlite.prepare(sql).all(...params),
  withMetadata: () => {
    const statement = sqlite.prepare(sql)
    return statement[statement.columns().length ? 'all' : 'run'](...params)
  },
  cachedHandle: () => handle.sql(sql, params),
  namedLookup: () => rouga('DB').sql(sql, params),
}

async function measure(query, count) {
  let sum = 0
  const start = process.hrtime.bigint()
  for (let i = 0; i < count; i++) sum += (await query())[0].value
  const elapsed = Number(process.hrtime.bigint() - start)
  assert.equal(sum, 42 * count)
  return elapsed / count / 1e3
}

try {
  const order = Object.keys(methods)
  const runs = Object.fromEntries(order.map((key) => [key, []]))
  for (const method of Object.values(methods)) await measure(method, 3000)
  for (let pass = 0; pass < 12; pass++) {
    for (const key of order) runs[key].push(await measure(methods[key], 10000))
    order.push(order.shift())
  }
  console.log(
    process.version,
    process.platform,
    process.arch,
    'in-memory SQLite, 12 × 10,000 queries per method',
  )
  for (const [key, times] of Object.entries(runs)) {
    times.sort((a, b) => a - b)
    console.log(key, ((times[5] + times[6]) / 2).toFixed(3), 'µs per query (median)')
  }
} finally {
  await rouga.closeAll()
}
