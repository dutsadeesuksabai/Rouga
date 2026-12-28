import { readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import { deadline } from './health.js'
import { readCircuit } from './circuit.js'
import { RougaError, type ConnectionConfig, type QueueOptions } from './types.js'

const textFields = ['driver', 'url', 'host', 'username', 'password', 'database'] as const
const limitFields = ['maxConcurrency', 'maxQueue', 'queueTimeoutMs'] as const
const routeFields = ['primary', 'failover', 'readReplicas', 'probeTimeoutMs'] as const
const specialFields = [...limitFields, ...routeFields]
const fields = new Set<string>([...textFields, 'port', 'options', 'circuit', 'tenants', ...specialFields])
const unsafeKeys = new Set(['__proto__', 'constructor', 'prototype'])
type Env = Record<string, string | undefined>
type RawConfig = Partial<Record<keyof ConnectionConfig, string>>

function invalid(message: string): never {
  throw new RougaError('ERR_ROUGA_CONFIG', message)
}

export function readLimits(options: QueueOptions) {
  const limits: QueueOptions = {}
  for (const field of limitFields) {
    if (!Object.hasOwn(options, field)) continue
    const value = options[field]
    if (value === undefined) continue
    const min = field === 'maxQueue' ? 0 : 1
    // Larger delays would be reset to 1 ms by Node's timers.
    const max = field === 'queueTimeoutMs' ? 2_147_483_647 : Number.MAX_SAFE_INTEGER
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) {
      invalid(`Expected an integer between ${min} and ${max} for ${field}.`)
    }
    limits[field] = value
  }
  return limits
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function normalizeName(name: string): string {
  const trimmed = typeof name === 'string' ? name.trim() : ''
  if (!/^[a-zA-Z0-9]+(?:_[a-zA-Z0-9]+)*$/.test(trimmed)) {
    throw new RougaError(
      'ERR_ROUGA_NAME',
      'Use letters A-Z, digits and single underscores between words for connection names.',
    )
  }
  return trimmed.toUpperCase()
}

export function tenantId(id: string): string {
  if (typeof id !== 'string' || !id || id !== id.trim()) invalid('Expected an exact non-empty tenant ID.')
  return id
}

export function normalizeConfig(config: ConnectionConfig | string): ConnectionConfig {
  const raw = typeof config === 'string' ? { url: config } : config
  if (!isRecord(raw) || Object.keys(raw).some((key) => !fields.has(key))) {
    invalid('Expected a database URL or a connection object. Put driver-specific settings in options.')
  }
  const result: ConnectionConfig = readLimits(raw)
  if (raw.tenants !== undefined) {
    if (!Array.isArray(raw.tenants)) invalid('Expected a list of tenant IDs.')
    result.tenants = Array.from(raw.tenants, tenantId)
  }
  if (routeFields.some(key => Object.hasOwn(raw, key))) {
    if (typeof raw.primary !== 'string' || [...textFields, 'port', 'options', 'circuit'].some(k => Object.hasOwn(raw, k)))
      invalid('A route requires a primary name and cannot contain physical connection settings.')
    result.primary = normalizeName(raw.primary)
    for (const field of ['failover', 'readReplicas'] as const) {
      const value = raw[field]
      if (value === undefined) continue
      if (!Array.isArray(value)) invalid(`Expected a list of names for ${field}.`)
      result[field] = Array.from(value, normalizeName)
    }
    if (raw.probeTimeoutMs !== undefined) {
      if (typeof raw.probeTimeoutMs !== 'number') invalid('Expected a numeric probeTimeoutMs.')
      result.probeTimeoutMs = deadline({ timeoutMs: raw.probeTimeoutMs })
    }
    return result
  }
  if (raw.circuit !== undefined) result.circuit = readCircuit(raw.circuit)
  for (const field of textFields) {
    if (!Object.hasOwn(raw, field) || raw[field] === undefined) continue
    const value = raw[field]
    if (typeof value !== 'string') invalid(`Expected a string for ${field}.`)
    if (field === 'driver' || field === 'url') {
      if (!value.trim()) invalid(`Expected a non-empty ${field}.`)
      result[field] = field === 'driver' ? value.trim().toLowerCase() : value.trim()
    } else {
      result[field] = value
    }
  }
  if (Object.hasOwn(raw, 'port') && raw.port !== undefined) {
    if (typeof raw.port !== 'number' || !Number.isInteger(raw.port) || raw.port < 1 || raw.port > 65535) {
      invalid('Expected an integer port between 1 and 65535.')
    }
    result.port = raw.port
  }
  if (Object.hasOwn(raw, 'options') && raw.options !== undefined) {
    if (!isRecord(raw.options) || Object.keys(raw.options).some((key) => unsafeKeys.has(key))) {
      invalid('Expected a driver options object with safe keys.')
    }
    result.options = raw.options
  }
  return result
}

function parseOptions(value: string, name: string): Record<string, unknown> {
  const message = `ROUGA_${name}__OPTIONS must contain a JSON object with safe keys.`
  let options: unknown
  try {
    options = JSON.parse(value, (key, item: unknown) => {
      if (unsafeKeys.has(key)) invalid(message)
      return item
    })
  } catch {
    // JSON syntax errors may contain excerpts of credentials.
    invalid(message)
  }
  if (!isRecord(options)) invalid(message)
  return options
}

/** Parse env.rouga without changing process.env. Overrides replace individual fields. */
export function parseConfig(source: string, overrides: Env = {}): Record<string, ConnectionConfig> {
  let file: Env
  try {
    file = parseEnv(source.replace(/^\uFEFF/, ''))
  } catch {
    invalid('Could not parse the Rouga environment file.')
  }
  const groups = new Map<string, RawConfig>()
  for (const env of [file, overrides]) {
    for (const key of Object.keys(env)) {
      if (!/^ROUGA_/i.test(key)) continue
      const value = env[key]
      if (value === undefined) continue
      const match = /^ROUGA_([a-z0-9_]+)__([a-z]+|max_concurrency|max_queue|queue_timeout_ms|probe_timeout_ms|read_replicas)$/i.exec(key)
      if (!match || typeof value !== 'string')
        invalid('Expected ROUGA_<NAME>__<FIELD> environment variables.')
      const name = normalizeName(match[1])
      const lower = match[2].toLowerCase().replaceAll('_', '')
      const field = specialFields.find(key => key.toLowerCase() === lower) ?? lower
      if (!fields.has(field)) invalid(`Unknown field for ${name}. Put driver-specific settings in __OPTIONS.`)
      const group = groups.get(name) ?? {}
      group[field as keyof ConnectionConfig] = value
      groups.set(name, group)
    }
  }

  const result: Record<string, ConnectionConfig> = {}
  for (const [name, raw] of groups) {
    const { port, options, circuit, maxConcurrency, maxQueue, queueTimeoutMs, failover, readReplicas, probeTimeoutMs, tenants, ...config } = raw
    const entry: ConnectionConfig = config
    if (tenants !== undefined) entry.tenants = tenants.split(',').map(id => id.trim())
    if (failover !== undefined) entry.failover = failover.split(',')
    if (readReplicas !== undefined) entry.readReplicas = readReplicas.split(',')
    if (probeTimeoutMs !== undefined) {
      if (!/^\d+$/.test(probeTimeoutMs.trim())) invalid(`Expected a numeric probeTimeoutMs for ${name}.`)
      entry.probeTimeoutMs = Number(probeTimeoutMs)
    }
    const limits = { maxConcurrency, maxQueue, queueTimeoutMs }
    for (const key of limitFields) {
      const value = limits[key]
      if (value === undefined) continue
      if (!/^\d+$/.test(value.trim())) invalid(`Expected a numeric ${key} for ${name}.`)
      entry[key] = Number(value)
    }
    if (port !== undefined) {
      if (!/^\d+$/.test(port.trim())) invalid(`Expected a numeric port for ${name}.`)
      entry.port = Number(port)
    }
    if (options !== undefined) entry.options = parseOptions(options, name)
    if (circuit !== undefined) {
      try {
        entry.circuit = readCircuit(JSON.parse(circuit))
      } catch {
        invalid(`Invalid CIRCUIT for ${name}. Use false or a JSON object with failureThreshold and resetTimeoutMs.`)
      }
    }
    result[name] = normalizeConfig(entry)
  }
  return result
}

/** A missing default file is valid for deployments configured through process.env. */
export function loadConfig(
  path = 'env.rouga',
  overrides: Env = process.env,
): Record<string, ConnectionConfig> {
  let source = ''
  try {
    source = readFileSync(path, 'utf8')
  } catch (error) {
    if (path !== 'env.rouga' || (error as NodeJS.ErrnoException).code !== 'ENOENT') {
      invalid('Could not read the Rouga environment file.')
    }
  }
  return parseConfig(source, overrides)
}
