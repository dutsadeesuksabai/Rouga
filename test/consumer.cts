import rouga = require('rouga')
import { createRouga, type ConnectionConfig, type RougaError } from 'rouga'

const config: ConnectionConfig = { driver: 'sqlite', database: ':memory:' }
const db: rouga.Rouga = createRouga({ connections: { test: config } })
const pinned: Promise<number> = db('test').transaction((tx: rouga.Transaction) => 42)
// @ts-expect-error A callback must be provided.
db('test').transaction()
const version: Promise<number> = db<{ version: number }>('test').withClient(pool => pool.version)
const rows: Promise<{ n: number }[]> = db('test').sql('SELECT 1 AS n')
const getError = (error: RougaError) => error.code
rouga('test').close()
