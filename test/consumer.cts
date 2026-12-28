import rouga = require('rouga')
import { createRouga, type ConnectionConfig, type RougaError } from 'rouga'

const queue: rouga.QueueOptions = { maxQueue: 0 }
const config: ConnectionConfig = { driver: 'sqlite', database: ':memory:', ...queue }
const db: rouga.Rouga = createRouga({ connections: { test: config } })
const pinned: Promise<number> = db('test').transaction((tx: rouga.Transaction) => 42)
// @ts-expect-error A callback must be provided.
db('test').transaction()
const version: Promise<number> = db<{ version: number }>('test').withClient(pool => pool.version)
const rows: Promise<{ n: number }[]> = db('test').sql('SELECT 1 AS n')
const getError = (error: RougaError) => error.code
rouga('test').close()

declare const tracer: rouga.RougaTracer
const circuit: rouga.CircuitOptions = { failureThreshold: 2, resetTimeoutMs: 1000 }
const routed = createRouga({ tracer, circuit, tenants: { shop: 'STORE' },
  connections: { writer: config, STORE: { primary: 'writer' } } })
const handle: rouga.Connection<{ version: number }> = routed.tenant<{ version: number }>('shop')
const options: rouga.HealthOptions = { timeoutMs: 1000 }
const report: Promise<rouga.HealthReport> = handle.health(options)
const reports: Promise<Record<string, rouga.HealthReport>> = routed.health()
const stats: rouga.ConnectionStats = routed.stats().STORE
const pool: Readonly<rouga.PoolStats> | undefined = handle.stats().pool
const read: Promise<{ id: number }[]> = handle.read('SELECT 1 AS id')
const write: Promise<{ changes: number }> = handle.write('INSERT INTO items VALUES (?)', [42])
