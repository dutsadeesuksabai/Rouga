const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const test = require('node:test')
const { sqlAdapters } = require('../dist/adapters/sql.js')
const { cloudAdapters } = require('../dist/adapters/cloud.js')

test('Oracle probes borrow a connection and release it even when ping rejects', async t => {
  const close = t.mock.fn()
  const ping = t.mock.fn()
  const pool = { getConnection: t.mock.fn(() => ({ ping, close })) }
  const session = await sqlAdapters.oracle({}, async () => ({ createPool: () => pool }))
  await session.ping()
  ping.mock.mockImplementation(async () => { throw new Error('offline') })
  await assert.rejects(session.ping(), /offline/)
  assert.equal(pool.getConnection.mock.callCount(), 2)
  assert.equal(close.mock.callCount(), 2)
})

test('MongoDB and Redis check the live client, without writing data', async t => {
  const command = t.mock.fn(async () => ({ ok: 1 }))
  class MongoClient {
    connect() {}
    db() { return { command } }
  }
  const mongo = await cloudAdapters.mongodb({ host: 'mongo.test' }, async () => ({ MongoClient }))
  assert.equal(command.mock.callCount(), 0)
  await mongo.ping()
  assert.deepEqual(command.mock.calls[0].arguments, [{ ping: 1 }])

  const ping = t.mock.fn(async () => 'PONG')
  const redis = await cloudAdapters.redis({}, async () => ({
    createClient: () => Object.assign(new EventEmitter(), { connect() {}, ping }),
  }))
  assert.equal(ping.mock.callCount(), 0)
  await redis.ping()
  assert.deepEqual(ping.mock.calls[0].arguments, [])
})

test('DynamoDB limits opt-in probes to metadata on the named table', async () => {
  let status = 'ACTIVE'
  class DescribeTableCommand {
    constructor(input) { this.input = input }
  }
  class DynamoDBClient {
    constructor(settings) {
      assert.deepEqual(settings, { endpoint: undefined, region: 'us-east-1' })
    }
    async send(command) {
      assert.ok(command instanceof DescribeTableCommand)
      assert.deepEqual(command.input, { TableName: 'probe' })
      return { Table: { TableStatus: status } }
    }
  }
  const load = async () => ({ DynamoDBClient, DescribeTableCommand })
  const config = { options: { region: 'us-east-1' } }
  assert.equal((await cloudAdapters.dynamodb(config, load)).ping, undefined)
  config.options.healthTable = 'probe'
  const session = await cloudAdapters.dynamodb(config, load)
  assert.equal(await session.ping(), true)
  status = 'UPDATING'
  assert.equal(await session.ping(), true)
  status = 'CREATING'
  assert.equal(await session.ping(), false)
})

test('Supabase uses a bounded HEAD request only on an explicitly selected table', async () => {
  let error = null
  const client = {
    from(table) { assert.equal(table, 'probe'); return this },
    select(fields, options) {
      assert.equal(fields, '*')
      assert.deepEqual(options, { head: true })
      return this
    },
    async limit(count) { assert.equal(count, 1); return { error } },
  }
  const load = async () => ({
    createClient(url, key, options) {
      assert.deepEqual(options, { db: { schema: 'inventory' } })
      return client
    },
  })
  const config = { host: 'db.test', password: 'example', options: { db: { schema: 'inventory' } } }
  assert.equal((await cloudAdapters.supabase(config, load)).ping, undefined)
  config.options.healthTable = 'probe'
  const session = await cloudAdapters.supabase(config, load)
  assert.equal(await session.ping(), true)
  error = { message: 'permission denied' }
  assert.equal(await session.ping(), false)
})

test('invalid probe names fail before loading a client', async () => {
  for (const adapter of [cloudAdapters.dynamodb, cloudAdapters.supabase]) {
    for (const healthTable of [null, ' ', '../settings', '?query', '%2f', '..', 42]) {
      await assert.rejects(adapter({ options: { healthTable } }, () => assert.fail('unexpected client')), {
        code: 'ERR_ROUGA_CONFIG',
      })
    }
  }
})

test('PostgreSQL and Neon read public pool counters on demand', async () => {
  class Pool extends EventEmitter {
    totalCount = 4
    idleCount = 0
    waitingCount = 1
  }
  for (const adapter of [sqlAdapters.postgres, cloudAdapters.neon]) {
    const session = await adapter({}, async () => ({ Pool }))
    const first = session.poolStats()
    session.client.idleCount = 3
    session.client.waitingCount = 0
    assert.deepEqual(session.poolStats(), { total: 4, idle: 3, busy: 1, waiting: 0 })
    assert.deepEqual(first, { total: 4, idle: 0, busy: 4, waiting: 1 })
  }
})

test('SQL Server uses native borrowed and pending counters even while connections are starting', async () => {
  class ConnectionPool extends EventEmitter {
    size = 5
    available = 1
    borrowed = 2
    pending = 3
    connect() {}
  }
  const session = await sqlAdapters.mssql({}, async () => ({ ConnectionPool }))
  assert.deepEqual(session.poolStats(), { total: 5, idle: 1, busy: 2, waiting: 3 })
})

test('MariaDB exposes counters without relying on private mysql2 pool state', async () => {
  const pool = {
    totalConnections: () => 3,
    idleConnections: () => 0,
    activeConnections: () => 3,
    taskQueueSize: () => 1,
  }
  const maria = await sqlAdapters.mariadb({}, async () => ({ createPool: () => pool }))
  assert.deepEqual(maria.poolStats(), { total: 3, idle: 0, busy: 3, waiting: 1 })
  const mysql = await sqlAdapters.mysql({}, async () => ({ createPool: () => ({}) }))
  assert.equal(mysql.poolStats, undefined)
})

test('Oracle reports open and borrowed connections without inventing a waiting count', async () => {
  const pool = { connectionsOpen: 7, connectionsInUse: 2 }
  const session = await sqlAdapters.oracle({}, async () => ({ createPool: () => pool }))
  assert.deepEqual(session.poolStats(), { total: 7, idle: 5, busy: 2 })
})
