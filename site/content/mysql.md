Use `mysql2` to query MySQL from Node.js. Rouga opens a promise-based pool for each name and binds an array of values to `?` placeholders.

## Set the connection limit

```sh
npm install rouga mysql2
```

Put these settings in `env.rouga` in your app's working directory. Replace the host, database and user, then supply `ROUGA_BILLING__PASSWORD` through the process environment.

```dotenv
ROUGA_BILLING__DRIVER=mysql
ROUGA_BILLING__HOST=mysql.example.com
ROUGA_BILLING__PORT=3306
ROUGA_BILLING__DATABASE=billing
ROUGA_BILLING__USERNAME=reader
ROUGA_BILLING__OPTIONS='{"connectionLimit":4,"ssl":{"rejectUnauthorized":true}}'
```

`connectionLimit` sets the maximum size of the `BILLING` pool in this process. You can also supply a `mysql://` connection string as `ROUGA_BILLING__URL` instead of separate address and credential fields.

## Bind values in order

Save this as `check.mjs` and run `node check.mjs`. Both inputs pass through the driver as parameters. The query uses no tables and prints `46`.

```js
import rouga from 'rouga'

try {
  const [row] = await rouga('BILLING').sql(
    'SELECT ? + ? AS total',
    [42, 4]
  )
  console.log(row.total)
} finally {
  await rouga.closeAll()
}
```

The adapter calls `execute()` for a nonempty parameter array and `query()` for SQL without values. Pass one value per placeholder. A named parameter object raises `ERR_ROUGA_PARAMS`.

## Read column metadata

For a `SELECT`, `.sql()` returns the rows. Await `.connect` to get the native pool when you need MySQL's column metadata as well.

```js
import rouga from 'rouga'

try {
  const pool = await rouga('BILLING').connect
  const [rows, fields] = await pool.execute('SELECT ? AS amount', [42])
  console.log(fields[0].name, rows[0].amount)
} finally {
  await rouga.closeAll()
}
```

In an API server, keep the pool open between requests. For a transaction, call `pool.getConnection()`, use that connection for the whole transaction and release it in `finally`. Finish native operations before closing the registry.

If you use the `mariadb` package, choose the [MariaDB adapter](../drivers/) instead. It also accepts `?` placeholders.
