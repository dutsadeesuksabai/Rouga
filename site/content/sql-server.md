Use `mssql` to connect Node.js to Microsoft SQL Server. Each Rouga name owns a separate `ConnectionPool`, so two SQL Server databases can stay connected at the same time.

## Configure SQL Server

```sh
npm install rouga mssql
```

Create `env.rouga` in your app's working directory. Replace the host, database and user. Set `ROUGA_ERP__PASSWORD` in the process environment.

```dotenv
ROUGA_ERP__DRIVER=mssql
ROUGA_ERP__HOST=sql.example.com
ROUGA_ERP__PORT=1433
ROUGA_ERP__DATABASE=Warehouse
ROUGA_ERP__USERNAME=reader
ROUGA_ERP__OPTIONS='{"pool":{"max":4},"options":{"encrypt":true}}'
```

Set the connection limit under `pool.max` and encryption under `options.encrypt`. The example allows up to four connections for `ERP` per Node process.

## Bind a named parameter

Save this as `check.mjs` and run `node check.mjs`. The query prints `42` without creating or reading a table.

```js
import rouga from 'rouga'

try {
  const [row] = await rouga('ERP').sql(
    'SELECT @id AS customer_id',
    { id: 42 }
  )
  console.log(row.customer_id)
} finally {
  await rouga.closeAll()
}
```

Write `@id` in the SQL and `id` in the object. Rouga calls `request.input()` for each key and returns the first recordset when present. Passing an array raises `ERR_ROUGA_PARAMS`.

## Specify a SQL type

Use the native pool when a query needs an explicit parameter type, a stored procedure or several recordsets. Await the `.connect` property before calling `request()`.

```js
import sql from 'mssql'
import rouga from 'rouga'

try {
  const pool = await rouga('ERP').connect
  const result = await pool.request()
    .input('id', sql.Int, 42)
    .query('SELECT @id AS customer_id')
  console.log(result.recordset[0].customer_id)
} finally {
  await rouga.closeAll()
}
```

In a long-running service, reuse the pool and close the registry during shutdown after native requests finish.

## Use a connection string

Set `ROUGA_ERP__URL` instead of individual connection fields for an `mssql://` or `sqlserver://` URL. The adapter accepts boolean URL options for `encrypt`, `trustServerCertificate` and `useUTC`. Other query options raise `ERR_ROUGA_CONFIG`. Put additional settings in [driver options](../configuration/).

For an ADO connection string, set `ROUGA_ERP__DRIVER=mssql` explicitly so the adapter can parse the string.
