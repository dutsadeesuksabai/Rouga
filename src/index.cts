import { rouga, createRouga, loadConfig, parseConfig, RougaError } from './index.js'
import type * as Types from './types.js'

// Both module systems use the same registry and the same connection pools.
const entry = Object.assign(rouga, {
  default: rouga,
  rouga,
  createRouga,
  loadConfig,
  parseConfig,
  RougaError,
})
declare namespace entry {
  type RougaTracer = import('./telemetry.js').RougaTracer
  type Adapter<Client = any> = Types.Adapter<Client>
  type CircuitOptions = Types.CircuitOptions
  type ConnectionStats = Types.ConnectionStats
  type HealthOptions = Types.HealthOptions
  type HealthReport = Types.HealthReport
  type PoolStats = Types.PoolStats
  type Connection<Client = unknown> = Types.Connection<Client>
  type ConnectionConfig = Types.ConnectionConfig
  type DriverLoader = Types.DriverLoader
  type Params = Types.Params
  type QueueOptions = Types.QueueOptions
  type Rouga = Types.Rouga
  type RougaError = Types.RougaError
  type RougaErrorCode = Types.RougaErrorCode
  type RougaOptions = Types.RougaOptions
  type Session<Client = any> = Types.Session<Client>
  type Transaction = Types.Transaction
}
export = entry
