Reuse one Rouga registry across requests in a Node.js process. Each connection name gets its own driver pool or client on first use. Two names pointing at the same server can open two pools.

## Open only what you need

Calling `rouga('CRM')` returns a handle. The first query or access to `.connect` opens the session. If several callers arrive together, they share one opening attempt. After a failed open, a later call can try again. Rouga never replays a failed query.

With drivers such as `pg` and `mysql2`, a pool can exist before it has contacted the server. For a readiness check, run a query on each required database. This checks one connection per name and leaves rarely used databases cold.

```js
import rouga from 'rouga'

export async function checkDatabases() {
  await Promise.all(
    ['ERP', 'CRM', 'BILLING'].map(name => rouga(name).sql('SELECT 1'))
  )
}
```

This example assumes [three configured SQL databases](../multi-database/). Call the function during startup if the service needs all three to accept traffic.

## Set a pool budget

The native driver controls connection limits. In `env.rouga`, set the appropriate option for each name alongside its host and credentials.

```dotenv
ROUGA_ERP__DRIVER=mssql
ROUGA_ERP__OPTIONS='{"pool":{"max":4},"options":{"encrypt":true}}'

ROUGA_CRM__DRIVER=pg
ROUGA_CRM__OPTIONS='{"max":4,"ssl":true}'

ROUGA_BILLING__DRIVER=mysql
ROUGA_BILLING__OPTIONS='{"connectionLimit":4,"ssl":{"rejectUnauthorized":true}}'
```

Five processes with one registry each can open up to **20 connections per database** at these limits. If another name points to the same server, add its budget too. Leave capacity for migrations, monitoring and temporary replicas during deployments.

## Keep a transaction on one connection

Two calls to `.sql()` can borrow different connections. Use [the transaction API](../api/#transactionwork) to keep a group of statements together. This PostgreSQL example reserves one unit and records the reservation in the same transaction.

```js
import rouga from 'rouga'

export function reserve(sku) {
  return rouga('CRM').transaction(async tx => {
    const [item] = await tx.sql(
      'UPDATE stock SET units = units - 1 WHERE sku = $1 AND units > 0 RETURNING units',
      [sku]
    )
    if (!item) throw new Error('Out of stock')
    await tx.sql('INSERT INTO reservations (sku) VALUES ($1)', [sku])
    return item.units
  })
}
```

A transaction on this client covers only statements sent to it. Running queries across databases with `Promise.all` gives no shared transaction or consistent snapshot.

## Shut down gracefully

1. Stop accepting new requests and wait for active request handlers.
2. Finish native client work and release checked-out connections.
3. Call `await rouga.closeAll()` once. In a short script, put this call in `finally`.

`close()` waits for active and queued work on that name. A new call during shutdown waits for the pool to close and can then open a fresh pool.

## Rotate credentials

Closing a pool preserves the registry's [configuration snapshot](../configuration/). To change credentials, create a fresh registry with `createRouga`, verify connectivity, route new work to it and drain the old registry. Budget for both sets of pools during the switch.

## Limit concurrent work

Set `maxConcurrency` once per registry. Each name has its own queue. In this example, CRM can run two operations at once and REPORTS can run four.

```js
import { createRouga } from 'rouga'

const db = createRouga({
  maxConcurrency: 4,
  maxQueue: 20,
  queueTimeoutMs: 500,
  connections: {
    CRM: { driver: 'pg', url: process.env.CRM_URL, maxConcurrency: 2 },
    REPORTS: { driver: 'mysql', url: process.env.REPORTS_URL },
  },
})
```

For file configuration, add `ROUGA_CRM__MAX_CONCURRENCY=2` to `env.rouga`. The default is unlimited except for the built-in SQLite adapter, which runs one operation at a time.

Each `.sql()`, entire `.transaction()` or `.withClient()` callback takes one slot. Extra work waits in arrival order. Raw `.connect` access bypasses the queue and shutdown tracking. Configure physical pool sizes separately.

## Bound the queue

In Rouga 1.0.0, `maxQueue` and `queueTimeoutMs` are optional. By default the queue has no size limit or timeout. Configure them per registry or override them per name.

With the settings above, each name can have 20 waiting jobs. The next job fails with `ERR_ROUGA_QUEUE_FULL`. After 500 ms in the queue, a waiting job fails with `ERR_ROUGA_QUEUE_TIMEOUT`. Neither rejected job reaches the driver. Running queries and transactions continue.

```dotenv
ROUGA_CRM__MAX_CONCURRENCY=2
ROUGA_CRM__MAX_QUEUE=20
ROUGA_CRM__QUEUE_TIMEOUT_MS=500
```
