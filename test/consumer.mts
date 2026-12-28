import rouga, { createRouga, type Adapter, type ConnectionConfig, type QueueOptions, type Rouga, type Transaction } from 'rouga'
import type { DatabaseSync } from 'node:sqlite'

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
