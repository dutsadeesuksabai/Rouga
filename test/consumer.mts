import rouga, { createRouga, type Adapter, type ConnectionConfig, type Rouga } from 'rouga'
import type { DatabaseSync } from 'node:sqlite'

const db: Rouga = createRouga({
  connections: { test: { driver: 'sqlite', database: ':memory:' } satisfies ConnectionConfig },
})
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
