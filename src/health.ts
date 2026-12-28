import { RougaError, type HealthOptions, type HealthReport, type Session } from './types.js'

export function deadline(options?: HealthOptions) {
  const ms = options?.timeoutMs === undefined ? 5000 : options.timeoutMs
  if (!Number.isInteger(ms) || ms < 1 || ms > 2_147_483_647)
    throw new RougaError('ERR_ROUGA_CONFIG', 'Expected a positive integer timeoutMs up to 2147483647.')
  return ms
}

export async function ping(session: Session): Promise<HealthReport['status']> {
  if (session.ping) {
    if ((await session.ping()) === false) throw new RougaError('ERR_ROUGA_UNAVAILABLE', 'Health probe failed.')
    return 'up'
  }
  if (!session.sql) return 'unsupported'
  await session.sql('SELECT 1')
  return 'up'
}

// A deadline limits the caller's wait. The managed job still holds its slot
// until the driver settles, so close cannot release a client mid-probe.
export async function check(
  name: string, driver: string, timeoutMs: number,
  run: () => Promise<HealthReport['status']>,
): Promise<HealthReport> {
  const start = performance.now()
  let timer: NodeJS.Timeout | undefined
  let status: HealthReport['status']
  try {
    const timeout = new Promise<'timeout'>(resolve => {
      timer = setTimeout(resolve, timeoutMs, 'timeout')
    })
    status = await Promise.race([run(), timeout])
  } catch {
    // Never expose connection strings, credentials or raw driver errors.
    status = 'down'
  } finally {
    clearTimeout(timer)
  }
  const latencyMs = performance.now() - start
  return { name, driver, status: latencyMs >= timeoutMs ? 'timeout' : status, latencyMs }
}
