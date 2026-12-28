import { readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import { RougaError, type ConnectionConfig } from './types.js'

const textFields = ['driver', 'url', 'host', 'username', 'password', 'database'] as const
const fields = new Set<string>([...textFields, 'port', 'options', 'maxConcurrency'])
const unsafeKeys = new Set(['__proto__', 'constructor', 'prototype'])
type Env = Record<string, string | undefined>
type RawConfig = Partial<Record<keyof ConnectionConfig, string>>

function invalid(message: string): never {
  throw new RougaError('ERR_ROUGA_CONFIG', message)
}

export function checkLimit(value: unknown): number {
  if (value === undefined) return Infinity
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
    invalid('Expected a positive integer for maxConcurrency.')
  }
  return value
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

export function normalizeConfig(config: ConnectionConfig | string): ConnectionConfig {
  const raw = typeof config === 'string' ? { url: config } : config
  if (!isRecord(raw) || Object.keys(raw).some((key) => !fields.has(key))) {
    invalid('Expected a database URL or a connection object. Put driver-specific settings in options.')
  }
  const result: ConnectionConfig = {}
  if (Object.hasOwn(raw, 'maxConcurrency') && raw.maxConcurrency !== undefined) {
    result.maxConcurrency = checkLimit(raw.maxConcurrency)
  }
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
      const match = /^ROUGA_([a-z0-9_]+)__([a-z]+|max_concurrency)$/i.exec(key)
      if (!match || typeof value !== 'string')
        invalid('Expected ROUGA_<NAME>__<FIELD> environment variables.')
      const name = normalizeName(match[1])
      const field = /^max_?concurrency$/i.test(match[2]) ? 'maxConcurrency' : match[2].toLowerCase()
      if (!fields.has(field)) invalid(`Unknown field for ${name}. Put driver-specific settings in __OPTIONS.`)
      const group = groups.get(name) ?? {}
      group[field as keyof ConnectionConfig] = value
      groups.set(name, group)
    }
  }

  const result: Record<string, ConnectionConfig> = {}
  for (const [name, { port, options, maxConcurrency, ...config }] of groups) {
    const entry: ConnectionConfig = config
    if (maxConcurrency !== undefined) {
      if (!/^\d+$/.test(maxConcurrency.trim())) invalid(`Expected a numeric MAX_CONCURRENCY for ${name}.`)
      entry.maxConcurrency = Number(maxConcurrency)
    }
    if (port !== undefined) {
      if (!/^\d+$/.test(port.trim())) invalid(`Expected a numeric port for ${name}.`)
      entry.port = Number(port)
    }
    if (options !== undefined) entry.options = parseOptions(options, name)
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
