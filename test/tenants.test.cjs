const assert = require('node:assert/strict')
const test = require('node:test')
const { createRouga } = require('rouga')

test('tenants only match explicit IDs, never a guessed connection or a prototype property', () => {
  const tenants = { customer: ' main ', CUSTOMER: 'report' }
  const db = createRouga({ tenants, connections: { main: ':memory:', report: ':memory:' } })
  tenants.customer = 'report'
  assert.equal(db.tenant('customer'), db('MAIN'))
  assert.equal(db.tenant('CUSTOMER'), db('REPORT'))
  for (const id of ['customer ', ' customer', 'Main', 'MAIN', 'unknown-secret', 'constructor',
    '__proto__', 'toString', '', null, 42, { toString: () => 'customer' }]) {
    assert.throws(() => db.tenant(id), err => err.code === 'ERR_ROUGA_TENANT' && !err.message.includes('secret'))
  }
  assert.equal(db.stats().MAIN.state, 'idle')
})

test('tenants can reference physical databases and routes in env.rouga', () => {
  const db = createRouga({ file: false, env: {
    ROUGA_MAIN__URL: ':memory:',
    ROUGA_MAIN__TENANTS: 'company_001, company_002',
    ROUGA_CRM__PRIMARY: 'MAIN',
    ROUGA_CRM__TENANTS: 'company_003',
  } })
  assert.equal(db.tenant('company_001'), db.tenant('company_002'))
  assert.equal(db.tenant('company_003'), db('CRM'))
  assert.notEqual(db.tenant('company_002'), db.tenant('company_003'))
})

test('invalid or ambiguous assignments fail before starting any driver', () => {
  const first = { url: ':memory:', tenants: ['a'] }
  for (const options of [
    { tenants: { a: 'missing' } },
    { tenants: { ' ': 'first' } },
    { tenants: ['first'] },
    { connections: { first, second: first } },
    { connections: { first }, tenants: { a: 'first' } },
    { connections: { first: { ...first, tenants: ['a', 'a'] } } },
    { connections: { first: { ...first, tenants: [' a'] } } },
    { connections: { first: { ...first, tenants: 'a' } } },
    { file: false, env: { ROUGA_MAIN__URL: ':memory:', ROUGA_MAIN__TENANTS: 'a,,b' } },
  ]) {
    assert.throws(() => createRouga(options).names(), { code: 'ERR_ROUGA_CONFIG' })
  }
})

test('concurrent tenants keep identical primary keys and rollback outcomes isolated', async t => {
  const db = createRouga({ tenants: { acme: 'CRM', beta: 'B' },
    connections: { A: ':memory:', B: ':memory:', CRM: { primary: 'A' } } })
  t.after(() => db.closeAll())
  const customers = ['acme', 'beta']
  await Promise.all(customers.map(id => db.tenant(id).write('CREATE TABLE contacts (id INTEGER PRIMARY KEY, owner TEXT)')))
  await Promise.all(Array.from({ length: 80 }, async (_, i) => {
    const id = customers[i % 2]
    const job = db.tenant(id).transaction(async tx => {
      await tx.sql('INSERT INTO contacts VALUES (?, ?)', [Math.floor(i / 2), id])
      if (i % 5 === 0) throw new Error('rollback')
    })
    if (i % 5 === 0) await assert.rejects(job, /rollback/)
    else await job
  }))
  for (const id of customers) {
    const data = await db.tenant(id).read('SELECT id, owner FROM contacts ORDER BY id')
    const expected = Array.from({ length: 40 }, (_, n) => n).filter(n => (2*n + customers.indexOf(id)) % 5)
    assert.deepEqual(data.map(row => row.id), expected)
    assert.ok(data.every(row => row.owner === id))
  }
  await db.closeAll()
  assert.equal(db.tenant('acme'), db('CRM'))
  assert.equal((await db.tenant('beta').sql('SELECT 1 AS n'))[0].n, 1)
})
