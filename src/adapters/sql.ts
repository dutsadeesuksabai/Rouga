import type { EventEmitter } from 'node:events'
import { named, positional } from '../params.js'
import { RougaError, type Adapter, type ConnectionConfig, type DriverLoader, type Params, type Session } from '../types.js'

function credentials({ username, password }: ConnectionConfig) {
  return {
    ...(username !== undefined && { user: username }),
    ...(password !== undefined && { password }),
  }
}

function fields(config: ConnectionConfig) {
  const { host, port, database } = config
  return {
    ...credentials(config),
    ...(host !== undefined && { host }),
    ...(port !== undefined && { port }),
    ...(database !== undefined && { database }),
  }
}

// Invalid URL errors can carry a copy of the entire input, including secrets.
function invalidUrl(): never {
  throw new RougaError('ERR_ROUGA_CONFIG', 'Invalid database URL. Check the scheme and URL encoding.')
}

function nativeUrl(value: string) {
  return URL.canParse(value) && !value.includes('#') ? value : invalidUrl()
}

function readUrl(value: string, schemes: string[]) {
  try {
    const url = new URL(value)
    if (!schemes.includes(url.protocol) || !url.hostname || url.hash) throw new Error()
    const database = decodeURIComponent(url.pathname.slice(1))
    return {
      url,
      host: url.hostname.replace(/^\[|\]$/g, ''),
      auth: {
        ...(url.username && { user: decodeURIComponent(url.username) }),
        ...(url.password && { password: decodeURIComponent(url.password) }),
      },
      address: {
        ...(url.port && { port: Number(url.port) }),
        ...(database && { database }),
      },
    }
  } catch {
    invalidUrl()
  }
}

// A pool may emit errors between queries. Let applications subscribe to details
// on the native pool, but keep the fallback warning free of connection data.
function watchPool(pool: EventEmitter, driver: string) {
  pool.on('error', () => {
    if (pool.listenerCount('error') === 1) {
      process.emitWarning(`Rouga: ${driver} pool error. Attach an error listener to the pool for details.`)
    }
  })
}

// The same binder and result mapping work on a pool and a pinned connection.
function pooledSql(
  pool: any,
  driver: 'pg' | 'mysql' | 'mssql',
  query: (target: any, text: string, params?: Params) => Promise<any>,
): Pick<Session, 'sql' | 'transaction'> {
  const pg = driver === 'pg'
  const mssql = driver === 'mssql'
  return {
    sql: query.bind(null, pool),
    async transaction(work) {
      const tx = mssql ? pool.transaction() : pg ? await pool.connect() : await pool.getConnection()
      let reusable = false
      let aborted = false
      let fault: Error | undefined
      // SQL Server can roll back automatically. A checked-out pg client no longer
      // has its pool's error listener, including while the callback awaits other work.
      const onAbort = () => { aborted = true }
      const onError = (error: Error) => { fault = error }
      if (mssql) tx.on('rollback', onAbort)
      else tx.on('error', onError)
      try {
        if (pg) await tx.query('BEGIN')
        else if (mssql) await tx.begin()
        else await tx.beginTransaction()
        let result
        try {
          result = await work({ sql: query.bind(null, tx) })
          if (fault) throw fault
        } catch (error) {
          if (!aborted) {
            try {
              if (pg) await tx.query('ROLLBACK')
              else await tx.rollback()
              reusable = true
            } catch (rollbackError) {
              throw new AggregateError([error, rollbackError], 'Failed to roll back the transaction.')
            }
          }
          throw error
        }
        // A failed COMMIT has an uncertain outcome. Never replay it or report success.
        if (pg) aborted = (await tx.query('COMMIT'))?.command === 'ROLLBACK'
        else if (!aborted) await tx.commit()
        reusable = true
        if (aborted) throw new RougaError('ERR_ROUGA_TRANSACTION', 'The server rolled back the transaction.')
        return result
      } finally {
        // mssql owns checkout, discard and release through its Transaction object.
        if (mssql) tx.removeListener('rollback', onAbort)
        else {
          tx.removeListener('error', onError)
          if (pg) tx.release(!reusable || !!fault)
          else if (reusable && !fault) await tx.release()
          else await tx.destroy()
        }
      }
    },
  }
}

export async function openPostgres(
  config: ConnectionConfig,
  load: DriverLoader,
  specifier = 'pg',
): Promise<Session> {
  const { Pool } = await load(specifier)
  const client = new Pool({
    ...(config.url && { connectionString: nativeUrl(config.url) }),
    ...fields(config),
    ...config.options,
  })
  watchPool(client, specifier)
  return {
    client,
    poolStats() {
      const { totalCount: total, idleCount: idle, waitingCount: waiting } = client
      // Non-idle clients include any whose startup handshake is in progress.
      return { total, idle, busy: total - idle, waiting }
    },
    ...pooledSql(client, 'pg', async (target, text, params) => {
      const result = await target.query(text, positional(params))
      return result.fields?.length === 0 ? result : (result.rows ?? result)
    }),
    close: () => client.end(),
  }
}

