// Structural subset of @opentelemetry/api. The application owns the SDK,
// provider, active context, sampling and exporters.
interface ClientSpan {
  setAttribute(key: string, value: string): unknown
  setStatus(status: { code: 2 }): unknown
  end(): void
}

export interface RougaTracer {
  startActiveSpan(
    name: string,
    options: { kind: 2; attributes: Record<string, string> },
    callback: (span: ClientSpan) => void,
  ): unknown
}

// Driver IDs from custom adapters can contain arbitrary application data.
const systems = new Map(Object.entries({
  postgres: 'postgresql', neon: 'postgresql', supabase: 'postgresql',
  mssql: 'microsoft.sql_server', mysql: 'mysql', planetscale: 'mysql', mariadb: 'mariadb',
  sqlite: 'sqlite', libsql: 'sqlite', oracle: 'oracle.db', dynamodb: 'aws.dynamodb',
  clickhouse: 'clickhouse', bigquery: 'gcp.bigquery', mongodb: 'mongodb', redis: 'redis',
}))
const operations = new Set(['sql', 'read', 'write', 'transaction', 'withClient', 'connect', 'health', 'close'])

// Keep the outcome of instrumentation separate from the outcome of a query.
function observe(record: () => unknown) {
  try {
    const value = record() as PromiseLike<unknown> | undefined
    if (typeof value?.then === 'function') void Promise.resolve(value).catch(() => {})
  } catch { /* Telemetry is best effort. */ }
}

export function traceOperation<T>(
  tracer: RougaTracer | undefined,
  driver: string,
  operation: string,
  run: () => Promise<T>,
): Promise<T> {
  if (!tracer) return run()
  const name = operations.has(operation) ? 'rouga.' + operation : 'rouga.operation'
  const attributes = { 'db.system.name': systems.get(driver) ?? 'other', 'db.operation.name': name }
  let result!: Promise<T>
  let started = false
  let current: ClientSpan | undefined

  async function execute(span?: ClientSpan) {
    try {
      return await run()
    } catch (error) {
      // Never forward the error object, messages or stacks. These often contain SQL.
      if (span) {
        observe(() => span.setStatus({ code: 2 })) // SpanStatusCode.ERROR
        observe(() => span.setAttribute('error.type', '_OTHER'))
      }
      throw error
    } finally {
      if (span) observe(() => span.end())
    }
  }

  // OTel calls the callback synchronously with the span active. Keep the
  // actual promise private so a broken tracer cannot swallow or replay work.
  function start(span?: ClientSpan) {
    if (started) {
      if (span && span !== current) observe(() => span.end())
      return
    }
    started = true
    current = span
    result = execute(span)
  }
  observe(() => tracer.startActiveSpan(name, { kind: 2, attributes }, start)) // SpanKind.CLIENT
  if (!started) start()
  return result
}
