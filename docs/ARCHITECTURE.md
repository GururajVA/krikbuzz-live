# Krikbuzz Live architecture

This is the proposed implementation baseline. [Requirements](REQUIREMENTS.md) governs product scope, and [API contract](API_CONTRACT.md) tracks the external wire specification.

## Workspace and dependency boundaries

```text
apps/
  web/           Next.js app, feature components, server-state cache and live client
  api/           Express/ws entry point, domain modules, Prisma and worker entry points
packages/
  shared/        Pure cricket rules and value types, public schemas and event adapters
  config/        Shared TypeScript, lint and test configuration
infrastructure/  Container build and Compose definitions, deploy and monitoring assets
docs/            Architecture, contract, decisions, release and developer context
tests/           Cross-service integration, Playwright, load harness and fixtures
```

The foundation implements workspace manifests, tooling, the API and web shell, a Redis-backed worker, and normalized fixture and roster persistence. The directory layout defines remaining module ownership. Place pure reducer unit tests beside their code. Keep database race fixtures and system flows in `tests/`. Give each service its own configuration loader and environment schema. Shared configuration carries tooling defaults. Server credentials and provider code belong exclusively on the server.

Dependencies flow from applications into `shared` and `config`. Within `apps/api`, HTTP and WebSocket adapters call use cases, which call domain policies and explicit repository or publisher ports. PostgreSQL, Redis, BullMQ and AI implementations satisfy those ports. Domain types import no Express, Prisma, ws or provider clients. Keep router, probability generator, replay and queue internals out of the browser bundle. A single composition root per process initializes pools, adapters, signal handling and telemetry.

## Backend modules

| Module | Owns | Dependencies and boundaries |
| --- | --- | --- |
| Authentication | Account reads and writes, bcrypt credential verification, JWT issuance and verification, assumed session lifecycle | Exposes a validated principal and authorization policy. Other modules receive an identity, never a raw token or password hash. |
| Matches | Stable public match lookup, cycle lifecycle metadata, roster and read snapshots | Resolves `demo` to a stable match aggregate and looks up a specific or current cycle. Reads authoritative projections at a consistent sequence. |
| Scoring | Validated outcomes, innings state and scorecard reducer | The shared package defines wire schemas and overs and rate formatting. The API hosts the pure scorer and persists projections through the simulator's transaction. |
| Simulation | Due-fixture selection, seeded generation, delivery commit, rollover and startup recovery | Owns the score-stream write transaction. Calls scoring, the over boundary transition and outbox ports. Independent of request traffic. |
| Predictions and leaderboard | Window lookup, authenticated submissions, cutoff, settlement and ranking read model | Locks the same over row as the simulator. Consumes committed terminal-over work. The leaderboard derives durable points and signals new revisions. |
| WebSockets | Upgrade policy, subscription router, bounded history handoff and outbound buffers | Reads PostgreSQL history through the match and replay ports. Uses Redis fan-out as a latency path. Client commands pass the same auth, validation and write use cases as HTTP where the contract permits. |
| Chat | Posting limits, private pending moderation state, approved history and room publication | Shares the auth principal and queue infrastructure. Public chat order is independent of score order. |
| AI | Provider adapter, moderation decisions, commentary, summaries and grounded Q&A | Reads versioned evidence via an allowlisted fact service. Stores bounded durable job status and validated outputs. No provider I/O on the score path. |
| Jobs and notifications | Outbox leasing, Redis publish, BullMQ dispatch and reconciliation, push sending | Owns delivery attempts and retry controls. Destination-specific workers own their durable domain effects. Push subscriptions are owner-scoped. |
| Platform | Environment parse, pools, error mapping, readiness, trace IDs, metrics and shutdown | No business rules. Migration credentials are separate from ordinary process credentials. |

The API binary serves HTTP and owns its native `ws` gateway. Standalone simulator and relay processes use separate database pools. Gateway replicas share PostgreSQL and the Redis channel prefix. Settlement, AI and push are planned as separate asynchronous work. Hosting can scale gateway and worker roles independently, starting with colocated HTTP and WebSockets.

