# Rouga 1.0.0

Rouga manages named database connections in JavaScript and TypeScript. Version 1.0 keeps the 0.3.1 query, transaction and queue APIs. Routing, circuit breakers and tracing are opt-in.

## Upgrading from 0.3.1

1. Check your version with `npm ls rouga`. To test 1.0 from a checkout, run `npm ci`, `npm test` and `npm pack`. Install the resulting archive in a separate app with `npm install /path/to/rouga-1.0.0.tgz`.
2. Keep your existing `env.rouga`, driver packages and SQL. Physical names still address their own client. New registry and connection methods are required if you manually implement the full TypeScript `Rouga` or `Connection` interface. Custom adapters can still return a session with only a client.
3. Add a logical route under a new name to opt in. Configure distinct physical targets using the same driver. Use `.read()` only when stale results are acceptable. Keep related statements inside one `.transaction()` on the writer.
4. Set connection and statement timeouts in the driver. A Rouga queue timeout applies before work starts. A health deadline bounds how long the caller waits for a probe. Neither can undo a write.
5. Confirm availability with `await db.health()` and inspect counters with `db.stats()`. Health probes can open pools and consume database resources. Statistics do neither.

## Development checkpoints

These versions identify commits on the road to 1.0.0. The package combines the changes in a single release.

| Checkpoint | Added |
| --- | --- |
| 0.3.2 | Registry and connection health checks, shared in-flight probes and per-caller deadlines |
| 0.3.3 | Workload and queue statistics, with pool counters where the driver exposes them |
| 0.4.0 | Ordered failover using preflight probes, with no replay after dispatch |
| 0.5.0 | Explicit read replicas and writer selection |
| 0.6.0 | Per-connection circuit breakers with a single recovery trial |
| 0.7.0 | Exact tenant IDs mapped to a physical name or logical route |
| 0.8.0 | Optional OpenTelemetry client spans through the application's tracer |
| 1.0.0 | Public API compatibility checks, safe shutdown during routing and multi-engine regression coverage |

## Compatibility commitment for 1.x

A breaking change to a documented public interface requires a new major version. Minor releases may add optional settings, methods, drivers, fields and error codes. Patch releases fix bugs. Handle unknown error codes defensively. No required runtime packages are needed for the core.

- **Entry points** include the default and named ESM registry, callable CommonJS export, `createRouga`, `parseConfig`, `loadConfig`, `RougaError`, exported TypeScript types and the two public SVG subpaths. The default registry is shared within a package instance. Node.js 22.16+ on 22.x and Node.js 24+ are supported. The CLI retains the no-argument demo, `demo`, `--help` and `--version`.
- **Registry** calls include lookup by normalized connection name, `names()`, exact `tenant(id)`, `health()`, `stats()` and `closeAll()`. Explicit connection entries replace the entire named configuration. Environment keys override corresponding file fields. No tenant is selected implicitly.
- **Connection** handles expose `name`, `driver`, the awaitable `connect` property, `sql`, `read`, `write`, `transaction`, `withClient`, `health`, `stats` and `close`. Managed statements snapshot the outer parameter container. Transaction callbacks receive a scoped `tx.sql` and settle after commit or rollback. Rouga never replays an application statement or callback.
- **Lifecycle** includes lazy pool creation, a shared opening attempt, FIFO admission for queued work and draining accepted jobs before close. A route shares physical pools and only drains its own work on close. The registry drains routes before closing physical clients. Later calls can reopen them. Finish raw client work yourself.
- **Errors** expose stable Rouga error codes. Driver errors, result metadata, native client APIs, internal files, diagnostic wording and exact CLI formatting are outside this contract. Rouga does not control a driver's own retries or guarantee replication, promotion of a standby, row isolation or transactions across databases.

[Routing guide](https://rouga.app/operations/) · [Package compatibility checks](scripts/check-package.mjs) · [Database integration](bench/transactions.mjs)
