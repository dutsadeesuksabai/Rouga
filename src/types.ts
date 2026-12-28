/** Driver-specific properties, e.g. pool size, TLS or an SDK credential provider, go in options. */
export interface ConnectionConfig {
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

export interface Session<Client = any> {
  client: Client
  sql?: (text: string, params?: Params) => unknown | Promise<unknown>
  close?: () => unknown | Promise<unknown>
}

export type Adapter<Client = any> = (
  config: ConnectionConfig,
  load: DriverLoader,
) => Session<Client> | Promise<Session<Client>>

export interface RougaOptions {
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
  /** Keep the shared pool or client open until work settles. Does not reserve a single socket. */
  withClient<Result>(work: (client: Client) => Result | PromiseLike<Result>): Promise<Result>
  /** Result is driver-specific. Pass a row array type for SELECT queries. */
  sql<Result = unknown>(text: string, params?: Params): Promise<Result>
  /** Drain sql() and withClient() operations, release resources, then allow lazy reopening. */
  close(): Promise<void>
}

export interface Rouga {
  <Client = unknown>(name: string): Connection<Client>
  names(): string[]
  closeAll(): Promise<void>
}

export type RougaErrorCode =
  | 'ERR_ROUGA_CONFIG'
  | 'ERR_ROUGA_NAME'
  | 'ERR_ROUGA_NOT_FOUND'
  | 'ERR_ROUGA_DRIVER'
  | 'ERR_ROUGA_DEPENDENCY'
  | 'ERR_ROUGA_PARAMS'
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
