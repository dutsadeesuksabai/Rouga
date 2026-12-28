# <img src="https://raw.githubusercontent.com/dutsadeesuksabai/Rouga/main/assets/Rouga-Angular.svg" width="245" alt="Rouga">

**Query multiple databases by name in one Node.js app.** Keep your SQL, reuse each driver's pool, and reach the native client whenever you need it.

[![npm version](https://img.shields.io/npm/v/rouga?color=393D7E&label=npm)](https://www.npmjs.com/package/rouga)
[![CI status](https://github.com/dutsadeesuksabai/Rouga/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/dutsadeesuksabai/Rouga/actions/workflows/ci.yml)
[![License MIT](https://img.shields.io/badge/license-MIT-16766f)](https://github.com/dutsadeesuksabai/Rouga/blob/main/LICENSE)

[Quickstart](https://rouga.app/) · [Transactions](#transactions) · [Concurrency limits](#concurrency-limits) · [Routing](https://rouga.app/operations/) · [Database drivers](https://rouga.app/drivers/) · [API reference](https://rouga.app/api/) · [Benchmarks](https://rouga.app/benchmarks/)

Your orders live in SQL Server, customer profiles in PostgreSQL, and balances in MySQL. Fetch all three for one customer in parallel.

```js
import rouga from 'rouga'

const [orders, customers, balances] = await Promise.all([
  rouga('ERP').sql('SELECT * FROM orders WHERE customer_id = @id', { id: 42 }),
  rouga('CRM').sql('SELECT * FROM customers WHERE id = $1', [42]),
  rouga('BILLING').sql('SELECT balance FROM accounts WHERE customer_id = ?', [42]),
])
```

Define `ERP`, `CRM` and `BILLING` in `env.rouga`. Each name gets its own pool or client on first use. Concurrent calls share the same opening attempt. You choose the driver and keep its parameter syntax.

**Rouga 1.0** adds [health checks, read replicas, failover, tenant routing and tracing](#database-routing-in-10). Check your installed version with `npm ls rouga`. To test the source build, run `npm ci` and `npm pack` in a [checkout](https://github.com/dutsadeesuksabai/Rouga), then install the resulting `.tgz` in your app.

For these three engines, run a small query on startup if the first user request should avoid the cost of opening a connection. Awaiting `.connect` alone can return a lazy pool before it has contacted the server. This checks one connection per name. Skip it for databases you use rarely.

```js
await Promise.all(['ERP', 'CRM', 'BILLING'].map(name => rouga(name).sql('SELECT 1')))
```

## Try two databases without a server

```sh
npx rouga@latest
```

Starting with Rouga 0.2.3, the CLI runs the demo by default. It looks up one SKU in two independent, in-memory SQLite databases and ignores your app's settings and credentials. Use Node.js 22.16 or newer on the 22.x line, or Node.js 24+. Some Node versions print an experimental SQLite warning.

The explicit `demo` command still works. Run `npx rouga@latest --help` for usage or `npx rouga@latest --version` to check the version.

```text
Stock for SKU COFFEE-01

  BANGKOK     12 units
  CHIANG_MAI   8 units
  Total       20 units
```

[Demo source](https://github.com/dutsadeesuksabai/Rouga/blob/main/bin/rouga.mjs) · [Driver reference](#driver-reference) · [Benchmark results](#how-much-time-does-rouga-add) · [Thai guide](https://github.com/dutsadeesuksabai/Rouga/blob/main/GUIDE.th.md)

## Install in an app

```sh
npm install rouga
```

The core has **zero required runtime dependencies**. Install only the drivers you use. For the example above, run `npm install mssql pg mysql2`.

Create `env.rouga` in your app's working directory. Set the credentials in the deployment environment or use local test credentials. Add `env.rouga` to `.gitignore` before saving any secrets.

```dotenv
# SQL Server. Supply ROUGA_ERP__PASSWORD through the environment.
ROUGA_ERP__DRIVER=mssql
ROUGA_ERP__HOST=sql.example.com
ROUGA_ERP__PORT=1433
ROUGA_ERP__USERNAME=reader
ROUGA_ERP__DATABASE=Warehouse
ROUGA_ERP__OPTIONS='{"pool":{"max":5},"options":{"encrypt":true}}'

# PostgreSQL. Replace the example URL with your own.
ROUGA_CRM__URL="postgresql://reader:REPLACE_ME@pg.example.com:5432/crm"
ROUGA_CRM__OPTIONS='{"max":4,"ssl":true}'

# MySQL
ROUGA_BILLING__URL="mysql://reader:REPLACE_ME@mysql.example.com:3306/billing"
ROUGA_BILLING__OPTIONS='{"connectionLimit":4}'
```

Use `await rouga('CRM').connect` for the native `pg.Pool`. The `connect` property is a Promise. Finish raw client work before shutdown. In a script, close the registry in `finally`. In an API, reuse it across requests and close it when the process shuts down.

```js
import rouga from 'rouga'

try {
  const pool = await rouga('CRM').connect
  const { rows } = await pool.query('SELECT $1::int AS id', [42])
  console.log(rows)
} finally {
  await rouga.closeAll()
}
```

CommonJS uses `const rouga = require('rouga')` inside an async function. TypeScript declarations ship with the package. Both module formats share the default registry.

## Transactions

Use `.transaction(work)` for PostgreSQL, Neon, SQL Server, MySQL, MariaDB and SQLite. The callback gets one connection for one database. This PostgreSQL example assumes a unique `stock.sku` and write access. If the reservation insert fails, the stock count stays unchanged.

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

- Await each `tx.sql()`. Statements run in order, even when submitted together. The promise resolves with your callback's return value after commit.
- Throw to roll back. A failed statement also forces rollback, even if the callback catches it. If commit fails, verify the outcome before retrying.
- Use transactional tables such as InnoDB. Avoid manual transaction commands and statements that implicitly commit. Transactions on separate names are independent.
- Use the supplied `tx` inside the callback. Reusing the same handle inside it, using an expired transaction or requesting an unsupported adapter raises `ERR_ROUGA_TRANSACTION`.

[Try a complete SQLite example](https://rouga.app/api/#transactionwork) without installing a driver.

## Concurrency limits

Add a positive integer to `env.rouga` to limit work for one name. With the settings below, a third CRM job waits while two run. BILLING can still run four.

```dotenv
ROUGA_CRM__MAX_CONCURRENCY=2
ROUGA_CRM__MAX_QUEUE=20
ROUGA_CRM__QUEUE_TIMEOUT_MS=500
ROUGA_BILLING__MAX_CONCURRENCY=4
```

In code, `createRouga({ maxConcurrency: 4 })` sets a default for each name. A connection's own `maxConcurrency` overrides it. The default is unlimited, except for built-in SQLite which always runs one managed operation at a time per handle.

Each `.sql()`, `.read()` or `.write()` call, whole `.transaction()` or `.withClient()` callback uses one slot. Waiting jobs start in arrival order. Set driver pool sizes separately. Work on a raw client from `.connect` bypasses the limit and shutdown tracking.

### Bound the queue

The example above allows two active CRM jobs and up to 20 more waiting in line. The next job fails immediately with `ERR_ROUGA_QUEUE_FULL`. A job waiting for 500 ms fails with `ERR_ROUGA_QUEUE_TIMEOUT`. In both cases Rouga discards the job before sending SQL to the driver.

```js
import { createRouga } from 'rouga'

const db = createRouga({ maxConcurrency: 2, maxQueue: 20, queueTimeoutMs: 500 })
```

Both queue controls are optional and can be overridden per name. Omit them for unlimited waiting. Use `maxQueue: 0` to reject work as soon as all slots are busy. The timeout accepts 1–2,147,483,647 milliseconds and covers only the wait for a Rouga slot. Configure connection and statement timeouts on the driver. Running transactions keep their slot until commit or rollback.

## Database routing in 1.0

Use a physical name for direct access, or define a route that points to existing connections. This PostgreSQL example expects three URLs and the `pg` driver. Only add a fallback that your infrastructure can safely use for writes.

```js
import { createRouga } from 'rouga'

const db = createRouga({
  connections: {
    MAIN: process.env.MAIN_URL,
    STANDBY: process.env.STANDBY_URL,
    REPORTS: process.env.REPORTS_URL,
    CRM: {
      primary: 'MAIN',
      failover: ['STANDBY'],
      readReplicas: ['REPORTS'],
      probeTimeoutMs: 1000,
    },
  },
  tenants: { company_001: 'CRM' },
  circuit: { failureThreshold: 3, resetTimeoutMs: 30000 },
})

try {
  const crm = db.tenant('company_001')
  const [profile] = await crm.read('SELECT name FROM customers WHERE id = $1', [42])
  const [current] = await crm.sql('SELECT name FROM customers WHERE id = $1', [42])
  console.log(profile, current, await crm.health(), db('MAIN').stats())
} finally {
  await db.closeAll()
}
```

| Call | Behavior |
| --- | --- |
| `db.tenant(id)` | Returns the mapped handle. IDs are case-sensitive. An unknown ID raises `ERR_ROUGA_TENANT`. Authorize the caller in your app first. Tenants sharing a pool still need application or database access controls. |
| `.read()` | Rotates across available read replicas, then falls back to the writer. Only use it for reads that tolerate stale data. Rouga never parses the SQL. |
| `.sql()`, `.write()`, `.transaction()`, `.withClient()`, `.connect` | Use the writer. With failover configured, Rouga probes candidates in order **before** dispatch. A busy writer stays selected. A transaction stays on its original connection. |
| `await db.health()` | Checks all names in parallel. Each report includes name, driver, latency in ms and one of `up`, `busy`, `down`, `timeout` or `unsupported`. Use `await db('MAIN').health({ timeoutMs: 1000 })` to check one name. |
| `db.stats()` | Returns snapshots without opening a connection. See active jobs, queue length, limits, rejections, timeouts and optional circuit state and driver pool counters. |

**Failover does not replay a statement or callback.** A failed or timed-out probe can move traffic to a configured fallback. A successful probe proves reachability only. Your infrastructure must handle replication, writer election and fencing. Preflight adds a round trip per candidate. The default health deadline is 5 seconds and does not cancel driver work. Configure driver timeouts too.

The optional circuit breaker tracks connection failures separately for each physical name. In this example it rejects work with `ERR_ROUGA_CIRCUIT_OPEN` after three qualifying failures and admits one trial after 30 seconds. Override it with `circuit: false` on a physical connection. On a route, `.close()` drains that route. Use `db.closeAll()` to close shared pools.

For **OpenTelemetry**, pass your existing tracer as `createRouga({ ...settings, tracer: trace.getTracer('app') })`. Rouga records operations and driver families, omitting SQL, parameter values, connection names, tenant IDs and raw error text. No telemetry SDK is required by the core.

[Routing with env.rouga](https://rouga.app/operations/) · [1.x compatibility and upgrade notes](https://github.com/dutsadeesuksabai/Rouga/blob/main/CHANGELOG.md)

## How much time does Rouga add?

We ran **90,000 verified reads** across three Docker containers. Each batch fetched one indexed row from each database in parallel. Both paths used the same warmed pools, bound values and SQL. Each column shows the median of five runs in milliseconds.

| Database | Driver median | Rouga median | Driver p95 | Rouga p95 |
| --- | ---: | ---: | ---: | ---: |
| SQL Server 2022 | 1.15345 | 1.15005 | 1.5025 | 1.5548 |
| MySQL 8.4 | 0.33850 | 0.34285 | 0.4808 | 0.4819 |
| PostgreSQL 17 | 0.38460 | 0.39010 | 0.5712 | 0.5918 |
| **Wait for all three** | **1.0939** | **1.0989** | **1.3817** | **1.3833** | | 1.16795 | 1.16440 | 1.5213 | 1.5772 |

The overall batch median was 0.30% lower through Rouga. Individual runs varied from −0.30% to +1.32%. Batch p95 was 3.67% higher through Rouga. Throughput was 2,425 reads/s through Rouga and 2,437 directly. These small differences do not establish a consistent speed advantage.

This test used Rouga 1.0.0, Node 24.9, a Linux VM on Windows, 32 rows per database and one request in flight per engine. It measures physical connection names on warm pools. Connection setup, failover probes, replica selection, circuit breakers and tracing are outside this measurement.

[Reproduce with Docker Compose](https://github.com/dutsadeesuksabai/Rouga/blob/main/bench/README.md#three-database-benchmark) · [Inspect all five run summaries](https://github.com/dutsadeesuksabai/Rouga/blob/main/bench/results/compose-1.0.0-win32.json)

### How does Rouga compare with an ORM?

Rouga manages named connections and routes SQL. The closest baseline is a hand-written registry of driver pools. Use an ORM when you need model mapping or relationships. You can keep an existing ORM for those jobs and use Rouga for other data sources.

The [PostgreSQL comparison](https://github.com/dutsadeesuksabai/Rouga/tree/main/bench/orm) uses the same parameterized SQL and checks backend IDs to verify connection reuse. First row includes import, pool setup and one query. Heap measures live JavaScript memory added after warm-up. Installs include `pg` and its dependencies. This earlier source build predates 1.0.0.

| Node.js 26, PostgreSQL 17 | First row (ms) | Heap (MiB) | Install (MB) |
| --- | ---: | ---: | ---: |
| Direct pg | 64.91 | 1.98 | 0.47 |
| **Rouga source build** | **70.92** | **2.10** | **0.53** |
| Drizzle | 121.09 | 3.54 | 10.99 |
| TypeORM | 198.02 | 8.30 | 24.18 |
| Sequelize | 241.73 | 9.13 | 16.49 |

These results cover raw SQL with one pooled connection. Rouga leaves models, migrations and relationship loading to your application.

### What the tests cover

| Check | Evidence |
| --- | --- |
| Core and adapters | Tests cover concurrent opening, retry, draining active queries on shutdown, SQLite and simulated driver APIs. |
| Three live databases | [Integration tests](https://github.com/dutsadeesuksabai/Rouga/actions/workflows/transactions.yml) hold six transactions open across SQL Server, MySQL and PostgreSQL, check connection IDs, commit and rollback, drain queued work before reopening and verify that rejected writes never reach the database. They also check tenant selection, fallback writes, read replicas and circuit isolation. |
| Published format | The [package check](https://github.com/dutsadeesuksabai/Rouga/blob/main/scripts/check-package.mjs) installs the tarball in a clean directory, checks types and both module formats, and runs the installed demo. |
| Linux | [Live CI runs on Node 22, 24 and 26](https://github.com/dutsadeesuksabai/Rouga/actions/workflows/ci.yml) |

The separate Docker benchmark exercised three live database engines. Cloud adapter tests use stand-ins for the hosted services.

**Tried Rouga with your stack?** [Share a test result or setup problem](https://github.com/dutsadeesuksabai/Rouga/issues/new?template=field-report.yml). Include Node and driver versions and a small reproduction. Remove credentials, connection URLs and private data.

## Configure multiple databases

Use [Node's environment file syntax](https://nodejs.org/api/util.html#utilparseenvcontent). Separate the connection name and field with **two underscores**. See [env.rouga.example](https://github.com/dutsadeesuksabai/Rouga/blob/main/env.rouga.example) for MySQL, MongoDB, Redis and cloud configuration.

- Names use ASCII letters, digits and single internal underscores. Lookup trims surrounding whitespace and ignores case. `sales_eu` and ` SALES_EU ` are the same connection.
- Physical connection fields include `DRIVER`, `URL`, `HOST`, `PORT`, `USERNAME`, `PASSWORD`, `DATABASE`, `MAX_CONCURRENCY`, `MAX_QUEUE`, `QUEUE_TIMEOUT_MS` and `OPTIONS`. The last accepts a JSON object of native driver settings. Use numeric ports from 1 to 65535. Quote values containing `#` or spaces and percent-encode URL credentials.
- Use `PRIMARY`, `FAILOVER`, `READ_REPLICAS` and `PROBE_TIMEOUT_MS` for routes. Each target must be a distinct physical name using the same driver. Set `TENANTS` on a route or physical connection. Supply name and tenant lists as comma-separated values. `CIRCUIT` accepts `false` or a JSON object on physical connections.
- An explicit driver takes priority. Common schemes include `postgres:`, `postgresql:`, `mysql:`, `mariadb:`, `mssql:`, `sqlserver:`, `oracle:`, `sqlite:`, `file:`, `libsql:`, `mongodb:`, `mongodb+srv:`, `redis:` and `rediss:`. For HTTP endpoints set the driver. Avoid conflicting credentials or hosts across URLs, fields and options. Each SDK has its own precedence.
- Configuration is read once per registry, on the first lookup or `names()`. The default file is optional. Matching `process.env` keys replace individual fields, including the entire `OPTIONS` object. Rouga never writes to `process.env`. Create a fresh registry when rotating credentials.
- Add `env.rouga` to your application's `.gitignore`. Keep credentials in the deployment environment or a secrets manager. Treat configuration, raw clients and driver errors as sensitive. Only let trusted code choose connection names, adapter settings and SQL identifiers. Pass user values as parameters.

## Driver reference

Rouga has 15 adapters. Eleven expose SQL and four provide a native client only. Use the placeholder syntax supported by the database. Rouga sends the values to the driver separately. It does not translate SQL dialects.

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
| `await rouga(name).close()` | Drain active and queued managed work and close that name. A later call reopens it. |
| `await rouga.closeAll()` | Close all current handles and report failures in an `AggregateError` |

Reuse a registry for the life of a process. Size each pool with your worker count in mind. Failed opens can be retried by a later call. Rouga never replays a query. Stop accepting new work and finish operations on raw clients before closing.

## Concurrent requests

Choose a configured name for each request. For example, keep `EU` and `US` as separate PostgreSQL pools and run both queries in parallel. Avoid changing the database or session settings on a shared pool.

```js
const [eu, us] = await Promise.all([
  rouga('EU').sql('SELECT status FROM orders WHERE id = $1', [euOrderId]),
  rouga('US').sql('SELECT status FROM orders WHERE id = $1', [usOrderId]),
])
```

`.sql()`, `.read()` and `.write()` copy the outer parameter list or named object at call time, even while a pool is opening or closing. The registry also copies top-level driver options on first use. Nested objects, arrays and buffers are shared by reference. Keep them unchanged until the work settles.

Use `.withClient()` to let Rouga wait for native operations during shutdown. The callback receives the same native pool or SDK client as `.connect`.

```js
const rows = await rouga('CRM').withClient(async pool => {
  const result = await pool.query('SELECT $1::int AS id', [42])
  return result.rows
})
```

Return or await all work inside the callback. Use the supplied client directly. Calling the same handle from inside the callback fails immediately to prevent a deadlock. For a dedicated connection, use `.transaction()`.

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

Omit `sql` for client-only APIs. The adapter also receives a second argument, an async module loader. Use it with a code-defined package name for optional drivers. Rouga configuration and usage errors expose a `RougaError.code`. Native driver errors propagate unchanged. Add `ping()` to perform a read-only health check. Return `false` or throw to report an outage. Without `ping()`, Rouga uses `SELECT 1` where SQL is available. An optional `poolStats()` can return `total`, `idle`, `busy` and `waiting` counters.

## Development

In a [source checkout](https://github.com/dutsadeesuksabai/Rouga), run `npm ci` and `npm test` for type checks, SQLite integration and adapter tests with simulated services. `npm run bench` compares direct SQLite queries and routed queries. See [benchmark notes](https://github.com/dutsadeesuksabai/Rouga/blob/main/bench/README.md) for the optional native lookup prototypes. `npm pack` builds the release archive. The MIT license covers the project source. Optional drivers have their own licenses.

Run `npm run db:up` followed by `npm run test:db` for simultaneous transactions against all three disposable Docker databases. Use `npm run db:down` to remove the test containers and volumes when finished.

To benchmark SQL Server, MySQL and PostgreSQL simultaneously, use [the Docker Compose benchmark](https://github.com/dutsadeesuksabai/Rouga/blob/main/bench/README.md#three-database-benchmark) from the source checkout. It compares parameterized reads on the same three warm pools and verifies each result.
