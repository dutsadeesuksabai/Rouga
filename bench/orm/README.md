# PostgreSQL connection and query benchmark

This opt-in benchmark compares a source build of Rouga, the npm release pinned in this directory, direct `pg`, Drizzle ORM, Sequelize and TypeORM. Each path runs the same parameterized PostgreSQL query, using its native raw SQL API. The test covers the cost of reaching a database and reusing the connection. It does not cover model hydration, joins, migrations or the features of a full ORM.

## Results on Windows

On a Ryzen 5 7600 running Node 26.15.1 and native PostgreSQL 17.12 over loopback, each implementation ran in 12 fresh processes per pool size. The checkout is the bundled build in this repository. The baseline is the unmodified npm release of Rouga 0.2.2. Both identify as 0.2.2 in the captured reports. All paths use `pg` 8.23.1.

### One connection per pool

The first column of timings includes importing the library, connecting and fetching the first row. Warm timings measure individual requests. Heap is the increase in live JavaScript heap after warm-up and collection.

| Implementation | First row (ms) | Warm p50 (µs) | Warm p95 (µs) | Warm queries/s | Heap (MiB) |
| --- | ---: | ---: | ---: | ---: | ---: |
| Direct pg | 64.91 | 94.70 | 158.75 | 9,590 | 1.98 |
| **Rouga checkout** | **70.92** | **96.65** | **160.25** | **9,314** | **2.10** |
| Rouga 0.2.2 on npm | 75.77 | 99.00 | 156.65 | 9,424 | 2.21 |
| Drizzle 0.45.4 | 121.09 | 115.05 | 180.60 | 8,211 | 3.54 |
| Sequelize 6.37.8 | 241.73 | 126.35 | 190.15 | 7,388 | 9.13 |
| TypeORM 1.1.4 | 198.02 | 113.65 | 170.00 | 8,468 | 8.30 |

The checkout reached the first row 4.86 ms earlier than the published release, with about 112 KiB less live heap. The published release had a 3.60 µs lower warm p95 and slightly higher sequential throughput. Direct pg had the lowest median latency. [See the one-connection data](../results/orm-win32.json).

### Four connections and four concurrent requests

Every timed worker in both runs used all four PostgreSQL backends. The first run measured 1,000 queries per phase after 100 warm-up queries. The repeated run used 6,000 per phase and 600 for warm-up. Batch latency is the time to receive all four results. Throughput counts individual queries.

| Implementation | Short run QPS | Longer run QPS | Longer batch p50 (µs) | Longer batch p95 (µs) |
| --- | ---: | ---: | ---: | ---: |
| Direct pg | 28,558 | 29,010 | 130.80 | 195.25 |
| **Rouga checkout** | **28,211** | **28,877** | **130.00** | **201.60** |
| Rouga 0.2.2 on npm | 31,646 | 27,685 | 135.35 | 207.50 |
| Drizzle | 24,309 | 21,707 | 176.75 | 258.55 |
| Sequelize | 19,051 | 18,094 | 197.20 | 313.30 |
| TypeORM | 21,466 | 23,655 | 152.40 | 224.35 |

The checkout had higher batch throughput than the three ORMs in both runs. Against Rouga 0.2.2 the direction reversed, from 10.9% lower to 4.3% higher. Treat the difference between Rouga builds as inconclusive. Direct pg handled 0.46% more queries per second than the checkout in the longer test. These tiny loopback queries are sensitive to scheduling, JIT and pool behavior.

The three reports cover 1,209,816 verified calls across all six implementations, including warm-up and first results. [Short run](../results/orm-pool4-win32.json) · [Longer run](../results/orm-pool4-long-win32.json)

### Installation size

Each row comes from a separate clean install with the same driver. Total bytes include the library, driver and installed dependencies. The extra column subtracts the driver-only install. The script adds regular file lengths, excluding npm shims, hidden lockfiles and symlinks. It seeds installs with the benchmark lockfile and disables install scripts. Filesystem allocation, tree-shaken browser bundles and runtime memory are separate measurements.

| Install | Total bytes | Extra bytes over pg | Packages |
| --- | ---: | ---: | ---: |
| pg | 469,685 | 0 | 14 |
| **Rouga checkout + pg** | **526,011** | **56,326** | **15** |
| Rouga 0.2.2 on npm + pg | 541,444 | 71,759 | 15 |
| Drizzle + pg | 10,987,659 | 10,517,974 | 15 |
| Sequelize + pg | 16,492,714 | 16,023,029 | 34 |
| TypeORM + pg | 24,179,989 | 23,710,304 | 42 |

Rouga's own installed files shrank by 21.5%. With pg included, the change was 2.9%. The build tool and comparison packages are absent from the consumer install. ORM packages also ship features outside this workload. [See the install data](../results/footprint-win32.json).

### What the router itself costs

