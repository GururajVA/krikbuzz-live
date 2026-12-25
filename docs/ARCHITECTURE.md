# Krikbuzz Live architecture

This is the proposed implementation baseline. [Requirements](REQUIREMENTS.md) governs product scope, and [API contract](API_CONTRACT.md) tracks the external wire specification.

The [root architecture](../ARCHITECTURE.md) covers system boundaries and the unattended deployment and verification requirements for the public submission.

## Deployable components

| Component | Responsibility |
| --- | --- |
| Next.js web | Mobile-first match centre, authentication and engagement flows. TanStack Query owns fetched server views. Zustand owns local connection and interface state. One live event handler reconciles the query cache and the current replay position. |
| Express API and ws gateway | HTTP contract, authenticated actions, match and scorecard reads, native WebSocket subscriptions, bounded replay and live fan-out. API replicas share PostgreSQL and subscribe to relevant Redis channels. |
| Simulation and background workers | Simulate scheduled deliveries, relay committed changes, settle predictions, and process AI or notification jobs. Use separately bounded execution for simulation, relay and provider work so endpoint latency and model quotas cannot starve the match clock. |
| PostgreSQL and Prisma | Authoritative fixtures, users, append-only match events, transactional scorecard projections, prediction windows and settlements, leaderboard data, chat moderation decisions, generated artifacts and outbox work. |
| Redis and BullMQ | Fast cross-replica notification and background job delivery. Workers and gateways reconstruct state and pending work from PostgreSQL after a disruption. |

Use a pnpm workspace with a web package, a backend package with separate API and worker entry points, and a shared package for dependency-light domain types and contract schemas where appropriate. Keep provider adapters, secrets and database clients server-only. Compose is the reproducible integration topology. Production can scale the gateway and worker entry points independently based on measured load.

## Match lifecycle and scoring

1. Persist the fixture schedule and current simulation position. The scheduler advances due matches and ensures a successor can start after the current fixture ends. Keep test seeding and clock control deterministic.
2. Serialize commits per match. A delivery transaction validates the expected simulation position, appends the event with a unique logical delivery key, updates the scorecard projection and lifecycle state, and creates durable outbox work. A retry after a committed write resolves to the same logical event.
3. Separate the ordered event cursor, delivery attempt and legal ball count. Validate extras, wickets, strike, over boundaries and chase termination against the confirmed competition rules. A deterministic reducer calculates totals and the match result from persisted facts. Test projection rebuild against live write-path results.
4. After commit, relay live changes through Redis and enqueue asynchronous work independently. Each destination has its own retry progress. Retry using stable keys and make database effects idempotent. A reconciler finds abandoned or missing work by durable status, including jobs lost after queue restart.

## Live delivery and recovery

- Assign a monotonic cursor per ordered match stream in the same transaction as its events. The snapshot and its cursor come from one consistent database view. Keep private or filtered streams from creating apparent gaps in the public cursor.
- For a subscription, register and buffer live updates before reading the replay boundary. Replay committed events after the supplied cursor through the captured boundary. Drain the buffered stream in order, discard duplicates and reconcile gaps against PostgreSQL. Use bounded queues for replay and slow consumers.
- Pub/sub is a wake-up and fan-out path. Detect missing updates on an active connection as well as on reconnect. Compare subscribed high-water marks with PostgreSQL on subscriber recovery and at a bounded reconciliation interval. Batch these reads by active match across clients. A stale or invalid cursor follows the contract's resync behavior once defined.
- Apply each event idempotently on the client. Resume from the last applied cursor with jittered backoff. Explicitly show reconnecting or stale data and return to live after catch-up. Use heartbeats and clean up subscriptions and buffers after disconnects.
- Track commit-to-client latency independent of simulation cadence. Collect latency percentiles, event loss after recovery, sequence gaps, replay duration and count, outbox lag, socket count and backpressure. Set timings and capacity from the evaluator contract and measured load.

## Prediction and leaderboard integrity

The server looks up the authorized user and authoritative window inside the write path. Plan to serialize submissions and the first-delivery transition against the same window or match coordination record. Recheck the authoritative cutoff after obtaining the lock where time is part of the rule. Enforce final duplicate and edit semantics with database constraints and transactional updates. If a client countdown differs from the server, the server response decides the outcome.

Settle from the completed over's committed facts, with a unique settlement per eligible prediction and versioned policy as needed. Publish leaderboard revisions only after commit. Stable tie handling, scope and scoring follow the source rules once supplied. Rebuild rankings from settlements and compare the result to the displayed projection.

## AI and user-facing failure paths

