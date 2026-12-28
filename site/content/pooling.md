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

Two calls to `.sql()` can borrow different connections from a pool. For a transaction, check out one native client, execute every statement on it and release it in `finally`.

This read-only example uses a [PostgreSQL pool](../postgresql/). The driver's `pool.connect()` borrows a client from the pool returned by Rouga's `.connect` property.

```js
import rouga from 'rouga'

export async function readInTransaction(id) {
  const pool = await rouga('CRM').connect
  const client = await pool.connect()
  let discard = false

  try {
    await client.query('BEGIN READ ONLY')
    const { rows } = await client.query('SELECT $1::int AS id', [id])
    await client.query('COMMIT')
    return rows
  } catch (error) {
    try {
      await client.query('ROLLBACK')
    } catch {
      discard = true
    }
    throw error
  } finally {
    client.release(discard)
  }
}
```

A transaction on this client covers only statements sent to it. Running queries across databases with `Promise.all` gives no shared transaction or consistent snapshot.

## Shut down gracefully

1. Stop accepting new requests and wait for active request handlers.
2. Finish native client work and release checked-out connections.
3. Call `await rouga.closeAll()` once. In a short script, put this call in `finally`.

Rouga drains active `.sql()` calls before closing their sessions. It cannot track queries made directly on native clients. To close just one pool, use `await rouga('CRM').close()`. A new call during a successful close waits and can reopen the session.

## Rotate credentials

Closing a pool preserves the registry's [configuration snapshot](../configuration/). To change credentials, create a fresh registry with `createRouga`, verify connectivity, route new work to it and drain the old registry. Budget for both sets of pools during the switch.
