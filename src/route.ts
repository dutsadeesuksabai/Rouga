import { check, deadline } from './health.js'
import { createQueue } from './queue.js'
import { bindings, inside, scoped } from './transaction.js'
import {
  RougaError, type Connection, type ConnectionConfig, type ConnectionStats,
  type HealthOptions, type HealthReport, type Params, type QueueOptions, type Transaction,
} from './types.js'

export function createRoute(
  name: string, config: ConnectionConfig, defaults: QueueOptions,
  target: (name: string) => Connection, shutdown: () => Promise<void> | undefined,
  inCallback: () => boolean,
): Connection {
  const writers = [config.primary!, ...(config.failover ?? [])].map(target)
  const readers = (config.readReplicas ?? []).map(target)
  let cursor = 0
  const driver = writers[0].driver
  const all = [...writers, ...readers]
  if (new Set(all).size !== all.length || all.some(h => h.driver !== driver))
    throw new RougaError('ERR_ROUGA_CONFIG', 'Route targets must be distinct and use the same driver.')

  const queue = createQueue(name, { ...defaults, ...config })
  const acquisitions = new Set<Promise<unknown>>()
  let closing: Promise<void> | undefined
  let ready = false
  const timeoutMs = config.probeTimeoutMs ?? 5000

  function reentry() {
    return new RougaError('ERR_ROUGA_TRANSACTION', 'Use the transaction or client supplied to the callback.')
  }

  // A drain may itself depend on the caller releasing a managed slot.
  function pendingClose() {
    const stop = shutdown()
    if ((stop && inCallback()) || (closing && all.some(inside))) throw reentry()
    return stop ?? closing
  }

  // Only probes are attempted on multiple servers. The callback or statement
  // is dispatched once, outside this loop, including after an ambiguous failure.
  async function select(read = false) {
    if (read && readers.length) {
      const start = cursor
      cursor = (cursor + 1) % readers.length
      for (let offset = 0; offset < readers.length; offset++) {
        const candidate = readers[(start + offset) % readers.length]
        if ((await candidate.health({ timeoutMs })).status === 'up') return candidate
      }
    }
    if (writers.length === 1) return writers[0]
    for (const writer of writers) {
      const { status } = await writer.health({ timeoutMs })
      if (status === 'up' || status === 'busy') return writer
      if (status === 'unsupported') break
    }
    throw new RougaError('ERR_ROUGA_UNAVAILABLE', `No healthy writer for ${name}.`)
  }

  async function dispatch<T>(work: (h: Connection) => Promise<T>, read = false): Promise<T> {
    if (inside(handle)) throw reentry()
    let pending
    while ((pending = pendingClose())) await pending
    // A saturated route can be waiting for a physical slot held by this callback.
    if (queue.busy() && all.some(inside)) throw reentry()
    const wait = queue.enter()
    if (wait) await wait
    try {
      const destination = await select(read)
      ready = true
      return await scoped(handle, () => work(destination))
    } finally {
      queue.finished()
    }
  }

  async function connect(): Promise<unknown> {
    if (inside(handle)) throw reentry()
    let pending
    while ((pending = pendingClose())) await pending
    // Track selection and acquisition without consuming a managed slot. Once
    // returned, the native client remains the caller's responsibility.
    const acquisition = select().then(destination => destination.connect)
    acquisitions.add(acquisition)
    try {
      return await acquisition
    } finally {
      acquisitions.delete(acquisition)
    }
  }

  async function sql<T>(text: string, params?: Params) {
    const values = bindings(text, params)
    return dispatch(h => h.sql<T>(text, values))
  }

  async function read<T>(text: string, params?: Params) {
    const values = bindings(text, params)
    return dispatch(h => h.read<T>(text, values), true)
  }

  async function write<T>(text: string, params?: Params) {
    const values = bindings(text, params)
    return dispatch(h => h.write<T>(text, values))
  }

  function transaction<T>(work: (tx: Transaction) => T | PromiseLike<T>) {
    if (typeof work !== 'function') return Promise.reject(new TypeError('Expected a transaction callback.'))
    return dispatch(h => h.transaction(work))
  }

  function withClient<T>(work: (client: unknown) => T | PromiseLike<T>) {
    if (typeof work !== 'function') return Promise.reject(new TypeError('Expected a native client callback.'))
    return dispatch(h => h.withClient(work))
  }

  async function health(options?: HealthOptions): Promise<HealthReport> {
    const ms = deadline(options)
    if (closing || shutdown() || queue.busy() || inside(handle))
      return { name, driver, status: 'busy', latencyMs: 0 }
    return check(name, driver, ms, async () => {
      const end = performance.now() + ms
      let status: HealthReport['status'] = 'down'
      for (const writer of writers) {
        const left = Math.ceil(end - performance.now())
        if (left <= 0 || closing || shutdown()) return 'timeout'
        status = (await writer.health({ timeoutMs: Math.min(timeoutMs, left) })).status
        if (status !== 'timeout' && status !== 'down') break
      }
      return status
    })
  }

  function stats(): ConnectionStats {
    const counts = queue.stats()
    const state = closing ? 'closing' : ready ? 'ready' : counts.active ? 'opening' : 'idle'
    return { name, driver, state, ...counts }
  }

  // Drain route work before shutting down the shared physical pools.
  function close(): Promise<void> {
    if (inside(handle) || (shutdown() && inCallback()) ||
      ((queue.stats().active || acquisitions.size) && all.some(inside))) return Promise.reject(reentry())
    return (closing ??= Promise.allSettled([queue.drain(), ...acquisitions]).then(() => {
      ready = false
      closing = undefined
    }))
  }

  const handle = {
    name, driver, health, stats, close, sql, read, write, transaction, withClient,
    get connect() { return connect() },
  }
  Object.defineProperty(handle, 'connect', { enumerable: false })
  return Object.freeze(handle)
}
