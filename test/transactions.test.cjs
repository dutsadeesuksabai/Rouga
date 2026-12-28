const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createRouga } = require('rouga')

const invalidScope = { code: 'ERR_ROUGA_TRANSACTION' }
function sqlite(t) {
  const db = createRouga({ connections: { A: ':memory:', B: ':memory:' }, maxConcurrency: 4 })
  t.after(() => db.closeAll())
  return db
}

test('SQLite commits bound statements and returns the callback result, then expires tx', async t => {
  const a = sqlite(t)('A')
  await a.sql('CREATE TABLE items (id INTEGER PRIMARY KEY)')
  let expired
  const result = await a.transaction(async tx => {
    expired = tx
    assert.deepEqual(Object.keys(tx), ['sql'])
    const args = [1]
    const first = tx.sql('INSERT INTO items VALUES (?)', args)
    args[0] = 2
    const second = tx.sql('INSERT INTO items VALUES (:id)', { id: 2 })
    const read = tx.sql('SELECT sum(id) AS total FROM items')
    const [, , [row]] = await Promise.all([first, second, read])
    // Submitted work is drained even if the callback forgets to await it.
    tx.sql('INSERT INTO items VALUES (3)')
    return row.total
  })
  assert.equal(result, 3)
  await assert.rejects(expired.sql('DELETE FROM items'), invalidScope)
  const rows = await a.sql('SELECT id FROM items ORDER BY id')
  assert.deepEqual(rows.map(r => r.id), [1, 2, 3])
})

test('caught, unawaited and validation failures all prevent a partial commit', async t => {
  const a = sqlite(t)('A')
  await a.sql('CREATE TABLE items (id INTEGER PRIMARY KEY)')
  const add = tx => tx.sql('INSERT INTO items VALUES (1)')
  for (const fail of [
    async tx => { await add(tx).catch(() => {}) },
    tx => { add(tx) },
    async tx => { await tx.sql(' ').catch(() => {}) },
    async tx => { await tx.sql('SELECT ?', 1).catch(() => {}) },
  ]) {
    await assert.rejects(a.transaction(async tx => {
      await add(tx)
      await fail(tx)
    }), { code: /^ERR_(?:SQLITE|ROUGA)/ })
    assert.equal((await a.sql('SELECT count(*) AS n FROM items'))[0].n, 0)
  }
  assert.equal(await a.transaction(() => 7), 7)
})

test('other SQLite callers stay outside the transaction even while close drains the queue', { timeout: 5000 }, async t => {
  const a = sqlite(t)('A')
  await a.sql('CREATE TABLE items (id INTEGER PRIMARY KEY)')
  const ready = Promise.withResolvers()
  const release = Promise.withResolvers()
  const cancel = new Error('cancel')
  const write = a.transaction(async tx => {
    await tx.sql('INSERT INTO items VALUES (1)')
    ready.resolve()
    await release.promise
    throw cancel
  })
  await ready.promise
  const read = a.sql('SELECT count(*) AS n FROM items')
  const insert = a.sql('INSERT INTO items VALUES (2)')
  const closing = a.close()
  release.resolve()
  await assert.rejects(write, error => error === cancel)
  assert.equal((await read)[0].n, 0)
  assert.equal((await insert).changes, 1)
  await closing
})

test('reentry rejects instead of waiting on its own slot, independent handles keep working', { timeout: 5000 }, async t => {
  const db = sqlite(t)
  const a = db('A')
  const other = sqlite(t)
  await a.transaction(async tx => {
    await assert.rejects(db(' a ').sql('SELECT 1'), invalidScope)
    await assert.rejects(a.connect, invalidScope)
    await assert.rejects(a.withClient(() => {}), invalidScope)
    await assert.rejects(a.transaction(() => {}), invalidScope)
    await assert.rejects(a.close(), invalidScope)
    await db('B').transaction(async inner => {
      await assert.rejects(a.sql('SELECT 1'), invalidScope)
      await inner.sql('SELECT 1')
      await tx.sql('SELECT 1')
    })
    await other('A').sql('SELECT 1')
  })
  await a.withClient(() => assert.rejects(a.transaction(() => {}), invalidScope))
  await assert.rejects(a.withClient(() => ({
    then(resolve, reject) { a.sql('SELECT 1').then(resolve, reject) },
  })), invalidScope)
  await a.sql('SELECT 1')
})

test('unsupported built-ins fail without loading drivers and custom sessions must opt in', async t => {
  const db = createRouga({
    connections: { A: 'redis://localhost', B: 'oracle://localhost', C: { driver: 'fake' } },
    adapters: { fake: () => ({ client: {}, sql: () => assert.fail('no fallback to pool queries') }) },
  })
  t.after(() => db.closeAll())
  for (const key of db.names()) {
    await assert.rejects(db(key).transaction(() => assert.fail('unexpected callback')), invalidScope)
  }
  await assert.rejects(db('C').transaction(null), TypeError)
})

test('concurrent submissions use one serial stream and skip later SQL after a failure', async t => {
  const events = []
  const error = new Error('failed')
  const db = createRouga({
    connections: { A: { driver: 'fake' } },
    adapters: { fake: () => ({
      client: {},
      transaction: work => work({
        async sql(text) {
          events.push('start ' + text)
          await new Promise(resolve => setImmediate(resolve))
          events.push('end ' + text)
          if (text === 'two') throw error
        },
      }),
    }) },
  })
  t.after(() => db.closeAll())
  await assert.rejects(db('A').transaction(tx =>
    Promise.allSettled(['one', 'two', 'three'].map(query => tx.sql(query)))
  ), reason => reason === error)
  assert.deepEqual(events, ['start one', 'end one', 'start two', 'end two'])
})
