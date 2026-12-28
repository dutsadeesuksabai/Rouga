# Rouga

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Static documentation generated as HTML, CSS and JavaScript, hosted on Cloudflare Pages from sources maintained in the Rouga GitHub repository. The intended domain is rouga.app.

## Users

Node.js developers working in JavaScript and TypeScript who need to connect SQL Server, PostgreSQL and MySQL in the same app. They may be evaluating libraries or integrating named connections into an existing service.

## Product Purpose

A developer should be able to try Rouga immediately, then connect three databases, verify the result and refer to driver-specific configuration.

## Positioning

One name maps to one lazily created driver pool or client. Rouga keeps each driver's parameter syntax and native client available. It has no required runtime dependencies and uses optional drivers.

## Operating Context

Developers move between documentation, their terminal and their editor. Search engines and coding assistants need access to the same English examples as human readers.

## Capabilities and Constraints

Keep site dependencies and deployment independent from npm consumers. Mark synthetic examples, distinguish hosted services from verified live database tests, and explain lifecycle and driver limitations. Keep credentials out of browser examples and site builds.

## Brand Commitments

Preserve Rouga's supplied wordmark and R icon. English is the default for public documentation. Keep commands, SQL and section links consistent when readers change languages.

## Evidence on Hand

The repository contains the MIT license, driver adapters and tests, an executable SQLite demo and measured reports under `bench/`. Benchmark results apply to their recorded builds and workloads.
