const test = require('node:test')
const assert = require('node:assert/strict')
const { createRouga } = require('rouga')

test('env route rotates explicit reads only, including concurrent queries and raw client access', async t => {
  const db = createRouga({ file: false, env: {
    ROUGA_MAIN__URL: ':memory:', ROUGA_R1__URL: ':memory:', ROUGA_R2__URL: ':memory:',
    ROUGA_CRM__PRIMARY: 'MAIN', ROUGA_CRM__READ_REPLICAS: 'r1, R2',
  } })
  t.after(() => db.closeAll())
  for (const name of ['MAIN', 'R1', 'R2']) {
    await db(name).write('CREATE TABLE marker (value TEXT)')
    await db(name).write('INSERT INTO marker VALUES (?)', [name])
  }
  const q = 'SELECT value FROM marker'
  const h = db('CRM')
  for (let i = 0; i < 3; i++) {
    const replies = await Promise.all([h.read(q), h.read(q)])
    assert.deepEqual(replies.map(rows => rows[0].value), ['R1', 'R2'])
  }
  assert.equal((await h.sql(q))[0].value, 'MAIN')
  assert.equal(await h.connect, await db('main').connect)
  assert.equal((await h.transaction(tx => tx.sql(q)))[0].value, 'MAIN')
  await h.write('UPDATE marker SET value = ?', ['updated'])
  assert.equal((await h.sql(q))[0].value, 'updated')
  assert.equal((await h.read(q))[0].value, 'R1')
})

test('unavailable replicas are skipped before dispatch and a dispatched failure is never replayed', async t => {
  const calls = []
  const offline = new Set(['r1'])
  const db = createRouga({
    connections: {
      app: { primary: 'w', readReplicas: ['r1', 'r2'] },
      w: 'mock://w', r1: 'mock://r1', r2: 'mock://r2',
    },
    adapters: { mock: ({ url }) => {
      const name = url.slice(7)
      return { client: name, ping: () => !offline.has(name), sql(text) {
        calls.push(name)
        if (text === 'fail') throw Error('connection lost')
        return name
      } }
    } },
  })
  t.after(() => db.closeAll())
  assert.equal(await db('app').read('select'), 'r2')
  await assert.rejects(db('app').read('fail'), /connection lost/)
  offline.add('r2')
  assert.equal(await db('app').read('select'), 'w')
  assert.deepEqual(calls, ['r2', 'r2', 'w'])
})

test('a reader cannot also be an authorized writer on the same route', () => {
  const db = createRouga({ connections: {
    a: ':memory:', b: ':memory:', route: { primary: 'a', failover: ['b'], readReplicas: ['B'] },
  } })
  assert.throws(() => db('route'), { code: 'ERR_ROUGA_CONFIG' })
})