- Use Gemini and Groq behind a common server-side interface with separate task limits, deadlines and bounded retries. Store job identity, source event or snapshot cursor, and durable result state. Select an available structured-output model during implementation. [Gemini structured outputs](https://ai.google.dev/gemini-api/docs/structured-output), [Groq structured outputs](https://console.groq.com/docs/structured-outputs).
- Fetch structured, match-scoped facts from committed state. Let the model choose relevant evidence, structure and phrasing within task bounds. Validate references and their meaning against that snapshot. Render all statistics and outcomes from verified facts. Constrain commentary, Q&A and summaries to supported claims and withhold output when grounding fails. Treat chat and questions as untrusted text.
- Persist pending chat privately. Release only approved messages into the public stream and history. Show the sender an honest pending, rejected or unavailable state. Apply moderation consistently to submission, retries and all public delivery paths.
- Scores continue during provider throttling, timeout or outage. Commentary and summary entries expose their own status. Q&A can report insufficient match evidence or provider unavailability. Use bounded queues, budget limits and metrics per job class.
- Plan app-shell and public scorecard caching with a last-updated label and explicit reconnect handling. Keep private data out of shared caches. Scope push subscriptions to their owner, handle revocation, and deduplicate delivery work by recipient and trigger. Offer a text path for unsupported or denied voice capability.

## Security, UX and operations

Validate environment variables and all untrusted inputs. Check JWTs and per-operation authorization on the server, including protected socket subscriptions and messages. Use bcrypt through its library, constrained request sizes and rate limits, and secret redaction. Choose browser session handling, CSRF protections and cross-origin policy together once the credential contract is available. Use protected connections for deployed HTTP and WebSockets.

Make the live score, innings and connection status readable at mobile widths. Support keyboard navigation, accessible names and feedback, and reduced motion. Use screen reader announcements selectively so bursts of score updates leave the interface usable. Keep loading, empty, error and success states explicit for each user-facing flow.

Plan health and readiness checks, structured logs with correlation IDs and credential redaction, migration verification, a persistent Compose database volume, and a backup and restore exercise for the deployment environment. Measure database contention, worker lag, retry rates and provider failures before choosing scaling thresholds.

## Proposed version baseline

These are stable version lines for planning. Phase 1 will select exact supported patches, resolve peer dependencies and lockfiles, and verify installation, migrations, builds and tests in the target environment.

| Area | Selected baseline | Compatibility anchors |
| --- | --- | --- |
| Runtime, workspace, language | Node.js 24 LTS, pnpm 10.x, TypeScript 5.9.x in strict mode | [Node release lines](https://nodejs.org/en/about/previous-releases), [pnpm compatibility](https://pnpm.io/installation#compatibility), [Prisma 7 upgrade guide](https://www.prisma.io/docs/guides/upgrade-prisma-orm/v7), [Zod requirements](https://zod.dev/#requirements) |
| Web and design system | Next.js 16.x App Router, React/React DOM 19.2.x, Tailwind CSS 4.x with its matching PostCSS plugin, shadcn/ui components generated with CLI 4.x, Motion 12.x | [Next.js 16 release](https://nextjs.org/blog/next-16), [Tailwind with Next.js](https://tailwindcss.com/docs/installation/framework-guides/nextjs), [shadcn/ui Tailwind v4 integration](https://ui.shadcn.com/docs/tailwind-v4), [shadcn CLI 4](https://ui.shadcn.com/docs/changelog/2026-03-cli-v4), [Motion React compatibility](https://motion.dev/docs/react-installation) |
| Web state | Zustand 5.x, TanStack Query 5.x | [Zustand v5 migration](https://zustand.docs.pmnd.rs/reference/migrations/migrating-to-v5), [TanStack Query v5 requirements](https://tanstack.com/query/latest/docs/framework/react/guides/migrating-to-v5) |
| API, real-time and auth | Express 5.x, ws 8.x, Zod 4.x, jsonwebtoken 9.x, bcrypt 6.x | [Express 5 guide](https://expressjs.com/en/guide/migrating-5.html), [ws](https://github.com/websockets/ws), [Zod 4](https://zod.dev/), [jsonwebtoken](https://github.com/auth0/node-jsonwebtoken), [bcrypt compatibility](https://github.com/kelektiv/node.bcrypt.js#version-compatibility) |
| Storage and background work | PostgreSQL 17.x, Prisma 7.x client and CLI with matching PostgreSQL driver adapter and pg 8.x, Redis Open Source 8.12.x, BullMQ 6.x, ioredis 5.x | [PostgreSQL version policy](https://www.postgresql.org/support/versioning/), [Prisma 7 requirements](https://www.prisma.io/docs/orm/v7/reference/system-requirements), [Redis OSS releases](https://redis.io/docs/latest/operate/oss_and_stack/stack-with-enterprise/release-notes/redisce/), [BullMQ releases](https://github.com/taskforcesh/bullmq/releases), [BullMQ connections](https://docs.bullmq.io/guide/connections) |
| AI | Gemini and Groq structured-output APIs via server-side adapters. Configure a supported stable model for each provider. | [Gemini structured outputs](https://ai.google.dev/gemini-api/docs/structured-output), [Groq structured outputs](https://console.groq.com/docs/structured-outputs) |
| Verification | Vitest 4.x with Vite 7.x, Supertest 7.x, Playwright 1.66.x, and a Node.js/ws load harness | [Vitest 4 compatibility](https://v4.vitest.dev/guide/migration), [Supertest](https://github.com/forwardemail/supertest), [Playwright release notes](https://playwright.dev/docs/release-notes#version-166) |
| Infrastructure and CI | Docker Engine 29.x and Compose CLI 5.x using the Compose Specification. GitHub Actions on a supported Linux runner with Node 24 and the pinned pnpm version. | [Docker release notes](https://docs.docker.com/engine/release-notes/29/), [Compose versions](https://docs.docker.com/compose/intro/history/), [GitHub Actions Node.js CI](https://docs.github.com/en/actions/tutorials/build-and-test-code/nodejs) |
