'use strict'
const os = require('node:os')
const assert = require('node:assert/strict')
const names = ['DTBSQL01', 'EAST_APP', 'NEON_LOG', 'BILLING1', 'ORDERS_2', 'CACHE_01', 'REPORTS1', 'ANALYTIC']
const { createRouga } = require('rouga')
const rouga = createRouga({ connections: Object.fromEntries(names.map((name) => [name, ':memory:'])) })
const handles = [undefined, ...names.map((name) => rouga(name))]
const c = require('./c.node')
const rust = require('./rust.node')
const fn = { rouga, cNodeApi: (key) => handles[c(key)], rustNodeApi: (key) => handles[rust(key)] }
const methods = Object.keys(fn)
for (const method of methods) {
  for (const name of names) assert.equal(fn[method](name), rouga(name))
}

function measure(lookup, n) {
  let sum = 0
  const start = process.hrtime.bigint()
  for (let i = 0; i < n; i++) sum += lookup(names[i & 7]) === handles[(i & 7) + 1]
  const elapsed = Number(process.hrtime.bigint() - start)
  assert.equal(sum, n)
  return elapsed / n
}

const rounds = 12,
  n = 2000000
const runs = { rouga: [], cNodeApi: [], rustNodeApi: [] }
for (let pass = 0; pass < 4; pass++) {
  for (const method of methods) measure(fn[method], 300000)
}
for (let pass = 0; pass < rounds; pass++) {
  const offset = pass % 3
  const order = methods.slice(offset).concat(methods.slice(0, offset))
  if (pass % 2 === 1) order.reverse()
  for (const method of order) runs[method].push(measure(fn[method], n))
}
const info = {
  node: process.version,
  platform: process.platform,
  arch: process.arch,
  cpu: os.cpus()[0].model,
  n,
  rounds,
  names,
}
const nsPerLookup = Object.fromEntries(
  methods.map((method) => {
    const times = runs[method].slice().sort((a, b) => a - b)
    return [
      method,
      { min: times[0], median: (times[rounds / 2 - 1] + times[rounds / 2]) / 2, max: times[rounds - 1] },
    ]
  }),
)
console.log(JSON.stringify({ info, nsPerLookup, runs }, null, 2))
