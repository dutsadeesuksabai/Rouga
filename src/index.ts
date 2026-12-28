import { loadConfig, normalizeConfig, normalizeName, parseConfig, readLimits, tenantId } from './config.js'
import { createConnection } from './connection.js'
import { createRoute } from './route.js'
import { readCircuit } from './circuit.js'
import { inside } from './transaction.js'
import { deadline } from './health.js'
import type { HealthOptions, HealthReport } from './types.js'
import { RougaError, type Connection, type ConnectionConfig, type Rouga, type RougaOptions } from './types.js'

export { loadConfig, parseConfig, RougaError }
export type { RougaTracer } from './telemetry.js'
export type {
  Adapter,
  CircuitOptions,
  ConnectionStats,
  HealthOptions,
  HealthReport,
  PoolStats,
  Connection,
  ConnectionConfig,
  DriverLoader,
  Params,
  QueueOptions,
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
  const defaults = readLimits(options)
  const circuit = readCircuit(options.circuit)
  const tracer = options.tracer
  if (options.tenants !== undefined &&
    (!options.tenants || typeof options.tenants !== 'object' || Array.isArray(options.tenants)))
    throw new RougaError('ERR_ROUGA_CONFIG', 'Expected a tenant mapping.')
  const tenants = new Map(Object.entries(options.tenants ?? {}).map(([id, name]) => [tenantId(id), normalizeName(name)]))
  const adapters = new Map(
    Object.entries(options.adapters ?? {}).map(([key, value]) => [key.trim().toLowerCase(), value]),
  )
  const handles = new Map<string, Connection>()
  const routes = new Set<Connection>()
  let shutdown: Promise<void> | undefined
  let configs: Map<string, ConnectionConfig> | undefined
  function configured() {
    if (configs) return configs
    const entries = readConnections(options)
    for (const target of tenants.values()) {
      if (!entries.has(target))
        throw new RougaError('ERR_ROUGA_CONFIG', 'A tenant references an unknown connection.')
    }
    const extra = new Map<string, string>()
    for (const [name, config] of entries) {
      for (const id of config.tenants ?? []) {
        if (tenants.has(id) || extra.has(id))
          throw new RougaError('ERR_ROUGA_CONFIG', 'A tenant ID may be configured only once.')
        extra.set(id, name)
      }
    }
    for (const [id, name] of extra) tenants.set(id, name)
    return (configs = entries)
  }

  function lookup<Client>(key: string): Connection<Client> {
    const cached = handles.get(key)
    if (cached) return cached as Connection<Client>
    const name = normalizeName(key)
    let handle = handles.get(name)
    if (!handle) {
      const config = configured().get(name)
      if (!config)
        throw new RougaError('ERR_ROUGA_NOT_FOUND', `No connection named ${name}. Check env.rouga.`)
      if (config.primary) {
        handle = createRoute(name, config, defaults, key => {
          if (configured().get(key)?.primary)
            throw new RougaError('ERR_ROUGA_CONFIG', 'Routes can only target physical connections.')
          return lookup(key)
        }, () => shutdown, inCallback)
        routes.add(handle)
      } else {
        handle = createConnection(name, config, adapters, defaults, config.circuit ?? circuit, tracer)
      }
      handles.set(name, handle)
    }
    return handle as Connection<Client>
  }

  const names = () => Array.from(configured().keys())

  function tenant<Client>(id: string): Connection<Client> {
    configured()
    const name = tenants.get(id)
    if (!name) throw new RougaError('ERR_ROUGA_TENANT', 'No connection configured for this tenant.')
    return lookup<Client>(name)
  }

  async function health(options?: HealthOptions): Promise<Record<string, HealthReport>> {
    const timeoutMs = deadline(options)
    const results = await Promise.all(names().map(async name => {
      try {
        return await lookup(name).health({ timeoutMs })
      } catch {
        return { name, driver: 'unknown', status: 'down', latencyMs: 0 } as const
      }
    }))
    return Object.fromEntries(results.map(report => [report.name, report]))
  }

  async function drain() {
    if (routes.size) await Promise.all(Array.from(routes, route => route.close()))
    const physical = Array.from(handles.values()).filter(h => !routes.has(h))
    const results = await Promise.allSettled(physical.map(handle => handle.close()))
    const failures = results.filter((result) => result.status === 'rejected').map((result) => result.reason)
    if (failures.length) throw new AggregateError(failures, 'Failed to close one or more Rouga connections.')
  }

  function inCallback() {
    for (const handle of handles.values()) if (inside(handle)) return true
    return false
  }

  function closeAll() {
    if (inCallback()) return Promise.reject(new RougaError('ERR_ROUGA_TRANSACTION',
      'Cannot close the registry inside a managed callback.'))
    return (shutdown ??= drain().finally(() => { shutdown = undefined }))
  }

  const stats = () => Object.fromEntries(names().map(name => [name, lookup(name).stats()]))
  return Object.assign(lookup, { names, tenant, health, stats, closeAll })
}

export const rouga = createRouga()
export default rouga
