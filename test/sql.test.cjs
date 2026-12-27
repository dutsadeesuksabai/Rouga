const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const test = require('node:test')
const { sqlAdapters } = require('../dist/adapters/sql.js')

const load = (expected, driver) => async (specifier) => {
  assert.equal(specifier, expected)
  return driver
}

test('PostgreSQL forwards the URL, binds values, and distinguishes empty rows from DML', async () => {
  const url = 'postgresql://db:5432/app'
  const value = "text with a ' quote"
  const update = { fields: [], rows: [], rowCount: 2 }
  class Pool extends EventEmitter {
    constructor(options) {
      super()
      assert.deepEqual(options, { connectionString: url, max: 4 })
    }
    async query(text, params) {
      if (text.startsWith('UPDATE')) return update
      assert.equal(text, 'SELECT $1 WHERE false')
      assert.deepEqual(params, [value])
      return { rows: [], fields: [{ name: 'col' }] }
    }
    async end() {
      this.ended = true
    }
  }
  const session = await sqlAdapters.postgres({ url, options: { max: 4 } }, load('pg', { Pool }))
  assert.ok(session.client instanceof Pool)
  assert.deepEqual(await session.sql('SELECT $1 WHERE false', [value]), [])
  assert.equal(await session.sql('UPDATE t SET valid = true'), update)
  await assert.rejects(session.sql('SELECT $1', { value }), { code: 'ERR_ROUGA_PARAMS' })
  await session.close()
  assert.equal(session.client.ended, true)
})

for (const [driver, specifier] of [
  ['mysql', 'mysql2/promise'],
  ['mariadb', 'mariadb'],
]) {
  test(driver + ' uses prepared parameters and returns only the native rows or metadata', async () => {
    const rows = [{ id: 7 }]
    const metadata = { affectedRows: 1 }
    const pool = {
      async execute(text, params) {
        assert.equal(text, 'SELECT ? AS id')
        assert.deepEqual(params, [7])
        return driver === 'mysql' ? [rows, []] : rows
      },
      async query(text) {
        assert.equal(text, 'DELETE FROM t')
        return driver === 'mysql' ? [metadata, []] : metadata
      },
      async end() {
        this.ended = true
      },
    }
    const createPool = (options) => {
      assert.deepEqual(options, { host: 'db', user: 'reader', password: '', port: 3307, connectionLimit: 2 })
      return pool
    }
    const config = {
      host: 'db',
      username: 'reader',
      password: '',
      port: 3307,
      options: { connectionLimit: 2 },
    }
    const session = await sqlAdapters[driver](config, load(specifier, { createPool }))
    assert.equal(session.client, pool)
    assert.equal(await session.sql('SELECT ? AS id', [7]), rows)
    assert.equal(await session.sql('DELETE FROM t'), metadata)
    await assert.rejects(session.sql('SELECT ?', { id: 7 }), { code: 'ERR_ROUGA_PARAMS' })
    await session.close()
    assert.equal(pool.ended, true)
  })
}

test('MySQL and MariaDB accept URLs with native pool options', async () => {
  const driver = { createPool: (config) => config }
  const url = 'mysql://u:p%40ss@db:3307/app'
  const mysql = await sqlAdapters.mysql(
    { url, options: { connectionLimit: 4 } },
    load('mysql2/promise', driver),
  )
  assert.deepEqual(mysql.client, { uri: url, connectionLimit: 4 })
  const maria = await sqlAdapters.mariadb(
    {
      url: 'mariadb://u:p%40ss@db:3307/app?ssl=true',
      options: { connectionLimit: 4 },
    },
    load('mariadb', driver),
  )
  assert.deepEqual(maria.client, {
    user: 'u',
    password: 'p@ss',
    host: 'db',
    port: 3307,
    database: 'app',
    ssl: true,
    connectionLimit: 4,
  })
})

class ConnectionPool extends EventEmitter {
  constructor(config) {
    super()
    this.config = config
  }
  async connect() {
    this.connected = true
  }
  async close() {
    this.connected = false
  }
  request() {
    assert.ok(this.connected)
    const bindings = {}
    return {
      input(key, value) {
        bindings[key] = value
      },
      async query(text) {
        return { recordset: [{ text, bindings }] }
      },
    }
  }
}

