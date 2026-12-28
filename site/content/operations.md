[`Rouga 1.0.0`](https://github.com/dutsadeesuksabai/Rouga/blob/main/CHANGELOG.md) · `npm ls rouga`

Route customer updates to a writable database and send reports to a replica. The examples use PostgreSQL and the `pg` driver.

## Configure a route

Install `pg` and set `MAIN_URL`, `STANDBY_URL` and `REPORTS_URL` to URLs for the same driver. Only list a standby in `failover` if your infrastructure can safely accept writes there.

```js
import { createRouga } from 'rouga'

const settings = {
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
}

const db = createRouga(settings)
```

To load the same route from `env.rouga`, remove `connections` from `settings` and define the targets below. Supply complete URLs with credentials through your deployment environment.

```dotenv
ROUGA_MAIN__URL=postgresql://primary.example.com:5432/customers
ROUGA_STANDBY__URL=postgresql://standby.example.com:5432/customers
ROUGA_REPORTS__URL=postgresql://replica.example.com:5432/customers

ROUGA_CRM__PRIMARY=MAIN
ROUGA_CRM__FAILOVER=STANDBY
ROUGA_CRM__READ_REPLICAS=REPORTS
ROUGA_CRM__PROBE_TIMEOUT_MS=1000
```

## Check health and pool usage

Call `health()` on one connection or on the registry to check all names in parallel. Each report includes the name, driver, status and latency in milliseconds.

```js
const { status, latencyMs } = await db('MAIN').health({ timeoutMs: 1000 })
const reports = await db.health()
const { active, queued, rejected, timedOut, pool } = db('MAIN').stats()
const snapshots = db.stats()
```

A health check can return `up`, `down`, `busy`, `timeout` or `unsupported`. The default five-second deadline limits how long you wait, and the driver may finish the check later.

For DynamoDB and Supabase, set `options.healthTable` to a table the application can probe. Without it, these adapters report `unsupported`.

`stats()` shows active and queued work, queue rejections and timeouts without opening a connection. The optional `pool` field includes the counters the driver exposes.

## Choose where queries run

With failover configured, Rouga checks availability before routing `.sql()`, `.write()`, `.transaction()`, `.withClient()` or `.connect`. A busy primary does not trigger failover.

Rouga never replays work after it starts. Your infrastructure handles replication and leader election.

Use `.read()` for queries that tolerate replica lag. Rouga rotates through healthy replicas and falls back to the write route if all are unavailable.

```js
const crm = db('CRM')
const counts = await crm.read('SELECT count(*) FROM customers')
const updated = await crm.write(
  'UPDATE customers SET name = $1 WHERE id = $2 RETURNING id',
  ['Maya', 42]
)
```

Rouga uses the method you call to select a target and never parses your SQL. Keep related reads and writes together with [a transaction](../api/#transactionwork).

## Pause requests during outages

After three qualifying connection failures, the circuit in this example rejects work for that connection with `ERR_ROUGA_CIRCUIT_OPEN`. After 30 seconds it admits one trial request and resumes normal traffic on success.

## Select a tenant

Authorize the tenant in your application before calling `db.tenant()`. Rouga requires an exact key in `tenants` and rejects unknown keys without choosing a default database.

```js
const customer = await db.tenant('company_001').sql(
  'SELECT name FROM customers WHERE id = $1',
  [42]
)
```

## Trace database calls

If your app already uses OpenTelemetry, replace the registry creation above with this call to include your tracer. Rouga adds no required telemetry dependencies and omits SQL, parameter values and tenant IDs from its spans.

```js
import { trace } from '@opentelemetry/api'

const db = createRouga({ ...settings, tracer: trace.getTracer('example') })
```
