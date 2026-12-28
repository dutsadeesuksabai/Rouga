A support dashboard needs orders from SQL Server, a profile from PostgreSQL and a balance from MySQL. You can query the three databases concurrently in one Node.js process and combine the results in JavaScript.

## Map the three systems

Start with the [Quickstart settings](../#name-your-connections). Use a fixed connection name per system and pass only customer values from your application.

| Connection | Database | Driver | Bound input |
| --- | --- | --- | --- |
| `ERP` | [SQL Server](../sql-server/) | `mssql` | `@id` |
| `CRM` | [PostgreSQL](../postgresql/) | `pg` | `$1` |
| `BILLING` | [MySQL](../mysql/) | `mysql2` | `?` |

This example assumes a shared integer customer ID. If the systems use different identifiers, resolve those first. Verify that the caller can view the customer before fetching the records.

## Combine independent reads

The following example assumes an orders table, a customers table and one account per customer. Adjust the selected columns for your schema.

```js
import rouga from 'rouga'

export async function customerSummary(id) {
  const [orders, profiles, accounts] = await Promise.all([
    rouga('ERP').sql(
      'SELECT COUNT(*) AS total FROM orders WHERE customer_id = @id',
      { id }
    ),
    rouga('CRM').sql('SELECT name FROM customers WHERE id = $1', [id]),
    rouga('BILLING').sql(
      'SELECT balance FROM accounts WHERE customer_id = ?', [id]
    ),
  ])

  return {
    orderCount: orders[0].total,
    customer: profiles[0] ?? null,
    balance: accounts[0]?.balance ?? null,
  }
}
```

Each name opens its own pool on demand. Reuse this module across requests. Keep money in the precision that your driver returns. A missing account and a zero balance have different meanings.

## Handle partial failures

`Promise.all` rejects if any query fails. Other reads may finish after the rejection. If the dashboard can display incomplete data, collect each outcome separately. Here is a connectivity check that needs no tables.

```js
import rouga from 'rouga'

const names = ['ERP', 'CRM', 'BILLING']
const checks = await Promise.allSettled(
  names.map(async name => rouga(name).sql('SELECT 1 AS ok'))
)
for (const [i, result] of checks.entries()) {
  console.log(names[i], result.status === 'fulfilled' ? 'ready' : 'unavailable')
}
```

The async callback also catches configuration failures during lookup. In a standalone script, wrap the check in `try` and call `await rouga.closeAll()` in `finally`.

## Understand consistency

Three reads can observe different points in time. Rouga does not translate SQL, join tables across servers or coordinate a distributed transaction. For an atomic update within one database, [reserve a single native connection](../pooling/#keep-a-transaction-on-one-connection). For cross-system writes, design a separate consistency and recovery strategy.

## Choose between Rouga and native drivers

A single `pg.Pool` may already cover an application that only uses PostgreSQL. Rouga is useful when your app needs to look up different drivers by name, keep separate settings per deployment and close them together. If you need entity mapping or schema migrations, evaluate an ORM alongside your database requirements.
