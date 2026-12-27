const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { cloudAdapters } = require('../dist/adapters/cloud.js')

function driver(expected, exports) {
  return async (specifier) => {
    assert.equal(specifier, expected)
    return exports
  }
}

test('libSQL passes named or positional values separately and keeps write metadata', async (t) => {
  const write = { columns: [], rows: [], rowsAffected: 1 }
  const client = {
    execute: t.mock.fn(({ args }) =>
      Array.isArray(args) ? write : { columns: ['id'], rows: [{ id: args.id }] },
    ),
    close: t.mock.fn(),
  }
  const db = await cloudAdapters.libsql(
    { host: 'data.turso.io', password: 'token', options: { intMode: 'bigint' } },
    driver('@libsql/client', {
      createClient(settings) {
        assert.deepEqual(settings, { url: 'libsql://data.turso.io', authToken: 'token', intMode: 'bigint' })
        return client
      },
    }),
  )
  assert.equal(db.client, client)
  assert.deepEqual(await db.sql('select :id', { id: 1 }), [{ id: 1 }])
  const sql = 'insert into t values (?)'
  assert.equal(await db.sql(sql, ["O'Reilly"]), write)
  assert.deepEqual(client.execute.mock.calls[1].arguments, [{ sql, args: ["O'Reilly"] }])
  await db.close()
  assert.equal(client.close.mock.callCount(), 1)
})

test('Neon uses a dedicated PostgreSQL-compatible pool and positional bindings', async () => {
  const url = 'postgresql://example.invalid/db'
  class Pool extends EventEmitter {
    constructor(settings) {
      super()
      assert.deepEqual(settings, { connectionString: url, max: 3 })
    }
    query(text, args) {
      assert.equal(text, 'select $1')
      return { rows: [{ n: args[0] }] }
    }
    end() {
      this.closed = true
    }
  }
  const db = await cloudAdapters.neon(
    { url, options: { max: 3 } },
    driver('@neondatabase/serverless', { Pool }),
  )
  assert.deepEqual(await db.sql('select $1', [5]), [{ n: 5 }])
  await assert.rejects(db.sql('select $1', { n: 5 }), { code: 'ERR_ROUGA_PARAMS' })
  await db.close()
  assert.equal(db.client.closed, true)
})

test('PlanetScale HTTP v2 rejects values before sending any SQL', async (t) => {
  const url = 'mysql://db.example.org'
  const execute = t.mock.fn(() => ({ fields: [{ name: 'n' }], rows: [{ n: 42 }] }))
  const db = await cloudAdapters.planetscale(
    { url },
    driver('@planetscale/database', {
      connect(settings) {
        assert.equal(settings.url, url)
        return { execute }
      },
    }),
  )
  await assert.rejects(db.sql('select ?', [42]), { code: 'ERR_ROUGA_PARAMS' })
  await assert.rejects(db.sql('select :n', { n: 42 }), { code: 'ERR_ROUGA_PARAMS' })
  assert.equal(execute.mock.callCount(), 0)
  assert.deepEqual(await db.sql('select 42'), [{ n: 42 }])
  assert.deepEqual(execute.mock.calls[0].arguments, ['select 42'])
})

test('ClickHouse builds a secure endpoint and reads JSONEachRow with named parameters', async (t) => {
  const query = 'select {id:UInt32}'
  const close = t.mock.fn()
  const db = await cloudAdapters.clickhouse(
    { host: '::1', port: 8443, username: 'reader', database: 'events' },
    driver('@clickhouse/client', {
      createClient(settings) {
        assert.equal(settings.url, 'https://[::1]:8443')
        assert.equal(settings.database, 'events')
        assert.equal(settings.username, 'reader')
        return {
          query(input) {
            assert.deepEqual(input, { query, query_params: { id: 7 }, format: 'JSONEachRow' })
            return { json: async () => [{ id: 7 }] }
          },
          close,
        }
      },
    }),
  )
  assert.deepEqual(await db.sql(query, { id: 7 }), [{ id: 7 }])
  await assert.rejects(db.sql(query, [7]), { code: 'ERR_ROUGA_PARAMS' })
  await db.close()
  assert.equal(close.mock.callCount(), 1)
})

test('BigQuery preserves project options and both parameter modes', async () => {
  class BigQuery {
    constructor(settings) {
      assert.equal(settings.projectId, 'test-project')
    }
    query({ query, params }) {
      return [[{ query, params }], { metadata: true }]
    }
  }
  const db = await cloudAdapters.bigquery(
    { options: { projectId: 'test-project' } },
    driver('@google-cloud/bigquery', { BigQuery }),
  )
  assert.deepEqual(await db.sql('select @id', { id: 1 }), [{ query: 'select @id', params: { id: 1 } }])
  assert.deepEqual(await db.sql('select ?', [1]), [{ query: 'select ?', params: [1] }])
})

