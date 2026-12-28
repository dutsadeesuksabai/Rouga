import { bindings, inside, runTransaction, scoped } from './transaction.js'
import { loadDriver, resolveAdapter } from './drivers.js'
import { check, deadline, ping } from './health.js'
import {
  RougaError,
  type Adapter,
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

interface Waiter {
  start: () => void
  reject: (reason: unknown) => void
  previous?: Waiter
  timer?: NodeJS.Timeout
  deadline?: number
  next?: Waiter
}

export function createConnection(
  name: string,
  config: ConnectionConfig,
  adapters: Map<string, Adapter>,
  defaults: QueueOptions,
): Connection {
  const { driver, adapter, clientOnly, canTransact } = resolveAdapter(config, adapters)
  let limit = config.maxConcurrency ?? defaults.maxConcurrency ?? Infinity
  const capacity = config.maxQueue ?? defaults.maxQueue ?? Infinity
  const timeout = config.queueTimeoutMs ?? defaults.queueTimeoutMs
  let queued = 0
  let rejected = 0
  let timedOut = 0
  // A DatabaseSync session has only one physical connection. No unrelated
  // statement may join an open SQLite transaction through the same handle.
  if (driver === 'sqlite' && !adapters.has(driver)) limit = 1
  let head: Waiter | undefined
  let tail: Waiter | undefined
  let opening: Promise<Session> | undefined
  let ready: Session | undefined
  let probe: Promise<HealthReport['status']> | undefined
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
          // Waiting callers share a cold-open failure but never retry a write.
          while (head) remove(head).reject(error)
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
    return (native ??= open().then((session) => session.client))
  }

  // The queue only exists when all slots are occupied. Removing a timed-out
  // job from either end or the middle never walks the rest of the queue.
  function remove(job: Waiter) {
    if (job.previous) job.previous.next = job.next
    else head = job.next
    if (job.next) job.next.previous = job.previous
    else tail = job.previous
    if (job.timer) clearTimeout(job.timer)
    queued--
    return job
  }

  function expire(job: Waiter) {
    timedOut++
    remove(job).reject(new RougaError('ERR_ROUGA_QUEUE_TIMEOUT', `Timed out waiting for a slot on ${name}.`))
  }

  // Promise continuations may run before an overdue timer. Check again
  // before rejecting a new job or handing a slot to a queued write.
  function expireOverdue() {
    while (head && head.deadline !== undefined && head.deadline <= performance.now()) expire(head)
  }

  function enter() {
    if (active < limit) {
      active++
      return
    }
    if (queued >= capacity && head) expireOverdue()
    if (queued >= capacity) {
      rejected++
      throw new RougaError('ERR_ROUGA_QUEUE_FULL', `The queue for ${name} is full.`)
    }
    return new Promise<void>((start, reject) => {
      const job: Waiter = { start, reject, previous: tail }
      if (timeout !== undefined) {
        job.deadline = performance.now() + timeout
        job.timer = setTimeout(expire, timeout, job)
      }
      if (tail) tail.next = job
      else head = job
      tail = job
      queued++
    })
  }

  function finished() {
    if (head) expireOverdue()
    if (head) remove(head).start()
    else if (--active === 0) drained?.()
  }

  async function managed<Result>(run: (session: Session) => Result | PromiseLike<Result>): Promise<Result> {
    if (inside(handle)) throw reentry()
    while (closing) await closing
    const wait = enter()
    if (wait) await wait
    try {
      const session = ready ?? (await open())
      return await scoped(handle, () => run(session))
    } finally {
      finished()
    }
  }

  function withClient<Result>(work: (client: unknown) => Result | PromiseLike<Result>): Promise<Result> {
    if (typeof work !== 'function') return Promise.reject(new TypeError('Expected a native client callback.'))
    return managed(session => work(session.client))
  }

  function transaction<Result>(work: (tx: Transaction) => Result | PromiseLike<Result>): Promise<Result> {
    if (typeof work !== 'function') return Promise.reject(new TypeError('Expected a transaction callback.'))
    const unavailable = () => new RougaError('ERR_ROUGA_TRANSACTION', `${name} does not support transactions.`)
    if (!canTransact) return Promise.reject(unavailable())
    return managed(session => {
      if (!session.transaction) throw unavailable()
      return session.transaction(tx => runTransaction(tx, work))
    })
  }

  async function sql<Result>(text: string, params?: Params): Promise<Result> {
    if (clientOnly) throw unsupported()
    if (inside(handle)) throw reentry()
    const values = bindings(text, params)
    while (closing) await closing
    const wait = enter()
    if (wait) await wait
    try {
      const session = ready ?? (await open())
      if (!session.sql) throw unsupported()
      return (await session.sql(text, values)) as Result
    } finally {
      finished()
    }
  }

  async function health(options?: HealthOptions): Promise<HealthReport> {
    const ms = deadline(options)
    if (closing || (!probe && active >= limit) || inside(handle))
      return { name, driver, status: 'busy', latencyMs: 0 }
    return check(name, driver, ms, () => (probe ??= managed(ping).finally(() => { probe = undefined })))
  }

  function stats(): ConnectionStats {
    const snapshot: ConnectionStats = {
      name, driver, active, queued, rejected, timedOut,
      state: closing ? 'closing' : ready ? 'ready' : opening ? 'opening' : 'idle',
      maxConcurrency: Number.isFinite(limit) ? limit : null,
      maxQueue: Number.isFinite(capacity) ? capacity : null,
      queueTimeoutMs: timeout ?? null,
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
    withClient,
    health,
    stats,
    transaction,
    sql,
    close,
  }
  // Object spread and JSON serialization should never touch the network.
  Object.defineProperty(handle, 'connect', { enumerable: false })
  return Object.freeze(handle)
}
