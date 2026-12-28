export interface CircuitOptions {
  failureThreshold: number
  resetTimeoutMs: number
  /** Replacement for the built-in transport error classifier. */
  isFailure?: (error: unknown) => boolean
}

export interface QueueOptions {
  /** Maximum simultaneous managed jobs per connection name. */
  maxConcurrency?: number
  /** Maximum number of waiting jobs per name. Set zero to reject immediately when busy. */
  maxQueue?: number
  /** Maximum wait for a Rouga slot, in milliseconds. Running queries are unaffected. */
  queueTimeoutMs?: number
}

/** Driver-specific properties, e.g. pool size, TLS or an SDK credential provider, go in options. */
export interface ConnectionConfig extends QueueOptions {
  /** Exact tenant IDs assigned to this physical connection or logical route. */
  tenants?: readonly string[]
  /** Override the default breaker on this physical connection, or disable with false. */
  circuit?: CircuitOptions | false
  /** Reference a physical writer by name to define a logical route. */
  primary?: string
  /** Explicitly authorized writable alternatives, in priority order. */
  failover?: readonly string[]
  /** Explicit read targets. Only read() uses them. */
  readReplicas?: readonly string[]
  /** Maximum wait for each preflight health probe. */
  probeTimeoutMs?: number
  driver?: string
  url?: string
  host?: string
  port?: number
  username?: string
  password?: string
  database?: string
  options?: Record<string, any>
}

export type Params = readonly unknown[] | Record<string, unknown>
export type DriverLoader = (specifier: string) => Promise<any>

export interface HealthOptions {
  /** Response deadline, not a driver cancellation. Defaults to 5000 ms. */
  timeoutMs?: number
}

export interface HealthReport {
  readonly name: string
  readonly driver: string
  readonly status: 'up' | 'down' | 'busy' | 'timeout' | 'unsupported'
  readonly latencyMs: number
}

export interface PoolStats {
  total?: number
  idle?: number
  busy?: number
  waiting?: number
}

export interface ConnectionStats {
  readonly name: string
  readonly driver: string
  readonly state: 'idle' | 'opening' | 'ready' | 'closing'
  readonly active: number
  readonly queued: number
  readonly maxConcurrency: number | null
  readonly maxQueue: number | null
  readonly queueTimeoutMs: number | null
  readonly rejected: number
  readonly timedOut: number
  readonly pool?: Readonly<PoolStats>
  readonly circuit?: 'closed' | 'open' | 'half-open'
}

/** A transaction is bound to one connection and only valid inside its callback. */
export interface Transaction {
  sql<Result = unknown>(text: string, params?: Params): Promise<Result>
}

export interface Session<Client = any> {
  client: Client
  /** A read-only round trip. Return false or throw to report an outage. */
  ping?: () => unknown | Promise<unknown>
  poolStats?: () => PoolStats
  sql?: (text: string, params?: Params) => unknown | Promise<unknown>
  transaction?: <Result>(work: (scope: Transaction) => Promise<Result>) => Promise<Result>
  close?: () => unknown | Promise<unknown>
}

export type Adapter<Client = any> = (
  config: ConnectionConfig,
  load: DriverLoader,
) => Session<Client> | Promise<Session<Client>>

export interface RougaOptions extends QueueOptions {
  /** Optional OpenTelemetry tracer supplied by the application. */
  tracer?: import('./telemetry.js').RougaTracer
  /** Explicit mapping of authorized tenant IDs to configured names. */
  tenants?: Readonly<Record<string, string>>
  /** Opt in to an independent circuit breaker per physical connection. */
  circuit?: CircuitOptions | false
  /** Read a different env.rouga file, or false to skip file access. */
  file?: string | false
  /** Overrides file keys. Defaults to process.env for file-based configuration. */
  env?: Record<string, string | undefined>
  /** Supplying connections alone disables implicit file and environment loading. */
  connections?: Record<string, string | ConnectionConfig>
  adapters?: Record<string, Adapter>
}

export interface Connection<Client = unknown> {
  readonly name: string
  readonly driver: string
  /** The shared native pool or SDK client. Await this property before use. */
  readonly connect: Promise<Client>
  health(options?: HealthOptions): Promise<HealthReport>
  /** A snapshot. Never opens a client or issues a query. */
  stats(): ConnectionStats
  /** Keep the shared pool or client open until work settles. Does not reserve a single socket. */
  withClient<Result>(work: (client: Client) => Result | PromiseLike<Result>): Promise<Result>
  /** Commit on success. A rejected callback or failed statement rolls back the transaction. */
  transaction<Result>(work: (tx: Transaction) => Result | PromiseLike<Result>): Promise<Result>
  /** Result is driver-specific. Pass a row array type for SELECT queries. */
  sql<Result = unknown>(text: string, params?: Params): Promise<Result>
  /** Rotates across available replicas. Only use for reads that tolerate replica lag. */
  read<Result = unknown>(text: string, params?: Params): Promise<Result>
  /** Targets the writer, just like sql(). */
  write<Result = unknown>(text: string, params?: Params): Promise<Result>
  /** Drain active and queued managed work, release resources, then allow lazy reopening. */
  close(): Promise<void>
}

export interface Rouga {
  <Client = unknown>(name: string): Connection<Client>
  /** Exact lookup without fallback. The application must authorize access first. */
  tenant<Client = unknown>(id: string): Connection<Client>
  names(): string[]
  health(options?: HealthOptions): Promise<Record<string, HealthReport>>
  stats(): Record<string, ConnectionStats>
  closeAll(): Promise<void>
}

export type RougaErrorCode =
  | 'ERR_ROUGA_CONFIG'
  | 'ERR_ROUGA_NAME'
  | 'ERR_ROUGA_NOT_FOUND'
  | 'ERR_ROUGA_TENANT'
  | 'ERR_ROUGA_DRIVER'
  | 'ERR_ROUGA_DEPENDENCY'
  | 'ERR_ROUGA_PARAMS'
  | 'ERR_ROUGA_QUEUE_FULL'
  | 'ERR_ROUGA_QUEUE_TIMEOUT'
  | 'ERR_ROUGA_UNAVAILABLE'
  | 'ERR_ROUGA_CIRCUIT_OPEN'
  | 'ERR_ROUGA_TRANSACTION'
  | 'ERR_ROUGA_SQL'

export class RougaError extends Error {
  constructor(
    readonly code: RougaErrorCode,
    message: string,
  ) {
    super(message)
    this.name = 'RougaError'
  }
}