## Frontend component hierarchy

```mermaid
flowchart TD
    Root["Root layout and providers"] --> Index["Match list and states"]
    Root --> Match["Match centre route"]
    Root --> Auth["Sign-in and account views"]
    Match --> Live["Live match provider"]
    Live --> Header["Score header and connection status"]
    Live --> Tabs["Match navigation"]
    Tabs --> Score["Scorecard and ball timeline"]
    Tabs --> Fan["Predictions, leaderboard and fan chat"]
    Tabs --> AI["Commentary, summaries and Ask Cricket"]
    Live --> Controls["Push, voice and offline controls"]
```

- Server-render the match shell and public snapshot where helpful. The snapshot and its sequence are read atomically. Hydrate one TanStack Query cache and use cycle-scoped keys for scorecards, predictions, standings and chat. A stable match key carries the active cycle and its score-stream high-water mark.
- The scoreboard loads an initial snapshot with TanStack Query and mounts one native socket coordinator. Zustand stores the latest applied score, cursor and connection state. The coordinator de-duplicates by sequence and resumes without advancing through a gap. Future secondary views can invalidate their own revisions independently.
- Keep auth mutations, prediction submission, chat and AI questions feature-local. Acknowledgments reflect server status. Gate “live” on replay completion, preserve stale data with its timestamp and show pending, locked, rejected, empty or retry states where applicable. Push and voice are capability-gated and text remains usable. Offline storage uses only last-known public scorecard snapshots.
- Build navigation and score updates for narrow screens, keyboard, reduced motion and targeted live-region announcements. A mobile view prioritizes current score, over and connection state before historical cards and engagement panels.

## HTTP request lifecycle

```mermaid
sequenceDiagram
    participant C as Web client
    participant E as TLS edge and Express
    participant U as Use case
    participant P as PostgreSQL
    participant W as Background roles
    C->>E: Request defined by contract
    E->>E: Trace, limits, credentials, Zod validation
    E->>U: Validated command or query and principal
    U->>P: Authorized query or bounded transaction
    P-->>U: Consistent result or committed write
    U-->>E: Typed outcome
    E-->>C: Exact contract status, headers and body
    W->>P: Claim committed asynchronous work
```

At the trusted edge, enforce size and connection limits and set a correlation ID. Route adapters parse the contract and validate input before domain use. Resolve and validate identity, check resource access, and bind any write to its immutable cycle/innings/window as supported by the contract. Use typed internal outcomes for authorization, conflicts, missing entities, bounds and retryable dependency failures. Map to exact external statuses and shapes centrally. Acknowledgments follow commit. Expensive model work uses bounded asynchronous processing and exposes only the contract's prescribed pending or final behavior. For routes that require a final answer, any bounded HTTP wait stays isolated from the worker and score path.

Cursors, deadlines, reset messages, external routes and errors use the official shapes when supplied. Internal names and type examples in these documents are design terms. They do not add a public field or substitute for a missing contract.

The [root architecture](../ARCHITECTURE.md) covers system boundaries and the unattended deployment and verification requirements for the public submission.

## Deployable components

| Component | Responsibility |
| --- | --- |
| Next.js web | Mobile-first match centre and authentication with planned engagement flows. TanStack Query fetches the initial scoreboard. The live socket coordinator updates the score, replay position and connection state in Zustand. |
| Express API and ws gateway | HTTP contract, authenticated actions, match and scorecard reads, native WebSocket subscriptions, bounded replay and live fan-out. API replicas share PostgreSQL and subscribe to relevant Redis channels. |
| Simulation and background workers | Simulate scheduled deliveries, relay committed changes, settle predictions, and process AI or notification jobs. Use separately bounded execution for simulation, relay and provider work so endpoint latency and model quotas cannot starve the match clock. |
| PostgreSQL and Prisma | Authoritative fixtures, users, append-only match events, transactional scorecard projections, prediction windows and settlements, leaderboard data, chat moderation decisions, generated artifacts and outbox work. |
| Redis and BullMQ | Fast cross-replica notification and background job delivery. Workers and gateways reconstruct state and pending work from PostgreSQL after a disruption. |

