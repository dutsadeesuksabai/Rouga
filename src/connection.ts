import { loadDriver, resolveAdapter } from './drivers.js'
import {
  RougaError,
  type Adapter,
  type Connection,
  type ConnectionConfig,
  type Params,
  type Session,
} from './types.js'

export function createConnection(
  name: string,
  config: ConnectionConfig,
  adapters: Map<string, Adapter>,
): Connection {
  const { driver, adapter, clientOnly } = resolveAdapter(config, adapters)
  let opening: Promise<Session> | undefined
  let ready: Session | undefined
  let native: Promise<unknown> | undefined
  let closing: Promise<void> | undefined
  let active = 0
  let drained: (() => void) | undefined

  function open(): Promise<Session> {
    // Share the initial attempt even when several callers arrive before the pool is ready.
    return (opening ??= Promise.resolve()
      .then(() => adapter(config, loadDriver))
      .then(
        (session) => (ready = session),
        (error) => {
          opening = undefined
          native = undefined
          throw error
        },
      ))
  }

  function unsupported() {
    return new RougaError(
      'ERR_ROUGA_SQL',
      `${name} has no SQL interface. Use await rouga('${name}').connect.`,
    )
  }

  function connect(): Promise<unknown> {
    // Only cache the client for this open generation. A close must gate even a warm lookup.
    if (closing) return closing.then(connect)
    return (native ??= open().then((session) => session.client))
  }

  async function sql<Result>(text: string, params?: Params): Promise<Result> {
    if (clientOnly) throw unsupported()
    if (typeof text !== 'string' || !text.trim() || text.includes('\0')) {
      throw new RougaError('ERR_ROUGA_SQL', 'Expected a non-empty SQL statement.')
    }
    if (params !== undefined && (params === null || typeof params !== 'object')) {
      throw new RougaError('ERR_ROUGA_PARAMS', 'Pass parameters as an array or named object.')
    }
    while (closing) await closing
    active++
    try {
      const session = ready ?? (await open())
      if (!session.sql) throw unsupported()
      return (await session.sql(text, params)) as Result
    } finally {
      if (--active === 0) drained?.()
    }
  }

  function close(): Promise<void> {
    if (closing) return closing
    if (!opening) return Promise.resolve()
    const current = opening
    closing = (async () => {
      if (active)
        await new Promise<void>((resolve) => {
          drained = resolve
        })
      // The original caller already receives any opening failure.
      const session = await current.catch(() => undefined)
      await session?.close?.()
    })().finally(() => {
      ready = undefined
      opening = undefined
      native = undefined
      closing = undefined
      drained = undefined
    })
    return closing
  }

  const handle = {
    name,
    driver,
    get connect() {
      return connect()
    },
    sql,
    close,
  }
  // Object spread and JSON serialization should never touch the network.
  Object.defineProperty(handle, 'connect', { enumerable: false })
  return Object.freeze(handle)
}
