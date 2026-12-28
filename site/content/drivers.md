Rouga supports 15 database adapters in Node.js. Eleven accept SQL through `.sql()`. The other four expose their native SDK through `.connect`. Install only the packages your app uses.

## Choose a driver

Set `ROUGA_<NAME>__DRIVER` in `env.rouga`, or let a database URL select the adapter. An explicit driver takes priority. For example, a PostgreSQL URL normally selects `pg`. Set the driver to `neon` to use Neon's serverless pool with that URL.

For a service that uses SQL Server, PostgreSQL and MySQL together, install all three drivers.

```sh
npm install rouga mssql pg mysql2
```

Rouga loads each driver when a name first opens. If a package is missing, `ERR_ROUGA_DEPENDENCY` identifies what to install.

## Relational databases

Each driver keeps its own SQL syntax. Pass values separately from the statement, using an array for positional parameters or an object for named parameters.

| Database | Driver setting | Package | Parameters |
| --- | --- | --- | --- |
| [PostgreSQL](../postgresql/) | `postgres` | `pg` | `$1` with `[42]` |
| [MySQL](../mysql/) | `mysql` | `mysql2` | `?` with `[42]` |
| [SQL Server](../sql-server/) | `mssql` | `mssql` | `@id` with `{ id: 42 }` |
| MariaDB | `mariadb` | `mariadb` | `?` with `[42]` |
| Oracle | `oracle` | `oracledb` | `:1` or `:id` |
| SQLite | `sqlite` | Built-in `node:sqlite` | `?` or `:id` |

For Oracle, `DATABASE` is the service name. Each managed statement uses auto-commit. For SQLite, pass a file path or `:memory:` as the database and run one statement per `.sql()` call. SQLite executes synchronously, so a large query can block the Node.js event loop.

## Cloud SQL and analytics

Use the PostgreSQL or MySQL adapter when your provider offers a compatible connection string. Choose a dedicated driver when you need the provider's SDK. For HTTPS endpoints, set the driver explicitly.

| Service | Driver setting | Package | Parameters |
| --- | --- | --- | --- |
| Neon | `neon` | `@neondatabase/serverless` | `$1` with `[42]` |
| Turso / libSQL | `libsql` | `@libsql/client` | `?` or `:id` |
| PlanetScale HTTP | `planetscale` | `@planetscale/database` | Static SQL only |
| ClickHouse | `clickhouse` | `@clickhouse/client` | `{id:UInt32}` with `{ id: 42 }` |
| BigQuery | `bigquery` | `@google-cloud/bigquery` | `@id` or `?` |

- **Turso** accepts a `libsql://` URL and an auth token in `PASSWORD` or `options.authToken`.
- **PlanetScale HTTP** rejects nonempty parameter sets. Use a MySQL connection for queries with bound values.
- **ClickHouse** returns query rows as JSON. Use the native client's `insert` or `command` methods for writes.
- **BigQuery** accepts a project ID in `options.projectId`. Supply credentials through your Google environment.

## Native clients

Await `rouga(name).connect` to get the SDK client. Calling `.sql()` on these four adapters raises `ERR_ROUGA_SQL`.

| Service | Driver setting | Package | Client method |
| --- | --- | --- | --- |
| MongoDB | `mongodb` | `mongodb` | `client.db('reports')` |
| Redis | `redis` | `redis` | `client.get('key')` |
| DynamoDB | `dynamodb` | `@aws-sdk/client-dynamodb` | `client.send(command)` |
| Supabase | `supabase` | `@supabase/supabase-js` | `client.from('orders')` |

Redis automatic reconnection defaults to off. For DynamoDB, set `options.region` and configure AWS credentials. For Supabase, provide the project URL and an API key in `PASSWORD` or `options.key`. To run SQL on Supabase's database, use the [PostgreSQL adapter](../postgresql/) with the database connection string.

## Try a local database

With `rouga` installed, this standalone script uses the SQLite adapter without a server or configuration file.

```js
import { createRouga } from 'rouga'

const db = createRouga({ connections: { local: ':memory:' } })
try {
  const [row] = await db('local').sql('SELECT ? AS id', [42])
  console.log(row.id)
} finally {
  await db.closeAll()
}
```

See [configuration](../configuration/) for connection fields and the [API reference](../api/) for programmatic registries and native clients.
