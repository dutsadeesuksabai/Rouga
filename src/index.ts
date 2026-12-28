import { checkLimit, loadConfig, normalizeConfig, normalizeName, parseConfig } from './config.js'
import { createConnection } from './connection.js'
import { RougaError, type Connection, type ConnectionConfig, type Rouga, type RougaOptions } from './types.js'

export { loadConfig, parseConfig, RougaError }
export type {
  Adapter,
  Connection,
  ConnectionConfig,
  DriverLoader,
  Params,
  Rouga,
  RougaErrorCode,
  RougaOptions,
  Session,
  Transaction,
} from './types.js'

function readConnections(options: RougaOptions) {
  const { connections, env, file } = options
  const configs = new Map<string, ConnectionConfig>()
  if (file !== false && (!connections || file !== undefined)) {
    for (const entry of Object.entries(loadConfig(file, env))) configs.set(...entry)
  } else if (env || file === false) {
    for (const entry of Object.entries(parseConfig('', env ?? process.env))) configs.set(...entry)
  }
  const seen = new Set<string>()
  for (const [key, value] of Object.entries(connections ?? {})) {
    const name = normalizeName(key)
    if (seen.has(name)) throw new RougaError('ERR_ROUGA_CONFIG', `Duplicate connection name: ${name}.`)
    seen.add(name)
    const config = normalizeConfig(value)
    // A later change to options.database must not redirect a lazy open or reopen.
    // Retain driver objects (credential providers, buffers, etc.) as option values.
    if (config.options) config.options = { ...config.options }
    configs.set(name, config)
  }
  return configs
}

/** Create an isolated registry. No file I/O or connections until first use. */
export function createRouga(options: RougaOptions = {}): Rouga {
  const limit = checkLimit(options.maxConcurrency)
  const adapters = new Map(
    Object.entries(options.adapters ?? {}).map(([key, value]) => [key.trim().toLowerCase(), value]),
  )
  const handles = new Map<string, Connection>()
  let configs: Map<string, ConnectionConfig> | undefined
  const configured = () => (configs ??= readConnections(options))

  function lookup<Client>(key: string): Connection<Client> {
    const cached = handles.get(key)
    if (cached) return cached as Connection<Client>
    const name = normalizeName(key)
    let handle = handles.get(name)
    if (!handle) {
      const config = configured().get(name)
      if (!config)
        throw new RougaError('ERR_ROUGA_NOT_FOUND', `No connection named ${name}. Check env.rouga.`)
      handle = createConnection(name, config, adapters, config.maxConcurrency ?? limit)
      handles.set(name, handle)
    }
    return handle as Connection<Client>
  }

  async function closeAll() {
    const results = await Promise.allSettled(Array.from(handles.values(), (handle) => handle.close()))
    const failures = results.filter((result) => result.status === 'rejected').map((result) => result.reason)
    if (failures.length) throw new AggregateError(failures, 'Failed to close one or more Rouga connections.')
  }

  return Object.assign(lookup, { names: () => Array.from(configured().keys()), closeAll })
}

export const rouga = createRouga()
export default rouga
