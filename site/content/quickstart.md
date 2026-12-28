Query multiple databases by name in one Node.js app. Rouga reuses your driver pools and keeps each database’s SQL syntax.

## Try the demo

Run this in a terminal with Node.js 22.16 or newer on the 22.x line, or Node.js 24+. You don’t need a database server.

```sh
npx rouga@latest
```

`@latest` selects the latest npm release. Since Rouga 0.2.3, the demo runs by default. The `demo` command still works. Run `npx rouga@latest --help` for CLI help or `npx rouga@latest --version` to check the version.

The demo looks up one product in two separate in-memory SQLite databases. It ignores your application settings and discards the data when it exits.

```text
Stock for SKU COFFEE-01

  BANGKOK     12 units
  CHIANG_MAI   8 units
  Total       20 units
```

You may see an experimental SQLite warning on some Node.js versions.

## Install Rouga

Install only the drivers you need. For [SQL Server](./sql-server/), [PostgreSQL](./postgresql/) and [MySQL](./mysql/) together, run this in your project.

```sh
npm install rouga mssql pg mysql2
```

The core has no required runtime dependencies. It includes TypeScript declarations and supports ESM and CommonJS. See [all 15 adapters](./drivers/) for other databases and cloud services.

## Name your connections

Create `env.rouga` in the directory where you run Node. Add it to `.gitignore` first. Replace the example hosts and database names with your own.

```dotenv
ROUGA_ERP__DRIVER=mssql
ROUGA_ERP__HOST=sql.example.com
ROUGA_ERP__DATABASE=orders
ROUGA_ERP__OPTIONS='{"options":{"encrypt":true}}'

ROUGA_CRM__DRIVER=pg
ROUGA_CRM__HOST=pg.example.com
ROUGA_CRM__DATABASE=customers
ROUGA_CRM__OPTIONS='{"ssl":true}'

ROUGA_BILLING__DRIVER=mysql
ROUGA_BILLING__HOST=mysql.example.com
ROUGA_BILLING__DATABASE=billing
ROUGA_BILLING__OPTIONS='{"ssl":{"rejectUnauthorized":true}}'
```

Set `ROUGA_ERP__USERNAME` and `ROUGA_ERP__PASSWORD` in your deployment environment. Repeat for `CRM` and `BILLING`. These examples assume trusted server certificates. You can also [use connection URLs and driver options](./configuration/).

## Query all three

Save this as `check.mjs`. Each driver binds the same number using its own syntax. No tables are required.

```js
import rouga from 'rouga'

const id = 42
try {
  const results = await Promise.all([
    rouga('ERP').sql('SELECT @id AS id', { id }),
    rouga('CRM').sql('SELECT $1::int AS id', [id]),
    rouga('BILLING').sql('SELECT ? AS id', [id]),
  ])
  console.log(results.map(([row]) => row.id))
} finally {
  await rouga.closeAll()
}
```

Run `node check.mjs`. Expect `[42, 42, 42]`. If a connection fails, [diagnose each driver separately](./troubleshooting/).

## Next steps

In an API server, reuse the registry across requests. Close it once when the server shuts down. The [multi-database guide](./multi-database/) shows how to build a customer summary and handle partial failures.
