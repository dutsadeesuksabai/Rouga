<h1 align="center">
  <img src="https://raw.githubusercontent.com/dutsadeesuksabai/Rouga/main/assets/Rouga-Angular.svg" alt="Rouga" width="300">
</h1>

Call a database by name from Node.js. Rouga reads `env.rouga`, opens a pool or SDK client on first use, and shares it across calls to the same name. Use SQL directly or access the driver's own API.

[คู่มือภาษาไทย](README.th.md) · [Example configuration](env.rouga.example) · [Icon](assets/Rouga-R.svg) · [MIT](LICENSE)

```js
import rouga from 'rouga'

const [orders, customers] = await Promise.all([
  rouga('ERP').sql('SELECT * FROM orders WHERE id = @id', { id: 42 }),
  rouga('CRM').sql('SELECT * FROM customers WHERE id = $1', [7]),
])

const mongo = await rouga('DOCS').connect
const reports = mongo.db('reports')
```

## Try it locally

Use Node.js 22.16+ on the 22.x line, or Node.js 24+. Rouga ships JavaScript and TypeScript declarations for ESM and CommonJS. The core has no required runtime packages.

From a source checkout, run the self-contained two-database demo and build the installable archive.

```sh
npm ci
npm run demo
npm pack
```

In a separate app, install the local archive. Once published, the registry install command is `npm install rouga`. Add only the drivers you use.

```sh
npm install /path/to/rouga-0.1.0.tgz
npm install mssql pg mongodb
```

To start without a database server or additional packages, copy `node_modules/rouga/env.rouga.example` to `env.rouga` in the app's working directory. Its active entries use two independent SQLite databases in memory. Run this as `app.mjs`.

```js
import rouga from 'rouga'

try {
  const db = rouga('DTBSQL1 ')
  await db.sql('CREATE TABLE Test (id INTEGER, label TEXT)')
  await db.sql('INSERT INTO Test VALUES (?, ?)', [1, 'coffee'])
  console.log(await db.sql('SELECT * FROM Test WHERE id = ?', [1]))

  const connection = await db.connect
  console.log(connection.prepare('SELECT count(*) AS n FROM Test').get())
} finally {
  await rouga.closeAll()
}
```

CommonJS uses `const rouga = require('rouga')` inside a script with an async function. Both module formats share the default registry. The `connect` property is a Promise. Its value is the native pool or client, which may itself connect lazily. For direct database selection, transactions, bulk writes or streaming, use that driver's documented methods.

## Configure multiple databases

The file uses Node's [environment file syntax](https://nodejs.org/api/util.html#utilparseenvcontent). Separate the connection name and field with **two underscores**. Choose a URL or the individual fields your driver needs.

```dotenv
# SQL Server by fields. Set ROUGA_ERP__PASSWORD in the deployment environment.
ROUGA_ERP__DRIVER=mssql
ROUGA_ERP__HOST=sql.example.com
ROUGA_ERP__PORT=1433
ROUGA_ERP__USERNAME=reader
ROUGA_ERP__DATABASE=Warehouse
ROUGA_ERP__OPTIONS='{"pool":{"max":5},"options":{"encrypt":true}}'

# PostgreSQL and MongoDB by URL
ROUGA_CRM__URL="postgresql://reader:REPLACE_ME@pg.example.com:5432/crm"
ROUGA_CRM__OPTIONS='{"max":4,"ssl":true}'
ROUGA_DOCS__URL="mongodb+srv://reader:REPLACE_ME@cluster.example.com/reports"

# An explicit driver chooses the Neon SDK for a PostgreSQL URL
ROUGA_EDGE__DRIVER=neon
ROUGA_EDGE__URL="postgresql://reader:REPLACE_ME@db.example.com/app?sslmode=require"
```

- Names use ASCII letters, digits and single internal underscores. Lookup trims surrounding whitespace and ignores case. `sales_eu` and ` SALES_EU ` are the same connection.
- Available fields are `DRIVER`, `URL`, `HOST`, `PORT`, `USERNAME`, `PASSWORD`, `DATABASE` and `OPTIONS`. The last accepts a JSON object of native driver settings. Use numeric ports from 1 to 65535. Quote values containing `#` or spaces and percent-encode URL credentials.
- An explicit driver takes priority. Common schemes include `postgres:`, `postgresql:`, `mysql:`, `mariadb:`, `mssql:`, `sqlserver:`, `oracle:`, `sqlite:`, `file:`, `libsql:`, `mongodb:`, `mongodb+srv:`, `redis:` and `rediss:`. For HTTP endpoints set the driver. Avoid conflicting credentials or hosts across URLs, fields and options. Each SDK has its own precedence.
- Configuration is read once per registry, on the first lookup or `names()`. The default file is optional. Matching `process.env` keys replace individual fields, including the entire `OPTIONS` object. Rouga never writes to `process.env`. Create a fresh registry when rotating credentials.
- Add `env.rouga` to your application's `.gitignore`. Keep credentials in the deployment environment or a secrets manager. Treat configuration, raw clients and driver errors as sensitive. Only let trusted code choose connection names, adapter settings and SQL identifiers. Pass user values as parameters.

## Driver reference

Each row is an optional installation. Use the placeholder syntax supported by the database. Rouga sends the values to the driver separately. It does not translate SQL dialects.