With a synthetic adapter returning an already-resolved promise, repeated `await db('DB').connect` took 57.3 ns per call in the checkout and 130.8 ns in the release. Dispatching a parameterized `.sql()` call took 207.0 and 232.5 ns respectively. These are medians of 12 runs of 100,000 validated calls per path. They measure only JavaScript routing after the first open. [See the routing data](../results/routing-win32.json).

## Run it

From the repository root, use Node 22.16+ on 22.x or Node 24.11+ to satisfy both Rouga and TypeORM. The separate installation keeps the comparison libraries out of Rouga's runtime and development dependencies.

```sh
npm ci
npm run build
npm ci --prefix bench/orm --ignore-scripts --no-fund --no-audit
node bench/orm/footprint.mjs
node bench/orm/routing.mjs
npm run db:setup
docker compose --env-file bench/env.rouga up -d --wait postgres
node bench/orm/lifecycle.mjs
node bench/orm/run.mjs --rounds 12 --iterations 1000 --warmup 100 --width 4 --output bench/results/orm-local.json
node bench/orm/run.mjs --rounds 12 --iterations 1000 --warmup 100 --width 4 --pool 4 --output bench/results/orm-pool4-local.json
node bench/orm/run.mjs --rounds 12 --iterations 6000 --warmup 600 --width 4 --pool 4 --output bench/results/orm-pool4-long-local.json
```

Use an isolated test machine. The worker accepts the `POSTGRES` fields from `bench/env.rouga` only, on `127.0.0.1` with database `rouga_bench` and user `rouga`. The application config is ignored. A disposable native PostgreSQL server with the same credentials can replace Compose. Set `BENCH_PG_PORT` to select a different local port. The workload needs no tables and does not write application data. To stop a Compose server started for this comparison, run `docker compose --env-file bench/env.rouga stop postgres`.

Omit `--output` to print JSON to stdout. A supplied path is overwritten. Use a multiple of six rounds so each contender runs once in each position per cycle. Each process submits `--iterations` queries in each warm phase. Choose a count divisible by `--width`. The defaults are 6 rounds, 500 queries per warm phase, 100 warm-up queries and a width of 4.

### Multiple connections

The lifecycle test closes two named pools during 100 in-flight requests each and repeats this 12 times. PostgreSQL reports the pool name through `application_name` and the physical connection through `pg_backend_pid()`. The test verifies 2,400 returned values, 24 native callbacks, 24 queries submitted during shutdown and the four-connection limit. It also reuses one mutable parameter array and checks that queued calls keep their original values. CI checks correctness without imposing a wall-clock performance threshold.

Use `--pool 4 --width 4` to submit four requests at a time to a pool of four. The pool limit defaults to 1 and accepts 1–16. Choose a width at least as large as the pool to exercise every connection.

After the first warm-up query, multi-connection workers send a wave of bound queries with a 25 ms `pg_sleep` so connection attempts overlap. A wave must return a distinct PostgreSQL backend PID for each slot. Workers retry up to eight waves and fail if the pool exceeds the limit, fails to fill or later returns an unexpected PID. These checks exclude startup discovery connections internal to an ORM.

`poolFillMs` includes the deliberate sleeps and any retries. Treat it as a setup diagnostic. `poolFillQueries` records how many extra setup queries ran. Neither enters the warm timers or `verifiedSelects`. Each multi-connection run records the total durations `singleMs` and `queuedMs` and the number of distinct backend PIDs observed across timed batches. The summary reports the smallest such count as `minBatchBackends`.

## What is measured

- **Startup** measures elapsed time from the first dynamic import through the first returned row in a fresh Node process. It includes pool setup, authentication and each library's discovery queries. Node startup, shared environment parsing and result checks are outside this timer. Both Rouga versions use direct URLs to their built ESM entry points. The other implementations use public package imports. The host filesystem and PostgreSQL caches can remain warm.
- **Workload** uses `SELECT $1::int AS id, pg_backend_pid() AS pid` with a changing bound integer. Every row must contain the expected integer and a verified backend PID. With one connection the PID must match the first result. The runner checks the installed `pg` version for each contender. Rouga looks up `REPORTS` on every request. Drizzle uses its tagged SQL API. Sequelize uses `QueryTypes.SELECT` and TypeORM uses `DataSource.query`.
- **Memory** is the change in process heap usage and RSS from before import to after warm-up, with an explicit garbage collection at each reading. These deltas include the driver, client library and its allocations. They are approximate and can vary across processes and operating systems.
- **Warm latency** measures one round trip at a time, then time to complete a batch of requests. Requests beyond the pool limit queue for a connection. Compare batch times at the same width and pool size. Individual and batch timers exclude row validation. Throughput counts queries per second and includes loop and validation costs.
- **Results** contain per-process observations and medians across processes. A p95 in the summary is the median of process-level nearest-rank p95s. `verifiedSelects` counts the first query, warm-up, individual queries and queued queries. It excludes the separate server metadata query that `pg` runs after timing. Run on an otherwise idle system. Small gaps can reflect measurement noise.
