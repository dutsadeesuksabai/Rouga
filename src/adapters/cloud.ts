import { isIPv6 } from 'node:net'
import { named } from '../params.js'
import { RougaError, type Adapter, type ConnectionConfig } from '../types.js'
import { openPostgres } from './sql.js'

function authority({ host, port }: ConnectionConfig): string | undefined {
  if (!host) return undefined
  if (/[\\/@?#\s]/.test(host)) {
    throw new RougaError('ERR_ROUGA_CONFIG', 'Use a hostname or IP address in host. Put a full URL in url.')
  }
  if (isIPv6(host)) host = `[${host}]`
  return port ? `${host}:${port}` : host
}

function endpoint(config: ConnectionConfig, scheme = 'https'): string | undefined {
  if (config.url) return config.url
  const host = authority(config)
  return host && `${scheme}://${host}`
}

// Only probe a table the application explicitly names. Never enumerate a project.
function probeTable(value: unknown): string | undefined {
  if (value === undefined) return
  if (typeof value !== 'string' || !value.trim() || /[\\/?#%]|^\.\.?$/.test(value.trim())) {
    throw new RougaError('ERR_ROUGA_CONFIG', 'Set options.healthTable to a single table name.')
  }
  return value.trim()
}

export const cloudAdapters: Record<string, Adapter> = {
  neon: (config, load) => openPostgres(config, load, '@neondatabase/serverless'),

  async libsql(config, load) {
    const settings = { url: endpoint(config, 'libsql'), authToken: config.password, ...config.options }
    if (!settings.url) throw new RougaError('ERR_ROUGA_CONFIG', 'libSQL needs a URL or host.')
    const { createClient } = await load('@libsql/client')
    const client = createClient(settings)
    return {
      client,
      async sql(sql, args = []) {
        const result = await client.execute({ sql, args })
        return result.columns.length ? result.rows : result
      },
      close: () => client.close(),
    }
  },

  async planetscale(config, load) {
    const { url, username, password, options } = config
    const settings = { url, host: authority(config), username, password, ...options }
    if (!settings.url && !settings.host)
      throw new RougaError('ERR_ROUGA_CONFIG', 'PlanetScale needs a URL or host.')
    const { connect } = await load('@planetscale/database')
    const client = connect(settings)
    return {
      client,
      async sql(text, params) {
        // The v2 HTTP driver treats its second argument as execution options.
        if (params && Object.keys(params).length) {
          throw new RougaError(
            'ERR_ROUGA_PARAMS',
            'PlanetScale HTTP does not bind parameters. Use the mysql driver for parameterized queries.',
          )
        }
        const result = await client.execute(text)
        return result.fields.length ? result.rows : result
      },
    }
  },

  async clickhouse(config, load) {
    const { username, password, database, options } = config
    const { createClient } = await load('@clickhouse/client')
    const client = createClient({ url: endpoint(config), username, password, database, ...options })
    return {
      client,
      async sql(query, params) {
        const result = await client.query({ query, query_params: named(params), format: 'JSONEachRow' })
        return result.json()
      },
      close: () => client.close(),
    }
  },

  async bigquery(config, load) {
    const { BigQuery } = await load('@google-cloud/bigquery')
    const client = new BigQuery({ apiEndpoint: endpoint(config), ...config.options })
    return {
      client,
      async sql(query, params) {
        const [rows] = await client.query({ query, params })
        return rows
      },
    }
  },

  async mongodb(config, load) {
    const url = endpoint(config, 'mongodb')
    if (!url) throw new RougaError('ERR_ROUGA_CONFIG', 'MongoDB needs a URL or host.')
    const { username, password = '', database, options } = config
    const { MongoClient } = await load('mongodb')
    const client = new MongoClient(url, {
      ...(username !== undefined && { auth: { username, password } }),
      ...(database !== undefined && { dbName: database }),
      ...options,
    })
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
    return { client, ping: () => client.db().command({ ping: 1 }), close: () => client.close() }
  },

  async redis({ url, host, port, username, password, database, options }, load) {
    if (database !== undefined && (!/^\d+$/.test(database) || !Number.isSafeInteger(Number(database)))) {
      throw new RougaError('ERR_ROUGA_CONFIG', 'Redis database must be a non-negative integer.')
    }
    const { createClient } = await load('redis')
    const client = createClient({
      url,
      username,
      password,
      ...(database !== undefined && { database: Number(database) }),
      ...options,
      // A bad endpoint must reject connect() instead of retrying forever.
      socket: { host, port, reconnectStrategy: false, ...options?.socket },
    })
    let connected = false
    client.on('error', () => {
      if (connected && client.listenerCount('error') === 1) {
        process.emitWarning('Redis socket error. Attach an error listener to the client for details.')
      }
    })
    await client.connect()
    connected = true
    return { client, ping: () => client.ping(), close: () => client.isOpen && client.close() }
  },

  async dynamodb(config, load) {
    const { healthTable, ...options } = config.options ?? {}
    const table = probeTable(healthTable)
    const { DynamoDBClient, DescribeTableCommand } = await load('@aws-sdk/client-dynamodb')
    const client = new DynamoDBClient({ endpoint: endpoint(config), ...options })
    return {
      client,
      ping: table ? async () => {
        const { Table } = await client.send(new DescribeTableCommand({ TableName: table }))
        return Table?.TableStatus === 'ACTIVE' || Table?.TableStatus === 'UPDATING'
      } : undefined,
      close: () => client.destroy(),
    }
  },

  async supabase(config, load) {
    const { key = config.password, healthTable, ...options } = config.options ?? {}
    const table = probeTable(healthTable)
    const url = endpoint(config)
    if (!url || typeof key !== 'string' || !key) {
      throw new RougaError(
        'ERR_ROUGA_CONFIG',
        'Supabase needs a URL or host and an API key in options.key or password.',
      )
    }
    const { createClient } = await load('@supabase/supabase-js')
    const client = createClient(url, key, options)
    return {
      client,
      ping: table ? async () => {
        const { error } = await client.from(table).select('*', { head: true }).limit(1)
        return !error
      } : undefined,
      async close() {
        try {
          if (!options.accessToken) await client.auth.stopAutoRefresh()
        } finally {
          // Disconnecting an unused Realtime socket starts a 10s timer in the SDK.
          if (client.getChannels().length || client.realtime.connectionState() !== 'closed') {
            await client.removeAllChannels()
          }
        }
      },
    }
  },
}
