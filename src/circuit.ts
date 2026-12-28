import { RougaError, type CircuitOptions } from './types.js'

// Default to known transport and server availability errors. A statement
// timeout or an integrity violation alone says nothing about pool health.
const unavailable = /^(?:ECONN(?:ABORTED|CLOSED|REFUSED|RESET)|ENET(?:DOWN|RESET|UNREACH)|EHOST(?:DOWN|UNREACH)|ENOTFOUND|ENOTCONN|EAI_AGAIN|EPIPE|ESOCKET|ETIMEDOUT|PROTOCOL_CONNECTION_LOST|ER_SERVER_SHUTDOWN|0800[0-7]|08S01|57P0[1-3])$/

export function isConnectionFailure(error: unknown): boolean {
  if (error instanceof RougaError && error.code === 'ERR_ROUGA_UNAVAILABLE') return true
  // Some drivers wrap the original socket error. Bound traversal for cyclic
  // causes and never inspect potentially sensitive free-form error messages.
  for (let i = 0; i < 4 && error && typeof error === 'object'; i++) {
    const e = error as { code?: unknown, sqlState?: unknown, name?: unknown, cause?: unknown }
    if (typeof e.code === 'string' && unavailable.test(e.code)) return true
    if (typeof e.sqlState === 'string' && unavailable.test(e.sqlState)) return true
    if (e.code === 'ETIMEOUT' && e.name === 'ConnectionError') return true
    if (e.name === 'MongoNetworkError' || e.name === 'MongoServerSelectionError') return true
    error = e.cause
  }
  return false
}

export function readCircuit(value: unknown): CircuitOptions | false | undefined {
  if (value === undefined || value === false) return value
  if (value && typeof value === 'object' && !Array.isArray(value) &&
    Object.keys(value).every(key => ['failureThreshold', 'resetTimeoutMs', 'isFailure'].includes(key))) {
    const { failureThreshold, resetTimeoutMs, isFailure } = value as CircuitOptions
    if (Number.isSafeInteger(failureThreshold) && failureThreshold > 0 &&
      Number.isSafeInteger(resetTimeoutMs) && resetTimeoutMs > 0 && resetTimeoutMs <= 2_147_483_647 &&
      (isFailure === undefined || typeof isFailure === 'function')) {
      return { failureThreshold, resetTimeoutMs, ...(isFailure && { isFailure }) }
    }
  }
  throw new RougaError('ERR_ROUGA_CONFIG', 'Set a positive circuit failureThreshold and resetTimeoutMs or use false.')
}

export function createCircuit({ failureThreshold, resetTimeoutMs, isFailure = isConnectionFailure }: CircuitOptions) {
  let failures = 0
  let generation = 0
  let retryAt: number | undefined
  let probing = false

  function state() {
    if (retryAt === undefined) return 'closed'
    return performance.now() < retryAt ? 'open' : 'half-open'
  }

  async function run<T>(operation: () => Promise<T>, shouldCount?: (error: unknown) => boolean): Promise<T> {
    const phase = state()
    if (phase === 'open' || probing) {
      throw new RougaError('ERR_ROUGA_CIRCUIT_OPEN', 'The connection circuit is open.')
    }
    const probe = phase === 'half-open'
    if (probe) probing = true
    // In-flight operations from before the trip can still complete. Their
    // callers receive those outcomes but they cannot close or reopen a circuit.
    const started = generation
    try {
      const result = await operation()
      if (started === generation) {
        failures = 0
        retryAt = undefined
      }
      return result
    } catch (error) {
      if (started === generation) {
        let counts = false
        try {
          counts = (!shouldCount || shouldCount(error)) && isFailure(error) === true
        } catch {
          // Preserve the original operation error if a classifier throws.
        }
        if (counts && (probe || ++failures >= failureThreshold)) {
          generation++
          retryAt = performance.now() + resetTimeoutMs
        }
      }
      throw error
    } finally {
      if (probe) probing = false
    }
  }

  return { state, run }
}