| `DRIVER` | Package | `.sql()` parameters or client API |
| --- | --- | --- |
| `postgres` / `pg` / `postgresql` | `pg` | `$1` with `[value]`. Also use a PostgreSQL URL for compatible hosted services. |
| `mysql` / `mysql2` | `mysql2` | `?` with `[value]` |
| `mariadb` | `mariadb` | `?` with `[value]` |
| `mssql` / `sqlserver` | `mssql` | `@id` with `{ id }`. Use fields, `mssql://` or an ADO connection string with an explicit driver. |
| `oracle` / `oracledb` | `oracledb` | `:1` or `:id`. Each managed statement uses auto-commit. `DATABASE` is the service name. |
| `sqlite` / `sqlite3` | Built-in [node:sqlite](https://nodejs.org/api/sqlite.html) | `?` or `:id`. Use `:memory:`, `sqlite:./app.db`, a file URL, or `DATABASE` as a path. |
| `libsql` / `turso` | `@libsql/client` | `?` or `:id`. Use a `libsql://` URL with `PASSWORD` or `options.authToken` for Turso. |
| `neon` | `@neondatabase/serverless` | `$1` with `[value]` via a Neon pool |
| `planetscale` | `@planetscale/database` | [HTTP v2](https://github.com/planetscale/database-js#query-parameters) accepts static SQL only. Use `mysql` for bound values. |
| `clickhouse` | `@clickhouse/client` | `{id:UInt32}` with `{ id }` for queries. Use native `command` or `insert` for writes. |
| `bigquery` | `@google-cloud/bigquery` | `@id` or `?`. Set `options.projectId` and configure Google credentials. |
| `mongodb` / `mongo` | `mongodb` | `(await db.connect).db('reports')` |
| `redis` | `redis` | `(await db.connect).get(key)`. Automatic reconnect defaults to off. |
| `dynamodb` | `@aws-sdk/client-dynamodb` | `(await db.connect).send(command)`. Use `options.region` and the AWS credential chain. |
| `supabase` | `@supabase/supabase-js` | `(await db.connect).from('table')`. Set the project HTTPS URL and `PASSWORD` or `options.key`. For SQL use a PostgreSQL connection. |

For row-returning SQL, expect the driver's rows. Write metadata varies by driver. The last four adapters expose the native client only. Calling `.sql()` on them throws `ERR_ROUGA_SQL`. SQLite uses the synchronous Node API under an async interface. Large statements block that thread. Use one SQLite statement per call or native `exec` for trusted scripts.

## TypeScript and configuration in code

```ts
import { createRouga, type ConnectionConfig } from 'rouga'
import type { DatabaseSync } from 'node:sqlite'

const local: ConnectionConfig = { driver: 'sqlite', database: ':memory:' }
const db = createRouga({
  connections: {
    local,
    reports: { driver: 'pg', host: 'db.example.com', options: { max: 5 } },
    cache: 'rediss://cache.example.com:6379/0',
  },
})
try {
  const rows = await db('local').sql<{ id: number }[]>('SELECT ? AS id', [7])
  const client = await db<DatabaseSync>('local').connect
  console.log(rows[0].id, client.isOpen)
} finally {
  await db.closeAll()
}
```

Generics describe the expected result or client. They do not validate rows. Programmatic `options` can contain JavaScript values such as certificate buffers and credential providers.

| Call | Behavior |
| --- | --- |
| `createRouga()` | Isolated registry with the default file and environment |
| `createRouga({ file: './private.env', env: {} })` | Custom file without process overrides |
| `createRouga({ file: false })` | Environment only |
| `createRouga({ connections })` | In-memory configuration only. If a file or environment is also supplied, an explicit connection replaces the entire matching entry. |
| `parseConfig(text, overrides?)` / `loadConfig(path?, overrides?)` | Return normalized configuration, including secrets |
| `rouga.names()` | List names without opening any drivers |
| `await rouga(name).close()` | Drain managed queries and close that name. A later call reopens it. |
| `await rouga.closeAll()` | Close all current handles and report failures in an `AggregateError` |

Reuse a registry for the life of a process. Size each pool with your worker count in mind. Failed opens can be retried by a later call. Rouga never replays a query. Stop accepting new work and finish operations on raw clients before closing. For transactions, check out one native connection and release it in a `finally` block. Separate `.sql()` calls can run on different pooled connections, and separate databases do not share a transaction.

## Add a driver

Adapters are registered in application code. Configuration values cannot import arbitrary modules. This example wraps a supplied client factory that implements `query(text, params)` and `close()`.

```js
import { createRouga } from 'rouga'

export function withWarehouse(openWarehouse) {
  return createRouga({
    connections: { analytics: { driver: 'warehouse', options: { region: 'eu' } } },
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

Omit `sql` for client-only APIs. The adapter also receives a second argument, an async module loader. Use it with a code-defined package name for optional drivers. Rouga configuration and usage errors expose a `RougaError.code`. Native driver errors propagate unchanged.

## Development

Run `npm test` for type checks, SQLite integration and adapter tests with simulated services. `npm run bench` compares direct SQLite queries and routed queries. See [benchmark notes](bench/README.md) for the optional native lookup prototypes. `npm pack` builds the release archive. The MIT license covers the project source. Optional drivers have their own licenses.

To benchmark SQL Server, MySQL and PostgreSQL simultaneously, use [the Docker Compose benchmark](bench/README.md#three-database-benchmark) from the source checkout. It compares parameterized reads on the same three warm pools and verifies each result.
