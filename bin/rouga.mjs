#!/usr/bin/env node
import { createRouga } from 'rouga'
import pkg from '../package.json' with { type: 'json' }

const help = `Rouga selects a database by name in Node.js.

  npx rouga@latest     Check stock in two in-memory SQLite databases
  npx rouga demo       Run the same demo explicitly
  npx rouga --help     Show this help
  npx rouga --version  Show the installed version`

async function demo() {
  // A programmatic registry keeps this demo independent of the caller's env.rouga.
  const rouga = createRouga({ connections: { BANGKOK: ':memory:', CHIANG_MAI: ':memory:' } })
  const sku = 'COFFEE-01'
  const select = 'SELECT stock FROM inventory WHERE sku = ?'
  try {
    for (const [store, stock] of [['BANGKOK', 12], ['CHIANG_MAI', 8]]) {
      await rouga(store).sql('CREATE TABLE inventory (sku TEXT PRIMARY KEY, stock INTEGER)')
      await rouga(store).sql('INSERT INTO inventory VALUES (?, ?)', [sku, stock])
    }
    const [[bangkok], [chiangMai]] = await Promise.all([
      rouga('BANGKOK').sql(select, [sku]),
      rouga('CHIANG_MAI').sql(select, [sku]),
    ])

    console.log(`Rouga demo | Two in-memory SQLite databases
Stock for SKU ${sku}

  BANGKOK     ${bangkok.stock} units
  CHIANG_MAI   ${chiangMai.stock} units
  Total       ${bangkok.stock + chiangMai.stock} units

Try it in your app with npm install rouga

  # env.rouga
  ROUGA_BANGKOK__URL=sqlite::memory:

  // app.mjs
  import rouga from 'rouga'
  console.log(await rouga('BANGKOK').sql('SELECT ? AS sku', ['${sku}']))
  await rouga.closeAll()

Run node app.mjs`)
  } finally {
    await rouga.closeAll()
  }
}

const [command = 'demo', ...extra] = process.argv.slice(2)
if (!extra.length && command === 'demo') {
  await demo()
} else if (!extra.length && ['--version', '-v', 'version'].includes(command)) {
  console.log(pkg.version)
} else if (!extra.length && ['--help', '-h', 'help'].includes(command)) {
  console.log(help)
} else {
  console.error(`Unknown command or extra arguments.\n\n${help}`)
  process.exitCode = 1
}
