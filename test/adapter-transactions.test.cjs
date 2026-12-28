const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const test = require('node:test')
const { openPostgres, sqlAdapters } = require('../dist/adapters/sql.js')

function postgres(connect, specifier = 'pg') {
  class Pool extends EventEmitter {
    connect = connect
  }
  return openPostgres({}, async (key) => {
    assert.equal(key, specifier)
    return { Pool }
  }, specifier)
}

for (const driver of ['pg', '@neondatabase/serverless']) {
  test(driver + ' pins independent clients and preserves SELECT and DML results', async () => {
    const clients = []
    const update = { fields: [], rowCount: 1 }
    const session = await postgres(async () => {
      const id = clients.length
      const log = []
      const client = Object.assign(new EventEmitter(), {
        log,
        async query(text, values) {
          log.push(text)
          if (text === 'UPDATE t') return update
          if (text === 'SELECT $1') return { rows: [{ id, value: values[0] }] }
        },
        release(discard) { log.push(discard) },
      })
      clients.push(client)
      return client
    }, driver)
    const results = await Promise.all([4, 7].map((value) => session.transaction(async (tx) => {
      assert.deepEqual(Object.keys(tx), ['sql'])
      assert.equal(await tx.sql('UPDATE t'), update)
      return tx.sql('SELECT $1', [value])
    })))
    assert.deepEqual(results, [[{ id: 0, value: 4 }], [{ id: 1, value: 7 }]])
    for (const client of clients) {
      assert.deepEqual(client.log, ['BEGIN', 'UPDATE t', 'SELECT $1', 'COMMIT', false])
      assert.equal(client.listenerCount('error'), 0)
    }
  })
}

test('pg discards failed connections, reports an implicit rollback and never retries COMMIT', async () => {
  const failure = new Error('failed')
  for (const [stage, expected] of [
    ['BEGIN', ['BEGIN', true]],
    ['work', ['BEGIN', 'ROLLBACK', false]],
    ['socket', ['BEGIN', 'ROLLBACK', true]],
    ['COMMIT', ['BEGIN', 'COMMIT', true]],
    ['implicit', ['BEGIN', 'COMMIT', false]],
  ]) {
    const calls = []
    const client = Object.assign(new EventEmitter(), {
      async query(text) {
        calls.push(text)
        if (stage === text) throw failure
        if (text === 'COMMIT') return { command: 'ROLLBACK' }
      },
      release(discard) { calls.push(discard) },
    })
    const session = await postgres(async () => client)
    await assert.rejects(session.transaction(async () => {
      if (stage === 'work') throw failure
      if (stage === 'socket') client.emit('error', failure)
    }), stage === 'implicit' ? { code: 'ERR_ROUGA_TRANSACTION' } : failure)
    assert.deepEqual(calls, expected)
    assert.equal(client.listenerCount('error'), 0)
  }
})

for (const driver of ['mysql', 'mariadb']) {
  test(driver + ' uses one connection, releasing on success and destroying on failed rollback', async () => {
    const calls = []
    const wrap = (result) => driver === 'mysql' ? [result, []] : result
    const original = new Error('callback failed')
    const rollback = new Error('rollback failed')
    const pool = {
      async getConnection() {
        calls.push('checkout')
        return Object.assign(new EventEmitter(), {
          async beginTransaction() { calls.push('begin') },
          async execute(text, params) { calls.push([text, params]); return wrap([{ n: 7 }]) },
          async query(text) { calls.push(text); return wrap({ affectedRows: 1 }) },
          async commit() { calls.push('commit') },
          async rollback() { calls.push('rollback'); throw rollback },
          release() { calls.push('release') },
          destroy() { calls.push('destroy') },
        })
      },
    }
    const session = await sqlAdapters[driver]({}, async () => ({ createPool: () => pool }))
    await session.transaction(async (tx) => {
      assert.deepEqual(await tx.sql('SELECT ?', [7]), [{ n: 7 }])
      assert.deepEqual(await tx.sql('DELETE FROM t'), { affectedRows: 1 })
    })
    assert.deepEqual(calls, ['checkout', 'begin', ['SELECT ?', [7]], 'DELETE FROM t', 'commit', 'release'])
    calls.length = 0
    await assert.rejects(session.transaction(async () => { throw original }), {
      name: 'AggregateError', errors: [original, rollback],
    })
    assert.deepEqual(calls, ['checkout', 'begin', 'rollback', 'destroy'])
  })
}

test('mssql binds fresh transaction requests and avoids double rollback on server abort', async () => {
  const calls = []
  let native
  class ConnectionPool extends EventEmitter {
    async connect() {}
    transaction() {
      native = Object.assign(new EventEmitter(), {
        async begin() { calls.push('begin') },
        async commit() { calls.push('commit') },
        async rollback() { calls.push('rollback') },
        request() {
          calls.push('request')
          return {
            input(key, value) { calls.push([key, value]) },
            async query(text) { calls.push(text); return { recordset: [{ n: 1 }] } },
          }
        },
      })
      return native
    }
  }
  const session = await sqlAdapters.mssql({}, async () => ({ ConnectionPool }))
  await session.transaction(async (tx) => {
    assert.deepEqual(await tx.sql('SELECT @n', { n: 1 }), [{ n: 1 }])
    await tx.sql('SELECT 2')
  })
  assert.deepEqual(calls, ['begin', 'request', ['n', 1], 'SELECT @n', 'request', 'SELECT 2', 'commit'])
  calls.length = 0
  await assert.rejects(session.transaction(async () => { throw new Error('failed') }), /failed/)
  await assert.rejects(session.transaction(async () => {
    native.emit('rollback', true)
  }), { code: 'ERR_ROUGA_TRANSACTION' })
  assert.deepEqual(calls, ['begin', 'rollback', 'begin'])
  assert.equal(native.listenerCount('rollback'), 0)
})