Use the separately runnable entry points above with the root workspace structure. Compose is the reproducible integration topology. The [capacity plan](CAPACITY.md) sets initial measurements and scaling decisions.

## Match lifecycle and scoring

1. Persist the fixture schedule and current simulation position. The scheduler advances due matches and ensures a successor can start after the current fixture ends. Keep test seeding and clock control deterministic.
2. Serialize commits per match. A delivery transaction validates the expected simulation position, appends the event with a unique logical delivery key, updates the scorecard projection and lifecycle state, and creates durable outbox work. A retry after a committed write resolves to the same logical event.
3. Separate the ordered event cursor, delivery attempt and legal ball count. Validate extras, wickets, strike, over boundaries and chase termination against the confirmed competition rules. A deterministic reducer calculates totals and the match result from persisted facts. Test projection rebuild against live write-path results.
4. After commit, relay live changes through Redis and enqueue asynchronous work independently. Each destination has its own retry progress. Retry using stable keys and make database effects idempotent. A reconciler finds abandoned or missing work by durable status, including jobs lost after queue restart.

Multiple simulator instances discover due matches without waiting on one busy match. Claim and recheck the match while holding its database row lock, and obtain the relevant over lock in the match-to-over order. Work is deterministic from a persisted cycle seed, rules version and attempt identity. A worker crash before commit rolls back the attempt. A crash after commit leaves the next position and outbox durable. On boot, recheck due time and resume with a bounded catch-up policy that spaces resumed attempts and honors outstanding deadlines. Exactly one active cycle belongs to `demo`, every innings has a fresh identity, and the public score sequence advances through cycle transitions. See [Data model](DATA_MODEL.md) and [Cricket and prediction rules](CRICKET_RULES.md).

```mermaid
sequenceDiagram
    participant S as Simulator
    participant P as PostgreSQL primary
    participant R as Outbox relay
    participant X as Redis
    participant A as API replica A
    participant B as API replica B
    participant C as Reconnecting client
    C->>B: /ws with last applied cursor C
    B->>B: Register session before head read
    B->>X: Ensure room subscription
    B->>P: Capture committed head H
    B->>P: Read bounded pages after C through H
    S->>P: Commit next delivery, score and outbox
    R->>P: Lease committed outbox intent
    R->>X: Publish advisory sequence notice
    X-->>A: Wake match room A
    X-->>B: Wake match room B
    B->>P: Confirm higher committed head
    B-->>C: Replay through H
    B-->>C: Send committed suffix via the same writer
    loop Every 350 ms while rooms are active
        B->>P: Reconcile current heads including lost notices
    end
```

## Live delivery and recovery

