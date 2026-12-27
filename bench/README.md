# <img src="../assets/Rouga-R.svg" width="36" alt="" align="absmiddle"> Rouga benchmarks

## Three-database benchmark

For connection setup, warm pools and installation size across Rouga, Drizzle,
Sequelize and TypeORM, see the [PostgreSQL comparison](orm/README.md).

Use the source checkout with Node.js, Docker for Linux containers on x86-64 and a Compose version supporting `up --wait`. This development-only setup enables `ACCEPT_EULA=Y` for the [SQL Server Developer image](https://learn.microsoft.com/en-us/sql/linux/quickstart-install-connect-docker?view=sql-server-ver16). Review the applicable terms before starting it.

```sh
npm ci
npm run db:up
npm run bench:db
npm run db:down
```

The setup generates random passwords in the ignored file `bench/env.rouga`. It leaves an existing file alone. The benchmark reads only that file. Keep it for this disposable stack and never point it at an application database. Docker Compose also reads shell variables, so unset any matching `ROUGA_*` keys in your shell before starting. By default the three ports are bound to loopback. SQL Server trusts the local test certificate and uses `sa` on `tempdb`. Use a dedicated, least-privileged account and a verified certificate for production.

| Engine | Host port | Client | Bound parameter |
| --- | ---: | --- | --- |
| SQL Server 2022 Developer | 11433 | `mssql` | `@id` |
| MySQL 8.4 | 13306 | `mysql2/promise` | `?` |
| PostgreSQL 17 | 15432 | `pg` | `$1` |

Set `BENCH_PG_PORT` to point the runner at a different loopback port when forwarding PostgreSQL from a VM. This changes the benchmark client only.

To save the summary without overwriting the default raw sample file, run `npm run bench:db -- --summary bench/results/local-summary.json`. The chosen summary file is overwritten.

`db:up` waits for an SQL query to succeed on each service. The first run needs time to download images and initialize data files. To inspect progress, run `docker compose --env-file bench/env.rouga ps`. The `db:down` command removes this Compose project's containers and volumes. It leaves the credentials file for reuse.

### What the benchmark measures

- Rouga opens all three pools concurrently. Each driver path reuses the exact pool returned by `await db(name).connect` and calls its native methods. Rouga's path does a named lookup and calls `.sql()` every time. The SQL, values, database, pool and extraction of rows match. Connections, schema setup and warm-up are excluded.
- Each engine gets an independently seeded table with a random name and 32 rows keyed by integer ID. Each batch issues one parameterized indexed read per engine in parallel. Both paths rotate dispatch order and use the same sequence of IDs. Rows contain engine-specific values to detect accidental cross-routing. Any mismatch fails the run. The runner drops the tables it created and closes all pools in a `finally` block.
- After 100 warm-up batches per path, 12 paired rounds run 250 batches per path and alternate which path goes first. Override with `BENCH_WARMUP`, `BENCH_ROUNDS` (even) and `BENCH_ITERATIONS`. The default is 3,000 observations per engine per path, or 18,000 timed queries.
- The report at `bench/results/databases.json` contains individual latency samples, server and driver versions, pooled medians, nearest-rank p95s, and per-round differences. Batch timing measures elapsed time until all three responses arrive, before validation. Throughput counts all three queries divided by measured batch time. A positive latency delta means the routed path took longer. The results reflect one client with at most one query in flight per database. They do not estimate maximum throughput under load.

### Bundled build on three databases

The [bundled build at 42e71d3](https://github.com/dutsadeesuksabai/Rouga/commit/42e71d34d9e52791cb0bd1713c93c33b802c90b6) passed 90,000 timed reads across five fresh Node.js 24.9.0 processes. Each process ran the default workload against the same three Compose containers. The client ran on Windows with a Ryzen 5 7600. Docker ran in an Alpine Linux guest with QEMU 11.2 and WHPX, using loopback port forwarding and `BENCH_PG_PORT=25432`. The package version in this checkout still reads 0.2.2. The [five run summaries](results/compose-bundle-win32.json) identify the source commit and driver versions.

Each latency column shows the median of five process-level measurements. The batch ends when all three results arrive.

| Target | Direct median | Rouga median | Direct p95 | Rouga p95 |
| --- | ---: | ---: | ---: | ---: |
| SQL Server 2022 (16.0.4335.5) | 1.0819 ms | 1.0841 ms | 1.3683 ms | 1.3605 ms |
| MySQL 8.4.13 | 0.3180 ms | 0.3217 ms | 0.4387 ms | 0.4408 ms |
| PostgreSQL 17.12 | 0.3603 ms | 0.3667 ms | 0.5134 ms | 0.5116 ms |
| All three in parallel | 1.0939 ms | 1.0989 ms | 1.3817 ms | 1.3833 ms |

Routing added 5.0 µs to the median batch time (+0.46%). Individual runs ranged from −0.99% to +1.21%. Across all five processes, direct drivers averaged 2,601 queries/s and Rouga averaged 2,600 queries/s (−0.07% using unrounded values). The two paths shared the same open pools. These measurements describe warm queries only.

### Earlier three-database benchmark

Five consecutive Node.js 24.9.0 processes ran the default benchmark against the same three containers. The total was 90,000 verified timed reads, split evenly between native and routed queries. The [recorded results](results/compose-win32.json) include the individual run summaries and image digests.

| Target | Direct median | Rouga median | Direct p95 | Rouga p95 |
| --- | ---: | ---: | ---: | ---: |
| SQL Server 2022 (16.0.4335.5) | 1.4776 ms | 1.4949 ms | 4.1775 ms | 4.7427 ms |
| MySQL 8.4.13 | 0.4581 ms | 0.4637 ms | 1.5370 ms | 1.7494 ms |
| PostgreSQL 17.12 | 0.5427 ms | 0.5788 ms | 1.7362 ms | 1.9731 ms |
| All three in parallel | 1.5001 ms | 1.5023 ms | 4.2201 ms | 4.7811 ms |

Across all batches, the median increased by 0.0022 ms (+0.15%) and p95 increased by 0.5610 ms (+13.3%). Aggregate throughput was 1,530 queries/s direct and 1,477 queries/s through Rouga (−3.45%). The batch median difference varied from −4.10% to +9.15% across the five runs. Rouga had the lower batch median in 26 of 60 paired rounds. The small pooled median difference should not be interpreted as a fixed overhead.

The client ran on Windows 11 on a Ryzen 5 7600. Docker Engine 29.10.2 and Compose 5.8.1 ran inside an Alpine Linux x86-64 guest with 4 vCPUs and 5 GiB RAM using QEMU 11.2 with WHPX. The client used loopback TCP port forwarding. These are local development measurements. [Microsoft lists QEMU outside its supported SQL Server container environments](https://learn.microsoft.com/en-us/sql/linux/quickstart-install-connect-docker?view=sql-server-ver16). Recheck on a supported Linux deployment with your own workload before sizing production pools.

## Why the router runs in JavaScript

The TypeScript build looks up a cached handle using a JavaScript `Map`. A native driver can still own database I/O, parsing and numerical work. We tested the smaller decision of whether to move name selection itself into a [Node-API addon](https://nodejs.org/api/n-api.html).

## Cached name lookup

The measured operation starts with one of eight uppercase names and ends with a cached JavaScript handle. Rouga uses its public `rouga(name)` function. The C and Rust prototypes read the JS name as UTF-8, match its eight bytes against constants, and return an integer indexing the same handles. No connection is opened. These prototypes implement only this fixed lookup. They do not include dynamic configuration, case folding or error handling for arbitrary names.

| Method | Median time per lookup |
| --- | ---: |
| Rouga, compiled TypeScript | 15.99 ns |
| C through Node-API | 56.11 ns |
| Rust through Node-API | 56.66 ns |

[Raw timings](native/results.json) from one run on Windows x64, AMD Ryzen 5 7600, Node.js 24.9.0. After warm-up, 12 rounds of 2,000,000 calls per method use rotating execution order and verify handle identity. Crossing into native code and converting a string for this small operation cost more in this run than the JS lookup. The result says nothing about the relative speed of full database drivers.

To reproduce on Windows x64, install `clang`, `lld-link` and `rustc` for the MSVC target, then run from a source checkout in PowerShell.

```powershell
npm ci
npm run build
Set-Location bench/native
.\build.ps1
node bench.cjs
```

The benchmark-only binaries and sources are excluded from the npm archive.

## End-to-end SQLite call

Run `npm run bench` in the project root. The four paths use the same in-memory SQLite database and `SELECT ? AS value`. Each iteration prepares a statement, binds a value, materializes a row and awaits the result. The benchmark checks the returned values. It reports the median of 12 rounds of 10,000 calls per method after warm-up.

| Method | Median per query on the same machine |
| --- | ---: |
| Native `prepare().all()` | 5.294 µs |
| Native with result column inspection | 6.350 µs |
| `handle.sql()` | 6.320 µs |
| `rouga('DB').sql()` | 6.385 µs |

Rouga checks column metadata to distinguish reads, writes and statements with `RETURNING`. The second direct path performs the same check. Small differences within a few tenths of a microsecond vary between runs. These local measurements exclude network waits, pool contention, large rows and transaction costs. Measure representative queries with your own driver and concurrency before optimizing.