test('SQL Server uses independent pools, decodes URLs and creates a fresh request per SQL call', async () => {
  const loader = load('mssql', { ConnectionPool })
  const primary = await sqlAdapters.mssql(
    {
      url: 'mssql://user:p%40ss@db:1434/test%20one?encrypt=true&trustServerCertificate=false',
      options: { options: { appName: 'app' }, pool: { max: 4 } },
    },
    loader,
  )
  const secondary = await sqlAdapters.mssql({ host: 'second', username: 'u' }, loader)
  assert.deepEqual(primary.client.config, {
    server: 'db',
    port: 1434,
    user: 'user',
    password: 'p@ss',
    database: 'test one',
    options: { encrypt: true, trustServerCertificate: false, appName: 'app' },
    pool: { max: 4 },
  })
  assert.deepEqual(secondary.client.config, { server: 'second', user: 'u', options: {} })
  const first = primary.sql('SELECT @id', { id: 3 })
  const second = primary.sql('SELECT @key', { key: "A'B" })
  assert.deepEqual(await first, [{ text: 'SELECT @id', bindings: { id: 3 } }])
  assert.deepEqual(await second, [{ text: 'SELECT @key', bindings: { key: "A'B" } }])
  await assert.rejects(primary.sql('SELECT @id', [3]), { code: 'ERR_ROUGA_PARAMS' })
  await primary.close()
  assert.ok(!primary.client.connected && secondary.client.connected)
  await secondary.close()
})

test('SQL Server delegates ADO parsing and releases resources on a failed connection', async () => {
  const url = 'Server=local;Database=app'
  let closed = false
  class FailingPool extends ConnectionPool {
    static parseConnectionString(input) {
      assert.equal(input, url)
      return { server: 'local', database: 'app' }
    }
    async connect() {
      assert.equal(this.config.server, 'local')
      throw new Error('connection failed')
    }
    async close() {
      closed = true
    }
  }
  const loader = load('mssql', { ConnectionPool: FailingPool })
  await assert.rejects(sqlAdapters.mssql({ url }, loader), /connection failed/)
  assert.equal(closed, true)
})

test('malformed URLs fail without including credentials in errors', async () => {
  const urls = Object.keys(sqlAdapters).map((driver) => [driver, driver + '://u:secret@host:invalid'])
  urls.push(['mssql', 'mssql://u:secret@host?encrypt=invalid'])
  for (const [driver, url] of urls) {
    await assert.rejects(
      sqlAdapters[driver]({ url }, async () => ({})),
      (error) => {
        assert.equal(error.code, 'ERR_ROUGA_CONFIG')
        assert.doesNotMatch(error.message, /secret/)
        assert.ok(!('input' in error))
        return true
      },
    )
  }
})

test('Oracle binds and commits individual statements and releases sessions even on errors', async () => {
  let released = 0
  const pool = {
    async getConnection() {
      return {
        async execute(text, params, options) {
          if (text === 'bad') throw new Error('query failed')
          assert.deepEqual(options, { autoCommit: true, outFormat: 4002 })
          assert.deepEqual(params, { id: 42 })
          return { rows: [{ ID: 42 }] }
        },
        async close() {
          released++
        },
      }
    },
    async close() {
      this.closed = true
    },
  }
  const session = await sqlAdapters.oracle(
    {
      url: 'oracle://user:p%40ss@db:1521/APP?retry_count=3',
    },
    load('oracledb', {
      OUT_FORMAT_OBJECT: 4002,
      async createPool(config) {
        assert.deepEqual(config, {
          user: 'user',
          password: 'p@ss',
          connectString: 'db:1521/APP?retry_count=3',
        })
        return pool
      },
    }),
  )
  assert.equal(session.client, pool)
  assert.deepEqual(await session.sql('SELECT :id AS id FROM dual', { id: 42 }), [{ ID: 42 }])
  await assert.rejects(session.sql('bad'), /query failed/)
  assert.equal(released, 2)
  await session.close()
  assert.equal(pool.closed, true)
})