- Assign a monotonic cursor per ordered match stream in the same transaction as its events. The snapshot and its cursor come from one consistent database view. Keep private or filtered streams from creating apparent gaps in the public cursor.
- For a subscription, register and buffer live updates before reading the replay boundary. Replay committed events after the supplied cursor through the captured boundary. Drain the buffered stream in order, discard duplicates and reconcile gaps against PostgreSQL. Use bounded queues for replay and slow consumers.
- Pub/sub wakes the ordered delivery path. Gateways compare subscribed high-water marks with PostgreSQL on Redis recovery and on a periodic tail check. The public socket rejects an invalid cursor and retains the stable range needed for reconnection. [Wire contract](API_CONTRACT.md#m3-websocket-score-stream).
- Apply each event idempotently on the client. Resume from the last applied cursor with jittered backoff. Explicitly show reconnecting or stale data and return to live after catch-up. Use heartbeats and clean up subscriptions and buffers after disconnects.
- Measure every committed ball to complete client-frame receipt for all 50 connected evaluation clients. Every pair must arrive within 1 second. Track UI application separately alongside delivery percentiles, sequence gaps, replay time, outbox lag, socket count and backpressure. See [Real-time protocol design](REALTIME.md) and [Capacity and deployment](CAPACITY.md).

## Prediction and leaderboard integrity

The server binds the request to an immutable window in a specific cycle. Submissions use a shared row lock on the window. Opening, first-attempt locking and terminal transitions use an exclusive lock. Recheck the database clock after obtaining the shared lock, accept new writes only before the deadline while the window is open, and let uniqueness enforce one selection per user/window. Treat the same stored choice as an idempotent replay. No ball attempt, including a wide or no-ball, may leave a window open. If a client countdown differs from the server, the server response decides the outcome.

Settle from committed terminal over facts and the recorded over policy version, with a unique settlement per eligible prediction. Void incomplete overs. Publish the leaderboard revision only once the over's settlement is finalized. Query ranks from finalized durable settlements in the cycle and share revision-cached views across viewers. The [prediction rules](CRICKET_RULES.md#over-predictions-and-ranking) give the provisional adjacent-bucket points, tie behavior and rollover rules.

## AI and user-facing failure paths

- Use Gemini and Groq behind a common server-side interface with separate task limits, deadlines and bounded retries. Store job identity, source event or snapshot cursor, and durable result state. Select an available structured-output model during implementation. [Gemini structured outputs](https://ai.google.dev/gemini-api/docs/structured-output), [Groq structured outputs](https://console.groq.com/docs/structured-outputs).
- Fetch structured, match-scoped facts from committed state. Let the model choose relevant evidence, structure and phrasing within task bounds. Validate references and their meaning against that snapshot. Render all statistics and outcomes from verified facts. Constrain commentary, Q&A and summaries to supported claims and withhold output when grounding fails. Treat chat and questions as untrusted text.
- Persist pending chat privately. Release only approved messages into the public stream and history. Show the sender an honest pending, rejected or unavailable state. Apply moderation consistently to submission, retries and all public delivery paths.
- Scores continue during provider throttling, timeout or outage. Commentary and summary entries expose their own status. Q&A can report insufficient match evidence or provider unavailability. Use bounded queues, budget limits and metrics per job class.
- Plan app-shell and public scorecard caching with a last-updated label and explicit reconnect handling. Keep private data out of shared caches. Scope push subscriptions to their owner, handle revocation, and deduplicate delivery work by recipient and trigger. Offer a text path for unsupported or denied voice capability.

See [Engagement pipelines](ENGAGEMENT.md) for worker state, evidence binding, shared chat admission and release conditions.

## Security, UX and operations

Validate environment variables and all untrusted inputs. Check JWTs and per-operation authorization on the server, including protected socket subscriptions and messages. Use bcrypt through its library, constrained request sizes and rate limits, and secret redaction. Choose browser session handling, CSRF protections and cross-origin policy together once the credential contract is available. Use protected connections for deployed HTTP and WebSockets.

Make the live score, innings and connection status readable at mobile widths. Support keyboard navigation, accessible names and feedback, and reduced motion. Use screen reader announcements selectively so bursts of score updates leave the interface usable. Keep loading, empty, error and success states explicit for each user-facing flow.

Plan health and readiness checks, structured logs with correlation IDs and credential redaction, migration verification, a persistent Compose database volume, and a backup and restore exercise for the deployment environment. Measure database contention, worker lag, retry rates and provider failures before choosing scaling thresholds.

See [Security and threat model](SECURITY.md) for trust boundaries, access controls and defensive verification. See [Capacity and deployment](CAPACITY.md) for the production topology, load analysis and evaluation-period operations.

## Proposed version baseline

The foundation is locked with pnpm 10.14.0. Key resolved versions are TypeScript 5.9.3, Next.js 16.5.3, React 19.3.1, Tailwind CSS 4.3.5, Express 5.3.0, Prisma 7.10.1, ioredis 5.11.1, Zod 4.6.7, Pino 10.4.0, Vitest 4.1.12 and Playwright 1.66.1. Compose uses PostgreSQL 17.12 and Redis 8.12.2. Consult `pnpm-lock.yaml` for the full dependency graph.

The following baseline continues to guide later modules. Libraries unused in the foundation enter with their features.

| Area | Selected baseline | Compatibility anchors |
| --- | --- | --- |
| Runtime, workspace, language | Node.js 24 LTS, pnpm 10.x, TypeScript 5.9.x in strict mode | [Node release lines](https://nodejs.org/en/about/previous-releases), [pnpm compatibility](https://pnpm.io/installation#compatibility), [Prisma 7 upgrade guide](https://www.prisma.io/docs/guides/upgrade-prisma-orm/v7), [Zod requirements](https://zod.dev/#requirements) |
| Web and design system | Next.js 16.x App Router, React/React DOM 19.x, Tailwind CSS 4.x with its matching PostCSS plugin, shadcn/ui components generated with CLI 4.x, Motion 12.x | [Next.js 16 release](https://nextjs.org/blog/next-16), [Tailwind with Next.js](https://tailwindcss.com/docs/installation/framework-guides/nextjs), [shadcn/ui Tailwind v4 integration](https://ui.shadcn.com/docs/tailwind-v4), [shadcn CLI 4](https://ui.shadcn.com/docs/changelog/2026-03-cli-v4), [Motion React compatibility](https://motion.dev/docs/react-installation) |
| Web state | Zustand 5.x, TanStack Query 5.x | [Zustand v5 migration](https://zustand.docs.pmnd.rs/reference/migrations/migrating-to-v5), [TanStack Query v5 requirements](https://tanstack.com/query/latest/docs/framework/react/guides/migrating-to-v5) |
| API, real-time and auth | Express 5.x, ws 8.x, Zod 4.x, jsonwebtoken 9.x, bcrypt 6.x | [Express 5 guide](https://expressjs.com/en/guide/migrating-5.html), [ws](https://github.com/websockets/ws), [Zod 4](https://zod.dev/), [jsonwebtoken](https://github.com/auth0/node-jsonwebtoken), [bcrypt compatibility](https://github.com/kelektiv/node.bcrypt.js#version-compatibility) |
| Storage and background work | PostgreSQL 17.x, Prisma 7.x client and CLI with matching PostgreSQL driver adapter and pg 8.x, Redis Open Source 8.12.x, BullMQ 6.x, ioredis 5.x | [PostgreSQL version policy](https://www.postgresql.org/support/versioning/), [Prisma 7 requirements](https://www.prisma.io/docs/orm/v7/reference/system-requirements), [Redis OSS releases](https://redis.io/docs/latest/operate/oss_and_stack/stack-with-enterprise/release-notes/redisce/), [BullMQ releases](https://github.com/taskforcesh/bullmq/releases), [BullMQ connections](https://docs.bullmq.io/guide/connections) |
| AI | Gemini and Groq structured-output APIs via server-side adapters. Configure a supported stable model for each provider. | [Gemini structured outputs](https://ai.google.dev/gemini-api/docs/structured-output), [Groq structured outputs](https://console.groq.com/docs/structured-outputs) |
| Verification | Vitest 4.x with Vite 7.x, Supertest 7.x, Playwright 1.66.x, and a Node.js/ws load harness | [Vitest 4 compatibility](https://v4.vitest.dev/guide/migration), [Supertest](https://github.com/forwardemail/supertest), [Playwright release notes](https://playwright.dev/docs/release-notes#version-166) |
| Infrastructure and CI | Docker Engine 29.x and Compose CLI 5.x using the Compose Specification. GitHub Actions on a supported Linux runner with Node 24 and the pinned pnpm version. | [Docker release notes](https://docs.docker.com/engine/release-notes/29/), [Compose versions](https://docs.docker.com/compose/intro/history/), [GitHub Actions Node.js CI](https://docs.github.com/en/actions/tutorials/build-and-test-code/nodejs) |
