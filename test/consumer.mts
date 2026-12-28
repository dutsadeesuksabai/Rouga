import rouga, { createRouga, type Adapter, type ConnectionConfig, type QueueOptions, type Rouga, type Transaction } from 'rouga'
import type { DatabaseSync } from 'node:sqlite'
import type { CircuitOptions, Connection, ConnectionStats, HealthOptions, HealthReport, PoolStats, RougaTracer } from 'rouga'

const queue: QueueOptions = { maxConcurrency: 4, maxQueue: 10, queueTimeoutMs: 300 }
const db: Rouga = createRouga({
  ...queue,
  connections: { test: { driver: 'sqlite', database: ':memory:', maxConcurrency: 2 } satisfies ConnectionConfig },
})
const pinned: Promise<number> = db('test').transaction(async (tx: Transaction) => {
  const [row] = await tx.sql<{ n: number }[]>('SELECT ? AS n', [42])
  // @ts-expect-error A transaction does not expose the underlying pool.
  tx.connect
  return row.n
})
// @ts-expect-error A JavaScript limit must be a number.
createRouga({ maxConcurrency: '2' })
// @ts-expect-error Queue timeouts use milliseconds as a number.
createRouga({ connections: { db: { queueTimeoutMs: '1s' } } })
const client: DatabaseSync = await db<DatabaseSync>('test').connect
const native: Promise<DatabaseSync> = db<DatabaseSync>('test').withClient(async sqlite => sqlite)
const open: Promise<boolean> = db<DatabaseSync>('test').withClient(sqlite => sqlite.isOpen)
// @ts-expect-error A callback must be provided.
db('test').withClient('query')
const rows = await db('test').sql<{ n: number }[]>('SELECT ? AS n', [1] as const)
const n: number = rows[0].n
const adapter: Adapter<DatabaseSync> = () => ({ client })
await rouga.closeAll()
// @ts-expect-error Parameters must be an array or object.
await db('test').sql('SELECT ?', 'unsafe')
// @ts-expect-error Port must be a number in programmatic config.
createRouga({ connections: { db: { port: '1433' } } })

declare const tracer: RougaTracer
const circuit: CircuitOptions = { failureThreshold: 2, resetTimeoutMs: 500, isFailure: e => e instanceof Error }
const routed = createRouga({
  tracer, circuit, tenants: { company_001: 'STORE' },
  connections: {
    writer: ':memory:', backup: { driver: 'sqlite', database: ':memory:', circuit: false },
    replica: { url: ':memory:', tenants: ['reports'] },
    STORE: { primary: 'writer', failover: ['backup'], readReplicas: ['replica'], probeTimeoutMs: 1000 },
  },
})
const store: Connection<DatabaseSync> = routed.tenant<DatabaseSync>('company_001')
const healthOptions: HealthOptions = { timeoutMs: 500 }
const reports: Record<string, HealthReport> = await routed.health(healthOptions)
const status: HealthReport['status'] = (await store.health()).status
const snapshots: Record<string, ConnectionStats> = routed.stats()
const pool: Readonly<PoolStats> | undefined = store.stats().pool
const readers: Promise<{ id: number }[]> = store.read('SELECT ? AS id', [42])
const write: Promise<{ changes: number }> = store.write('INSERT INTO items VALUES (?)', [42])
// @ts-expect-error A tenant ID must be an exact string.
routed.tenant(42)
// @ts-expect-error The stats snapshot is read-only.
store.stats().active = 0
// @ts-expect-error A circuit must define both threshold and recovery time.
createRouga({ circuit: { failureThreshold: 2 } })
// @ts-expect-error Tracing is configured using an active span tracer.
createRouga({ tracer: {} })
