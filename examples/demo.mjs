import { fileURLToPath } from 'node:url'
import { createRouga } from 'rouga'

// Keep the demo independent of the application's real credentials.
const file = fileURLToPath(new URL('../env.rouga.example', import.meta.url))
const rouga = createRouga({ file, env: {} })
try {
  const orders = rouga('DTBSQL1 ')
  const audit = rouga('AUDIT')
  await Promise.all([
    orders.sql('CREATE TABLE Test (id INTEGER PRIMARY KEY, label TEXT)'),
    audit.sql('CREATE TABLE events (order_id INTEGER, action TEXT)'),
  ])
  await orders.sql('INSERT INTO Test VALUES (?, ?)', [42, 'coffee'])
  const [order] = await orders.sql('SELECT * FROM Test WHERE id = ?', [42])
  await audit.sql('INSERT INTO events VALUES (:id, :action)', { id: order.id, action: 'created' })

  const connection = await audit.connect
  console.table(await rouga('dtbsql1').sql('SELECT * FROM Test'))
  console.table(connection.prepare('SELECT * FROM events').all())
} finally {
  await rouga.closeAll()
}
