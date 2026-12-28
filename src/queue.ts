import { RougaError, type QueueOptions } from './types.js'

interface Waiter {
  start: () => void
  reject: (reason: unknown) => void
  previous?: Waiter
  timer?: NodeJS.Timeout
  deadline?: number
  next?: Waiter
}

export function createQueue(name: string, config: QueueOptions) {
  const limit = config.maxConcurrency ?? Infinity
  const capacity = config.maxQueue ?? Infinity
  const timeout = config.queueTimeoutMs
  let queued = 0
  let rejected = 0
  let timedOut = 0
  let head: Waiter | undefined
  let tail: Waiter | undefined
  let active = 0
  let drained: (() => void) | undefined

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
    else if (--active === 0) {
      drained?.()
      drained = undefined
    }
  }

  return {
    enter,
    finished,
    busy: () => active >= limit,
    drain: () => active ? new Promise<void>(resolve => { drained = resolve }) : undefined,
    rejectWaiting(error: unknown) {
      while (head) remove(head).reject(error)
    },
    stats: () => ({
      active, queued, rejected, timedOut,
      maxConcurrency: Number.isFinite(limit) ? limit : null,
      maxQueue: Number.isFinite(capacity) ? capacity : null,
      queueTimeoutMs: timeout ?? null,
    }),
  }
}
