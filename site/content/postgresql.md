Use the `pg` driver to query PostgreSQL from Node.js. Each connection name gets a reusable `pg.Pool`. Bind values with numbered placeholders such as `$1` and `$2`.

## Configure a pool

```sh
npm install rouga pg
```

Add these settings to `env.rouga` in the directory where you start Node. Replace the example host, user and database. Supply `ROUGA_CRM__PASSWORD` through the process environment.

```dotenv
ROUGA_CRM__DRIVER=postgres
ROUGA_CRM__HOST=pg.example.com
ROUGA_CRM__PORT=5432
ROUGA_CRM__DATABASE=crm
ROUGA_CRM__USERNAME=reader
ROUGA_CRM__OPTIONS='{"max":4,"ssl":true}'
```

The `max` setting caps this pool at four connections per process. If your host provides a connection string, use `ROUGA_CRM__URL` in place of the individual address and credential fields. Rouga recognizes both `postgres://` and `postgresql://`.

## Check the connection

Save this script as `check.mjs` and run `node check.mjs`. It prints `42` without reading a table. A query like this checks that PostgreSQL can respond, even when the pool opens connections lazily.

```js
import rouga from 'rouga'

try {
  const [row] = await rouga('CRM').sql(
    'SELECT $1::int AS customer_id',
    [42]
  )
  console.log(row.customer_id)
} finally {
  await rouga.closeAll()
}
```

For a `SELECT`, Rouga returns the array of rows directly. Pass an array of values in placeholder order. An object such as `{ id: 42 }` raises `ERR_ROUGA_PARAMS`.

## Use a dedicated client

Await the `.connect` property to get the native pool. Then call the pool's `connect()` method to reserve a single client. Use that client for all statements in a transaction.

```js
import rouga from 'rouga'

async function currentDatabase() {
  const pool = await rouga('CRM').connect
  const client = await pool.connect()
  try {
    const result = await client.query('SELECT current_database() AS db')
    return result.rows[0].db
  } finally {
    client.release()
  }
}

try {
  console.log(await currentDatabase())
} finally {
  await rouga.closeAll()
}
```

Release the client after each use. In a server, keep the pool between requests and call `closeAll()` once during shutdown. See the [API reference](../api/) for connection lifecycle details.
