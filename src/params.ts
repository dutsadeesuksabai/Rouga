import { RougaError, type Params } from './types.js'

export function positional(params?: Params): unknown[] {
  if (params === undefined) return []
  if (!Array.isArray(params)) {
    throw new RougaError('ERR_ROUGA_PARAMS', 'This driver expects an array of positional parameters.')
  }
  // Connection.sql already copied the bindings at the call boundary.
  return params
}

export function named(params?: Params): Record<string, unknown> {
  if (params === undefined) return {}
  if (!params || typeof params !== 'object' || Array.isArray(params)) {
    throw new RougaError('ERR_ROUGA_PARAMS', 'This driver expects an object of named parameters.')
  }
  return params as Record<string, unknown>
}
