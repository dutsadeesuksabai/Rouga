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
