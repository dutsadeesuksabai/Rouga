import { fileURLToPath } from 'node:url'
import type { SQLInputValue } from 'node:sqlite'
import { RougaError, type Adapter, type ConnectionConfig } from '../types.js'

function location({ url, database }: ConnectionConfig): string {
  if (!url) {
    if (database) return database
    throw new RougaError('ERR_ROUGA_CONFIG', 'SQLite needs a database path or :memory:.')
  }

  if (/^sqlite:\/\/:memory:$/i.test(url)) return ':memory:'
  if (/^(sqlite|file):\/\//i.test(url)) {
    try {
      const file = new URL(url.replace(/^sqlite:/i, 'file:'))
      if (file.search || file.hash) throw new Error()
      return fileURLToPath(file)
    } catch {
      throw new RougaError('ERR_ROUGA_CONFIG', 'Use an absolute SQLite file URL or sqlite:./relative.db.')
    }
  }
  const path = url.replace(/^(sqlite|file):/i, '')
  if (!path) throw new RougaError('ERR_ROUGA_CONFIG', 'Empty SQLite path.')
  return path
}

export const sqlite: Adapter = async (config) => {
  const path = location(config)
  const { DatabaseSync } = await import('node:sqlite')
  const client = new DatabaseSync(path, config.options ?? {})
  return {
    client,
    sql(text, params) {
      const statement = client.prepare(text)
      // SQLite prepares just the first statement. Detect a second one before executing either.
      if (text.includes(';')) {
        const tail = text.slice(statement.sourceSQL.length)
        if (tail.replace(/--[^\n]*|\/\*[\s\S]*?\*\//g, '').trim()) {
          throw new RougaError(
            'ERR_ROUGA_SQL',
            'Use one SQLite statement per call or the native client.exec() for scripts.',
          )
        }
      }
      // Column metadata also handles CTEs, RETURNING and empty SELECT results.
      const method = statement.columns().length ? 'all' : 'run'
      if (params === undefined) return statement[method]()
      if (Array.isArray(params)) return statement[method](...params)
      return statement[method](params as Record<string, SQLInputValue>)
    },
    close: () => client.close(),
  }
}