test('MongoDB keeps credentials out of constructed URIs and releases failed clients', async (t) => {
  const close = t.mock.fn()
  class MongoClient {
    constructor(url, options) {
      this.url = url
      this.options = options
    }
    async connect() {
      if (this.options.fail) throw new Error('Connection failed')
    }
    close = close
  }
  const load = driver('mongodb', { MongoClient })
  const db = await cloudAdapters.mongodb(
    {
      host: 'mongo.internal',
      port: 27017,
      username: 'foo',
      password: 'b@r/',
      database: 'catalog',
    },
    load,
  )
  assert.equal(db.sql, undefined)
  assert.equal(db.client.url, 'mongodb://mongo.internal:27017')
  assert.deepEqual(db.client.options, { auth: { username: 'foo', password: 'b@r/' }, dbName: 'catalog' })
  await db.close()
  await assert.rejects(
    cloudAdapters.mongodb({ url: 'mongodb+srv://db', options: { fail: true } }, load),
    /Connection failed/,
  )
  assert.equal(close.mock.callCount(), 2)
})

test('Redis uses a numeric database, merges socket settings and closes open clients', async (t) => {
  const close = t.mock.fn()
  const client = Object.assign(new EventEmitter(), {
    connect() {
      this.isOpen = true
    },
    close,
  })
  const db = await cloudAdapters.redis(
    { host: 'cache.local', port: 6380, database: '0', options: { socket: { tls: true } } },
    driver('redis', {
      createClient(settings) {
        assert.equal(settings.database, 0)
        assert.deepEqual(settings.socket, {
          host: 'cache.local',
          port: 6380,
          tls: true,
          reconnectStrategy: false,
        })
        return client
      },
    }),
  )
  assert.equal(db.sql, undefined)
  assert.equal(client.isOpen, true)
  assert.equal(client.listenerCount('error'), 1)
  await db.close()
  assert.equal(close.mock.callCount(), 1)
})

test('DynamoDB exposes the native client and destroys its request handler', async () => {
  class DynamoDBClient {
    constructor(settings) {
      this.settings = settings
    }
    destroy() {
      this.closed = true
    }
  }
  const url = 'http://localhost:8000'
  const db = await cloudAdapters.dynamodb(
    { url, options: { region: 'us-east-1' } },
    driver('@aws-sdk/client-dynamodb', { DynamoDBClient }),
  )
  assert.equal(db.sql, undefined)
  assert.deepEqual(db.client.settings, { endpoint: url, region: 'us-east-1' })
  await db.close()
  assert.equal(db.client.closed, true)
})

test('Supabase takes the API key out of options and closes auth and realtime resources', async (t) => {
  const client = {
    auth: { stopAutoRefresh: t.mock.fn() },
    getChannels: () => [{}],
    realtime: { connectionState: () => 'closed' },
    removeAllChannels: t.mock.fn(),
  }
  const createClient = t.mock.fn(() => client)
  const url = 'https://example.supabase.co'
  const db = await cloudAdapters.supabase(
    { url, options: { key: 'example', db: { schema: 'tenant' } } },
    driver('@supabase/supabase-js', { createClient }),
  )
  assert.equal(db.sql, undefined)
  assert.deepEqual(createClient.mock.calls[0].arguments, [url, 'example', { db: { schema: 'tenant' } }])
  await db.close()
  assert.equal(client.auth.stopAutoRefresh.mock.callCount(), 1)
  assert.equal(client.removeAllChannels.mock.callCount(), 1)
})

test('Supabase REST-only clients skip Realtime disconnect and externally managed auth', async (t) => {
  const client = {
    getChannels: () => [],
    realtime: { connectionState: () => 'closed' },
    removeAllChannels: t.mock.fn(),
  }
  const db = await cloudAdapters.supabase(
    {
      host: 'example.supabase.co',
      password: 'example',
      options: { accessToken: async () => 'token' },
    },
    driver('@supabase/supabase-js', { createClient: () => client }),
  )
  await db.close()
  assert.equal(client.removeAllChannels.mock.callCount(), 0)
})

test('invalid configuration is rejected before loading dependencies', async () => {
  const load = async () => assert.fail('should not load the driver')
  for (const [driverName, config] of [
    ['libsql', {}],
    ['mongodb', {}],
    ['planetscale', {}],
    ['redis', { database: 'foo' }],
    ['supabase', { url: 'https://example.supabase.co' }],
    ['mongodb', { host: 'mongodb://db' }],
  ]) {
    await assert.rejects(cloudAdapters[driverName](config, load), { code: 'ERR_ROUGA_CONFIG' })
  }
})
