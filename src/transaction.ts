import { AsyncLocalStorage } from 'node:async_hooks'
import { RougaError, type Params, type Transaction } from './types.js'

export function bindings(text: string, params?: Params): Params | undefined {
  if (typeof text !== 'string' || !text.trim() || text.includes('\0')) {
    throw new RougaError('ERR_ROUGA_SQL', 'Expected a non-empty SQL statement.')
  }
  if (params === undefined) return
  if (params === null || typeof params !== 'object') {
    throw new RougaError('ERR_ROUGA_PARAMS', 'Pass parameters as an array or named object.')
  }
  // Snapshot before any wait, retaining driver-specific values by reference.
  return Array.isArray(params) ? [...params] : { ...params }
}

// Detect reentry without affecting unrelated requests using the very same pool.
// A stack also catches A -> B -> A. Cleared owners do not pin a finished scope.
interface Context {
  owner?: object
  parent?: Context
}
const context = new AsyncLocalStorage<Context>()

export function inside(owner: object) {
  for (let item = context.getStore(); item; item = item.parent) {
    if (item.owner === owner) return true
  }
  return false
}

export async function scoped<T>(owner: object, work: () => T | PromiseLike<T>): Promise<T> {
  const item: Context = { owner, parent: context.getStore() }
  try {
    // Adopt lazy thenables in this context too, before returning to the caller.
    return await context.run(item, () => Promise.resolve(work()))
  } finally {
    item.owner = undefined
  }
}

// A single physical connection cannot execute overlapping requests on every
// driver. Serialize submitted statements, drain even unawaited work, and mark
// any failure rollback-only even when the callback catches its rejection.
export async function runTransaction<T>(
  connection: Transaction,
  work: (tx: Transaction) => T | PromiseLike<T>,
  onCallbackFailure?: () => void,
): Promise<T> {
  let open = true
  let failure: { cause: unknown } | undefined
  let tail = Promise.resolve()

  function sql<Result>(text: string, params?: Params): Promise<Result> {
    if (!open) return Promise.reject(new RougaError('ERR_ROUGA_TRANSACTION', 'Transaction has ended.'))
    let values: Params | undefined
    try {
      values = bindings(text, params)
    } catch (cause) {
      failure ??= { cause }
    }
    const statement = tail.then(() => {
      if (failure) throw failure.cause
      return connection.sql<Result>(text, values)
    })
    tail = statement.then(() => {}, cause => { failure ??= { cause } })
    return statement
  }

  let result: T
  try {
    result = await work(Object.freeze({ sql }))
  } catch (error) {
    if (!failure || failure.cause !== error) onCallbackFailure?.()
    throw error
  } finally {
    open = false
    await tail
  }
  if (failure) throw failure.cause
  return result
}
