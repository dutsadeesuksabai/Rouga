How much time does named routing add to a query? We tested a [specific Rouga source build](https://github.com/dutsadeesuksabai/Rouga/commit/42e71d34d9e52791cb0bd1713c93c33b802c90b6) with live databases. The following results apply to that build and test setup. The published 0.2.2 release is a separate comparison entry.

## Three databases in parallel

The benchmark ran 90,000 timed reads in five fresh Node.js 24.9 processes on Windows. Each batch fetched one indexed row per database from Linux containers. The two paths used the same warm pools, parameters and SQL. Each number is the median of five process measurements in milliseconds.

| Target | Driver p50 | Rouga p50 | Driver p95 | Rouga p95 |
| --- | ---: | ---: | ---: | ---: |
| SQL Server 2022 | 1.0819 | 1.0841 | 1.3683 | 1.3605 |
| MySQL 8.4 | 0.3180 | 0.3217 | 0.4387 | 0.4408 |
| PostgreSQL 17 | 0.3603 | 0.3667 | 0.5134 | 0.5116 |
| All three | 1.0939 | 1.0989 | 1.3817 | 1.3833 |

The difference in median batch time was 5 microseconds. Individual runs ranged from −0.99% to +1.21%. These timings exclude connection setup and depend on scheduling, network latency and database load.

[Inspect the five run summaries](https://github.com/dutsadeesuksabai/Rouga/blob/main/bench/results/compose-bundle-win32.json)

## PostgreSQL and ORMs

We measured raw SQL on PostgreSQL 17.12 over loopback using Node.js 26.15.1 on a Ryzen 5 7600. Each implementation ran in 12 fresh processes with one pooled connection. The first row includes module imports, connection setup and a parameterized query. Heap is the change in live JavaScript memory after warm-up and garbage collection.

| Implementation | First row (ms) | Warm p50 (µs) | Heap (MiB) |
| --- | ---: | ---: | ---: |
| Direct pg | 64.91 | 94.70 | 1.98 |
| Rouga source build | 70.92 | 96.65 | 2.10 |
| Rouga 0.2.2 on npm | 75.77 | 99.00 | 2.21 |
| Drizzle 0.45.4 | 121.09 | 115.05 | 3.54 |
| TypeORM 1.1.4 | 198.02 | 113.65 | 8.30 |
| Sequelize 6.37.8 | 241.73 | 126.35 | 9.13 |

The comparison covers raw queries. Model hydration, relationships and migrations are outside its scope. In the separate four-connection tests, the difference in throughput between Rouga builds changed direction between runs.

## Run the benchmarks

Use a disposable test environment and review the [Docker Compose setup and license notes](https://github.com/dutsadeesuksabai/Rouga/blob/main/bench/README.md) before starting SQL Server. From the repository root, run the following commands. The last command removes the test containers and their volumes.

```sh
npm ci
npm run db:up
npm run bench:db
npm run db:down
```

For startup, memory, package size and concurrency results, see the [PostgreSQL test instructions and data](https://github.com/dutsadeesuksabai/Rouga/tree/main/bench/orm).
