import { sqlAdapters } from './adapters/sql.js'
import { cloudAdapters } from './adapters/cloud.js'
import { sqlite } from './adapters/sqlite.js'
import { RougaError, type Adapter, type ConnectionConfig, type DriverLoader } from './types.js'

const builtins = new Map<string, Adapter>(Object.entries({ ...sqlAdapters, ...cloudAdapters, sqlite }))
const aliases = new Map(
  Object.entries({
    pg: 'postgres',
    postgresql: 'postgres',
    cockroachdb: 'postgres',
    cockroach: 'postgres',
    mysql2: 'mysql',
    sqlserver: 'mssql',
    oracledb: 'oracle',
    sqlite3: 'sqlite',
    file: 'sqlite',
    mongo: 'mongodb',
    'mongodb+srv': 'mongodb',
    rediss: 'redis',
    turso: 'libsql',
  }),
)
const nativeOnly = new Set(['mongodb', 'redis', 'dynamodb', 'supabase'])
const transactional = new Set(['postgres', 'neon', 'mssql', 'mysql', 'mariadb', 'sqlite'])

export function resolveAdapter(config: ConnectionConfig, custom: Map<string, Adapter>) {
  const scheme = config.url?.match(/^([a-z][a-z0-9+.-]*):/i)?.[1].toLowerCase()
  const key = config.driver ?? (config.url === ':memory:' ? 'sqlite' : scheme)
  if (!key) {
    throw new RougaError('ERR_ROUGA_DRIVER', 'Set a driver or supply a URL with a database scheme.')
  }
  const driver = custom.has(key) ? key : (aliases.get(key) ?? key)
  const adapter = custom.get(driver) ?? builtins.get(driver)
  if (typeof adapter !== 'function') {
    throw new RougaError(
      'ERR_ROUGA_DRIVER',
      'Unknown database driver. Set an explicit driver or register an adapter.',
    )
  }
  return {
    driver,
    adapter,
    clientOnly: !custom.has(driver) && nativeOnly.has(driver),
    canTransact: custom.has(driver) || transactional.has(driver),
  }
}

// Only adapter code supplies module specifiers. Config strings are never imported.
export const loadDriver: DriverLoader = async (specifier) => {
  try {
    const module = await import(specifier)
    return module.default ?? module
  } catch (error) {
    const dependency = specifier
      .split('/')
      .slice(0, specifier.startsWith('@') ? 2 : 1)
      .join('/')
    if (
      error instanceof Error &&
      (error as NodeJS.ErrnoException).code === 'ERR_MODULE_NOT_FOUND' &&
      error.message.includes(`'${dependency}'`)
    ) {
      throw new RougaError(
        'ERR_ROUGA_DEPENDENCY',
        `Missing driver. Install it with npm install ${dependency}.`,
      )
    }
    throw error
  }
}