function mariaUrl(value: string) {
  const { url, host, auth, address } = readUrl(value, ['mariadb:'])
  const settings: Record<string, unknown> = Object.create(null)
  for (const [key, option] of url.searchParams) {
    if (key === '__proto__' || key === 'prototype' || key === 'constructor') {
      throw new RougaError('ERR_ROUGA_CONFIG', 'Invalid MariaDB option name.')
    }
    settings[key] = option === 'true' ? true : option === 'false' ? false : option
  }
  return { ...settings, host, ...auth, ...address }
}

function mysqlFamily(maria: boolean): Adapter {
  return async (config, load) => {
    const { createPool } = await load(maria ? 'mariadb' : 'mysql2/promise')
    const url = config.url && (maria ? mariaUrl(config.url) : { uri: nativeUrl(config.url) })
    const client = createPool({ ...url, ...fields(config), ...config.options })
    return {
      client,
      // mysql2 exposes pool events but no public aggregate counters.
      poolStats: maria ? () => ({
        total: client.totalConnections(),
        idle: client.idleConnections(),
        busy: client.activeConnections(),
        waiting: client.taskQueueSize(),
      }) : undefined,
      ...pooledSql(client, 'mysql', async (target, text, params) => {
        const values = positional(params)
        const result = values.length ? await target.execute(text, values) : await target.query(text)
        // mysql2 wraps the result with column metadata. MariaDB returns it directly.
        return maria ? result : result[0]
      }),
      close: () => client.end(),
    }
  }
}

function mssqlUrl(value: string, Pool: { parseConnectionString(value: string): Record<string, any> }) {
  if (!/^[a-z][a-z\d+.-]*:\/\//i.test(value)) {
    try {
      return Pool.parseConnectionString(value)
    } catch {
      throw new RougaError('ERR_ROUGA_CONFIG', 'Invalid SQL Server connection string.')
    }
  }
  const { url, host, auth, address } = readUrl(value, ['mssql:', 'sqlserver:'])
  const options: Record<string, boolean> = {}
  for (const [key, option] of url.searchParams) {
    const name = ['encrypt', 'trustServerCertificate', 'useUTC'].find(
      (k) => k.toLowerCase() === key.toLowerCase(),
    )
    if (!name || !/^(true|false)$/i.test(option)) {
      throw new RougaError(
        'ERR_ROUGA_CONFIG',
        'Unsupported SQL Server URL option. Use native options instead.',
      )
    }
    options[name] = option.toLowerCase() === 'true'
  }
  return { server: host, ...auth, ...address, options }
}

const mssql: Adapter = async (config, load) => {
  const { ConnectionPool } = await load('mssql')
  const { host, ...rest } = fields(config)
  const parsed = config.url ? mssqlUrl(config.url, ConnectionPool) : undefined
  // A global sql.connect() would share a single pool across different names.
  const client = new ConnectionPool({
    ...parsed,
    ...rest,
    ...(host !== undefined && { server: host }),
    ...config.options,
    options: { ...parsed?.options, ...config.options?.options },
  })
  watchPool(client, 'mssql')
  try {
    await client.connect()
  } catch (error) {
    try {
      await client.close()
    } catch {
      /* Preserve the connection failure. */
    }
    throw error
  }
  return {
    client,
    poolStats: () => ({
      total: client.size,
      idle: client.available,
      busy: client.borrowed,
      waiting: client.pending,
    }),
    ...pooledSql(client, 'mssql', async (target, text, params) => {
      const request = target.request()
      for (const [key, value] of Object.entries(named(params))) {
        request.input(key, value)
      }
      const result = await request.query(text)
      return result.recordset ?? result
    }),
    close: () => client.close(),
  }
}

function oracleSettings(config: ConnectionConfig) {
  if (config.url && /^oracle(?:db)?:\/\//i.test(config.url)) {
    const { url, auth } = readUrl(config.url, ['oracle:', 'oracledb:'])
    return { ...auth, connectString: url.host + url.pathname + url.search }
  }
  // Preserve Easy Connect strings and TNS aliases exactly as supplied.
  if (config.url) return { connectString: config.url }
  if (!config.host) return {}
  const host = config.host.includes(':') && !config.host.startsWith('[') ? `[${config.host}]` : config.host
  const port = config.port ? `:${config.port}` : ''
  const service = config.database ? `/${config.database}` : ''
  return { connectString: host + port + service }
}

const oracle: Adapter = async (config, load) => {
  const driver = await load('oracledb')
  const client = await driver.createPool({
    ...oracleSettings(config),
    ...credentials(config),
    ...config.options,
  })
  async function borrow(work: (connection: any) => Promise<unknown>) {
    const connection = await client.getConnection()
    try {
      return await work(connection)
    } finally {
      await connection.close()
    }
  }
  return {
    client,
    poolStats() {
      const { connectionsOpen: total, connectionsInUse: busy } = client
      return { total, busy, idle: total - busy }
    },
    ping: () => borrow(connection => connection.ping()),
    sql: (text, params) => borrow(async connection => {
      const result = await connection.execute(text, params ?? [], {
        outFormat: driver.OUT_FORMAT_OBJECT,
        autoCommit: true,
      })
      return result.rows ?? result
    }),
    close: () => client.close(),
  }
}

export const sqlAdapters: Record<string, Adapter> = {
  postgres: openPostgres,
  mysql: mysqlFamily(false),
  mariadb: mysqlFamily(true),
  mssql,
  oracle,
}
