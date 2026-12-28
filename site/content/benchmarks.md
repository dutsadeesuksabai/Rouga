The [Rouga 1.0.0 results](https://github.com/dutsadeesuksabai/Rouga/blob/main/bench/results/compose-1.0.0-win32.json) measure queries by physical connection name. The ORM comparison below uses an earlier source build.

## Three databases in parallel

The benchmark ran 90,000 timed reads in five fresh Node.js 24.9 processes on Windows. Each batch fetched one indexed row per database from Linux containers. The two paths used the same warm pools, parameters and SQL. Each number is the median of five process measurements in milliseconds.

| Target | Driver p50 | Rouga p50 | Driver p95 | Rouga p95 |
| --- | ---: | ---: | ---: | ---: |
| SQL Server 2022 | 1.15345 | 1.15005 | 1.5025 | 1.5548 |
| MySQL 8.4 | 0.33850 | 0.34285 | 0.4808 | 0.4819 |
| PostgreSQL 17 | 0.38460 | 0.39010 | 0.5712 | 0.5918 |
| All three | 1.16795 | 1.16440 | 1.5213 | 1.5772 |

Batch p50 was 0.30% lower with Rouga and p95 was 3.67% higher. The test excludes pool creation, failover checks, replica routing and tracing.

[Inspect the five run summaries](https://github.com/dutsadeesuksabai/Rouga/blob/main/bench/results/compose-1.0.0-win32.json)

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
