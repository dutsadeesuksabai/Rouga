Start with the connection name, then check the driver and finally the server. Rouga reports configuration and usage errors through `RougaError.code`. Native driver failures carry the driver's own error details.

## Check a connection

For a PostgreSQL connection named `CRM`, run this as a standalone script from the directory containing `env.rouga`. The first check lists configured names without opening a database. The query then tests a round trip.

```js
import rouga, { RougaError } from 'rouga'

try {
  console.log(rouga.names())
  const crm = rouga('CRM')
  console.log(crm.driver)
  await crm.sql('SELECT 1')
  console.log('CRM query succeeded')
} catch (error) {
  console.error(error instanceof RougaError ? error.code : 'Driver failure')
  process.exitCode = 1
} finally {
  await rouga.closeAll()
}
```

Inspect driver details privately. Raw errors, configuration objects and connection URLs may contain credentials.

## Resolve an error code

| Code | What to check |
| --- | --- |
| `ERR_ROUGA_NAME` | Use ASCII letters, digits and single internal underscores. Replace `sales-eu` with `sales_eu`. |
| `ERR_ROUGA_NOT_FOUND` | Check `rouga.names()` and the process working directory. Define `ROUGA_CRM__DRIVER` or `ROUGA_CRM__URL` for a name like `CRM`. |
| `ERR_ROUGA_CONFIG` | Check the file path, field names, port range and JSON in `OPTIONS`. Review overrides for every configured name. |
| `ERR_ROUGA_DRIVER` | Use a [supported driver](../drivers/) or register an adapter. Set `DRIVER` explicitly for HTTPS endpoints. |
| `ERR_ROUGA_DEPENDENCY` | Install the optional driver package in your application and include it in the deployed dependencies. |
| `ERR_ROUGA_PARAMS` | Use an array for positional parameters or an object for named ones. See [parameter examples](../api/). |
| `ERR_ROUGA_SQL` | Check for empty SQL, null characters or multiple statements in a SQLite call. For a native-only adapter use `await rouga(name).connect`. |
| `ERR_ROUGA_TRANSACTION` | Check driver support and server rollbacks. Inside a callback, use the supplied transaction or client. Calling the same handle again or using an expired transaction fails. |
| `ERR_ROUGA_QUEUE_FULL` | All slots and waiting places are taken. Reduce incoming work or review `maxQueue`. |
| `ERR_ROUGA_QUEUE_TIMEOUT` | The job expired before it started. Review slow operations and `queueTimeoutMs`. |
| `ERR_ROUGA_TENANT` | [`db.tenant(id)` · `tenants`](../operations/#select-a-tenant) |
| `ERR_ROUGA_UNAVAILABLE` | [`primary` · `failover` · `health()`](../operations/#choose-where-queries-run) |
| `ERR_ROUGA_CIRCUIT_OPEN` | [`circuit` · `resetTimeoutMs` · `stats()`](../operations/#pause-requests-during-outages) |

## Why is my configuration missing?

The default file is `env.rouga` in the working directory. A missing default file is allowed for environment-only deployments. A custom path must be readable. Check the two underscores before the field name and use `USERNAME` for login credentials.

If you passed `connections` alone to `createRouga`, the registry uses only those entries. An existing registry also keeps the settings it loaded on first use. See [configuration sources](../configuration/).

## Why does connect work but the query fail?

A lazy pool can return before the first network request. Test the connection from the same runtime as your service. Verify the host, port, credentials, database permissions and trusted certificate chain. Check that an environment override for `OPTIONS` includes any required TLS settings.

If you see `connect is not a function`, remove the parentheses from Rouga's promise property.

```js
const pool = await rouga('CRM').connect
```

## Why is the process still running?

Check for unfinished queries, checked-out clients and extra registries. Release any borrowed connections, then await `closeAll()` on each registry. An `AggregateError` from shutdown contains individual failures in `error.errors`. See [pooling and shutdown](../pooling/).

## Report a reproducible problem

[Open a setup report](https://github.com/dutsadeesuksabai/Rouga/issues/new?template=field-report.yml) with the Node.js, Rouga and driver versions, a minimal example and the observed error code. Replace hostnames, credentials, connection URLs and private data with placeholders.
