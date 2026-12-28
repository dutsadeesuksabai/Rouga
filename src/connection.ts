import { createQueue } from './queue.js'
import { createCircuit } from './circuit.js'
import { traceOperation, type RougaTracer } from './telemetry.js'
import { bindings, inside, runTransaction, scoped } from './transaction.js'
import { loadDriver, resolveAdapter } from './drivers.js'
import { check, deadline, ping } from './health.js'
import {
  RougaError,
  type Adapter,
  type CircuitOptions,
  type Connection,
  type ConnectionConfig,
  type ConnectionStats,
  type HealthOptions,
  type HealthReport,
  type Params,
  type PoolStats,
  type QueueOptions,
  type Session,
  type Transaction,
} from './types.js'

export function createConnection(
  name: string,
  config: ConnectionConfig,
  adapters: Map<string, Adapter>,
  defaults: QueueOptions,
  breaker?: CircuitOptions | false,
  tracer?: RougaTracer,
): Connection {
  const { driver, adapter, clientOnly, canTransact } = resolveAdapter(config, adapters)
  const circuit = breaker ? createCircuit(breaker) : undefined
  // A DatabaseSync session has only one physical connection. No unrelated
  // statement may join an open SQLite transaction through the same handle.
  const queue = createQueue(name, {
    ...defaults, ...config,
    ...(driver === 'sqlite' && !adapters.has(driver) && { maxConcurrency: 1 }),
  })
  let opening: Promise<Session> | undefined
  let ready: Session | undefined
  let probe: Promise<HealthReport['status']> | undefined
  let native: Promise<unknown> | undefined
  let closing: Promise<void> | undefined

  function open(): Promise<Session> {
    // Share the initial attempt even when several callers arrive before the pool is ready.
    return (opening ??= Promise.resolve()
      .then(() => adapter(config, loadDriver))
      .then(
        (session) => (ready = session),
        (error) => {
          // Waiting callers share a cold-open failure but never retry a write.
          queue.rejectWaiting(error)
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

  function reentry() {
    return new RougaError(
      'ERR_ROUGA_TRANSACTION',
      `Already inside a managed callback for ${name}. Use the supplied transaction or native client.`,
    )
  }

  function connect(): Promise<unknown> {
    if (inside(handle)) return Promise.reject(reentry())
    // Only cache the client for this open generation. A close must gate even a warm lookup.
    if (closing) return closing.then(connect)
    if (circuit && circuit.state() !== 'closed') {
      if (circuit.state() === 'half-open') return health().then(result => {
        if (result.status === 'up') return connect()
        throw new RougaError('ERR_ROUGA_CIRCUIT_OPEN', 'Connection has not recovered.')
      })
      return Promise.reject(new RougaError('ERR_ROUGA_CIRCUIT_OPEN', 'The connection circuit is open.'))
    }
    if (circuit && !native) return (native = circuit.run(open).then(session => session.client))
    return (native ??= open().then((session) => session.client))
  }

  async function managed<Result>(
    run: (session: Session) => Result | PromiseLike<Result>,
    shouldCount?: (error: unknown) => boolean,
  ): Promise<Result> {
    if (inside(handle)) throw reentry()
    while (closing) await closing
    const wait = queue.enter()
    if (wait) await wait
    try {
      if (circuit) return await circuit.run(async () => {
        const session = ready ?? (await open())
        return scoped(handle, () => run(session))
      }, shouldCount)
      const session = ready ?? (await open())
      return await scoped(handle, () => run(session))
    } finally {
      queue.finished()
    }
  }

  function withClient<Result>(work: (client: unknown) => Result | PromiseLike<Result>): Promise<Result> {
    if (typeof work !== 'function') return Promise.reject(new TypeError('Expected a native client callback.'))
    let called = false
    return managed(session => {
      called = true
      return work(session.client)
    }, () => !called)
  }

  function transaction<Result>(work: (tx: Transaction) => Result | PromiseLike<Result>): Promise<Result> {
    if (typeof work !== 'function') return Promise.reject(new TypeError('Expected a transaction callback.'))
    const unavailable = () => new RougaError('ERR_ROUGA_TRANSACTION', `${name} does not support transactions.`)
    if (!canTransact) return Promise.reject(unavailable())
    let callbackFailed = false
    return managed(session => {
      if (!session.transaction) throw unavailable()
      return session.transaction(tx => runTransaction(tx, work, () => { callbackFailed = true }))
    }, () => !callbackFailed)
  }

  async function sql<Result>(text: string, params?: Params): Promise<Result> {
    if (clientOnly) throw unsupported()
    if (inside(handle)) throw reentry()
    const values = bindings(text, params)
    if (circuit) return managed(session => {
      if (!session.sql) throw unsupported()
      return session.sql(text, values) as Promise<Result>
    })
    while (closing) await closing
    const wait = queue.enter()
    if (wait) await wait
    try {
      const session = ready ?? (await open())
      if (!session.sql) throw unsupported()
      return (await session.sql(text, values)) as Result
    } finally {
      queue.finished()
    }
  }

  async function health(options?: HealthOptions): Promise<HealthReport> {
    const ms = deadline(options)
    if (closing || (!probe && queue.busy()) || inside(handle))
      return { name, driver, status: 'busy', latencyMs: 0 }
    return check(name, driver, ms, () => (probe ??= traceOperation(tracer, driver, 'health',
      () => managed(ping)).finally(() => { probe = undefined })))
  }

  function stats(): ConnectionStats {
    const snapshot: ConnectionStats = {
      name, driver, ...queue.stats(),
      ...(circuit && { circuit: circuit.state() }),
      state: closing ? 'closing' : ready ? 'ready' : opening ? 'opening' : 'idle',
    }
    if (ready?.poolStats) {
      try {
        const raw = ready.poolStats()
        const pool: PoolStats = {}
        for (const key of ['total', 'idle', 'busy', 'waiting'] as const) {
          const value = raw[key]
          if (value !== undefined && Number.isSafeInteger(value) && value >= 0) pool[key] = value
        }
        if (Object.keys(pool).length) return { ...snapshot, pool }
      } catch { /* Driver metrics are best effort during pool shutdown. */ }
    }
    return snapshot
  }

  function close(): Promise<void> {
    if (inside(handle)) return Promise.reject(reentry())
    if (closing) return closing
    if (!opening) return Promise.resolve()
    const current = opening
    closing = (async () => {
      const draining = queue.drain()
      if (draining) await draining
      // The original caller already receives any opening failure.
      const session = await current.catch(() => undefined)
      await session?.close?.()
    })().finally(() => {
      ready = undefined
      opening = undefined
      native = undefined
      closing = undefined
    })
    return closing
  }

  // Only instrument the physical dispatch. Routes and tenants share these handles.
  function instrument<Args extends unknown[], Result>(
    operation: string, run: (...args: Args) => Promise<Result>,
  ): (...args: Args) => Promise<Result> {
    if (!tracer) return run
    return (...args) => traceOperation(tracer, driver, operation, () => run(...args))
  }
  const getClient = instrument('connect', connect)
  const handle = {
    name,
    driver,
    get connect() {
      return getClient()
    },
    withClient: instrument('withClient', withClient),
    health,
    stats,
    transaction: instrument('transaction', transaction),
    sql: instrument('sql', sql),
    read: instrument('read', sql),
    write: instrument('write', sql),
    close: instrument('close', close),
  }
  // Object spread and JSON serialization should never touch the network.
  Object.defineProperty(handle, 'connect', { enumerable: false })
  return Object.freeze(handle)
}
