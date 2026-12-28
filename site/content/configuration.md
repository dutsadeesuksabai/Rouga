Give each database a name in `env.rouga`. Your application can then call `rouga('CRM')` in every environment while each deployment supplies its own connection settings.

## Define a connection

Create `env.rouga` in the directory where you start Node.js. Add it to `.gitignore` before entering credentials. For a connection you can try without a server, use the built-in SQLite driver.

```dotenv
ROUGA_LOCAL__URL=sqlite::memory:
```

Run this script from the same directory. It prints a row containing `42`.

```js
import rouga from 'rouga'

try {
  const rows = await rouga('LOCAL').sql('SELECT ? AS id', [42])
  console.log(rows)
} finally {
  await rouga.closeAll()
}
```

The format is `ROUGA_<NAME>__<FIELD>`. Use **two underscores** before the field. Names can contain ASCII letters, digits and single underscores between words. Lookups ignore case and trim surrounding whitespace, so `' sales_eu '` and `'SALES_EU'` select the same handle.

## Choose a URL or separate fields

These two entries show different ways to configure a PostgreSQL database. Pick one for your app. Using both names creates two independent pools on first use.

```dotenv
ROUGA_CRM__URL="postgresql://db.example.com:5432/customers?user=reader"
ROUGA_CRM__MAX_CONCURRENCY=2
ROUGA_CRM__MAX_QUEUE=20
ROUGA_CRM__QUEUE_TIMEOUT_MS=500
ROUGA_CRM__OPTIONS='{"max":4,"ssl":true}'

ROUGA_REPORTS__DRIVER=pg
ROUGA_REPORTS__HOST=db.example.com
ROUGA_REPORTS__PORT=5432
ROUGA_REPORTS__DATABASE=customers
ROUGA_REPORTS__USERNAME=reader
ROUGA_REPORTS__OPTIONS='{"max":4,"ssl":true}'
```

Supply credentials in the deployment environment. For `REPORTS`, set `ROUGA_REPORTS__PASSWORD`. For `CRM`, set `ROUGA_CRM__URL` to the complete URL with percent-encoded credentials. The `pg` driver can ignore a separate password when it parses a URL. Quote file values containing spaces or `#`.

| Field | Value |
| --- | --- |
| `DRIVER` | An [adapter name](../drivers/) such as `pg`, `mysql` or `mssql`. An explicit driver takes priority over the URL scheme. |
| `URL` | A supported connection string. For an HTTPS service, specify its driver too. |
| `HOST` and `PORT` | A hostname and an integer port from 1 to 65535. |
| `USERNAME` and `PASSWORD` | Driver credentials. Use `USERNAME` for the login field. |
| `DATABASE` | A database name, SQLite path or Oracle service name. |
| `OPTIONS` | A JSON object containing driver-specific settings such as pool limits and TLS options. |
| `MAX_CONCURRENCY` | A positive integer that limits [concurrent work](../pooling/#limit-concurrent-work) for this name. |
| `MAX_QUEUE` | Maximum number of waiting jobs. Set it to `0` to reject new work when all slots are busy. |
| `QUEUE_TIMEOUT_MS` | Maximum wait for a slot in milliseconds, from `1` to `2147483647`. |

## Control configuration precedence

The default registry reads the optional `env.rouga` file and applies matching `process.env` fields on top. It takes this snapshot on the first lookup or call to `names()`. Rouga leaves the process environment unchanged.

- An environment field replaces the entire file field. If you override `OPTIONS` with `{"max":8}`, the previous `ssl` setting disappears too. Include all required settings in the replacement.
- An entry in `connections` replaces the entire matching connection when combined with other sources. This also replaces its credentials.
- Avoid specifying competing hosts or credentials in a URL, fields and options. Each driver handles overlaps differently.

## Select a configuration source

Import `createRouga` from `rouga` to build a separate registry.

| Registry | Reads from |
| --- | --- |
| `createRouga()` | Default file plus process environment |
| `createRouga({ file: false })` | Process environment only |
| `createRouga({ file: './test.env', env: {} })` | A required custom file only |
| `createRouga({ connections })` | Explicit entries only |

Programmatic `options` can carry values such as a certificate buffer. For TLS, use the settings and trusted certificate authorities required by your provider. See the [driver reference](../drivers/) for package names and the [pooling guide](../pooling/) for rotating credentials.
