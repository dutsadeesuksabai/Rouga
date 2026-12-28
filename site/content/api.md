The `rouga` package exports a callable registry. Look up a connection by name, run a parameterized query with `.sql()` or await `.connect` to get the driver's own pool or client.

## Import Rouga

```js
import rouga, { createRouga, RougaError } from 'rouga'
```

For CommonJS use `const rouga = require('rouga')`. The default ESM import, the named `rouga` export and the CommonJS entry share a registry within the same package instance.

## Registry

| Call | Result |
| --- | --- |
| `rouga(name)` | A cached connection handle. Lookup resolves the driver and can throw synchronously for invalid names or configuration. |
| `rouga.names()` | An array of normalized names. This reads configuration without opening clients. |
| `createRouga(options?)` | An independent registry with its own configuration and handles. |
| `await rouga.closeAll()` | Attempts to close every current handle. Rejects with an `AggregateError` if any close fails. |

`createRouga` accepts `file`, `env`, `connections`, `adapters`, `maxConcurrency`, `maxQueue`, `queueTimeoutMs`, `tenants`, `circuit` and `tracer`. Each entry in `connections` can be a URL string or a `ConnectionConfig` object. See [configuration precedence](../configuration/) before mixing sources.

## Connection handle

```js
import { createRouga } from 'rouga'

const db = createRouga({ connections: { stock: ':memory:' } })
const stock = db('STOCK')

try {
  console.log(stock.name, stock.driver) // STOCK sqlite
  const [row] = await stock.sql('SELECT ? AS units', [12])
  const client = await stock.connect
  console.log(row.units, client.isOpen) // 12 true
} finally {
  await stock.close()
}
```

### sql(text, params?)

Pass a nonempty SQL string and the driver's parameter format. Bind user values separately. Keep connection names, table names and column names under application control.

| Driver | SQL | Parameters |
| --- | --- | --- |
| [PostgreSQL](../postgresql/) | `SELECT $1::int AS id` | `[42]` |
| [MySQL](../mysql/) | `SELECT ? AS id` | `[42]` |
| [SQL Server](../sql-server/) | `SELECT @id AS id` | `{ id: 42 }` |

These reads return arrays of rows. Write results vary by driver. Check the [adapter list](../drivers/) for clients that only support native access.

### transaction(work)

Rouga 1.0.0 supports transactions on PostgreSQL, Neon, MySQL, MariaDB, SQL Server and SQLite. Each callback uses one connection to one database. Use `tx.sql()` for every statement. The driver keeps its usual parameter syntax.

```js
import { createRouga } from 'rouga'

const db = createRouga({ connections: { stock: ':memory:' } })
const stock = db('stock')
try {
  await stock.sql('CREATE TABLE items (sku TEXT PRIMARY KEY, units INTEGER)')
  const units = await stock.transaction(async tx => {
    await tx.sql('INSERT INTO items VALUES (?, ?)', ['A1', 12])
    const [row] = await tx.sql('SELECT units FROM items WHERE sku = ?', ['A1'])
    if (row.units < 0) throw new Error('Invalid stock')
    return row.units
  })
  console.log(units) // 12
} finally {
  await db.closeAll()
}
```

Rouga runs statements in order and returns the callback result after commit. Throw to roll back. A failed statement also triggers rollback even if you catch the error. The transaction expires when the callback ends.

Use transactional tables such as InnoDB. Avoid manual transaction control and statements that commit implicitly. If a commit fails, check the outcome before retrying.

### withClient(work)

`withClient()` passes the shared pool or client to your callback. Await all native work inside it. Shutdown waits for the callback. Use `transaction()` when you need a dedicated connection.

```js
const rows = await rouga('CRM').withClient(async pool => {
  const result = await pool.query('SELECT $1::int AS id', [42])
  return result.rows
})
```

### connect

`await stock.connect` resolves to the native client. The property is a promise. For a PostgreSQL pool, call `pool.connect()` on that returned pool when you need a dedicated connection for a transaction.

### close()

`await stock.close()` waits for active managed queries and closes this handle's session. The next query can reopen it. Finish work on native clients yourself before calling `close()`. See [pooling and shutdown](../pooling/).

## TypeScript

Set the client type on the lookup and the result type on `sql`. Both default to `unknown`. These types describe your expectations and provide no runtime validation.

```ts
import { createRouga, type ConnectionConfig } from 'rouga'
import type { DatabaseSync } from 'node:sqlite'

const local: ConnectionConfig = { driver: 'sqlite', database: ':memory:' }
const db = createRouga({ connections: { local } })

try {
  const handle = db<DatabaseSync>('local')
  const rows = await handle.sql<{ id: number }[]>('SELECT ? AS id', [7])
  const client = await handle.connect
  console.log(rows[0]?.id, client.isOpen)
} finally {
  await db.closeAll()
}
```

## Configuration helpers

- `parseConfig(text, overrides?)` parses environment file text. Overrides default to an empty object.
- `loadConfig(path?, overrides?)` reads a file. The defaults are `env.rouga` and `process.env`.

Both helpers return configuration objects keyed by normalized name. They can contain secrets. Use `names()` when you only need to list connections.

## Custom adapters

Register a factory in application code. It receives the connection configuration and an optional-driver loader. A factory returns a session, directly or through a promise. This example wraps a client that implements `query` and `close`.

```js
import { createRouga } from 'rouga'

export function warehouseRegistry(openWarehouse) {
  return createRouga({
    connections: {
      reports: { driver: 'warehouse', options: { region: 'eu' } },
    },
    adapters: {
      warehouse: async ({ options }) => {
        const client = await openWarehouse(options)
        return {
          client,
          sql: (text, params) => client.query(text, params),
          close: () => client.close(),
        }
      },
    },
  })
}
```

Only `client` is required. Omit `sql` for a native-only client. If you use the loader, supply a package name from trusted application code. See [troubleshooting](../troubleshooting/) for `RougaError` codes and driver failures.
