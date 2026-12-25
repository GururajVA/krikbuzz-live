# Krikbuzz Live architecture

Krikbuzz Live is a mobile-first cricket match centre designed for always-live simulated fixtures, durable scorecards and sub-second WebSocket updates. Product and submission obligations are in [Requirements](docs/REQUIREMENTS.md), public protocol details are tracked in the [API contract](docs/API_CONTRACT.md), and package selections and lower-level design are in [Detailed architecture](docs/ARCHITECTURE.md).

## System boundaries

| Component | Responsibility |
| --- | --- |
| Next.js web | Render match and scorecard views, predictions, leaderboards, fan chat and AI features. Use TanStack Query for server data and Zustand for local interface and connection state. Reconcile socket events with the cached match view and the last applied cursor. |
| Express API and native WebSocket gateway | Validate requests, enforce access, provide HTTP reads and writes, and serve ordered WebSocket subscriptions. A gateway replica can resume a subscription using PostgreSQL and Redis without requiring session affinity. |
| Simulator and relay | Run independently of browser sessions. The simulator advances persisted fixtures. The relay publishes committed changes and dispatches durable work for settlement, AI and notifications. |
| Background workers | Consume BullMQ jobs with separate resource bounds for settlement, AI and notifications. Reconcile missing work and make each durable effect idempotent. |
| PostgreSQL and Prisma | Store authoritative fixtures, simulator position, match events, projections, predictions, settlements and outbox records. Persist pending moderation and AI jobs and their validated results. |
| Redis and BullMQ | Fan out updates across gateway replicas and dispatch jobs. Recovery uses PostgreSQL if a subscriber misses an update or Redis loses pending work. |

```mermaid
flowchart LR
    Browser["Browser"] --> Web["Next.js web"]
    Browser <-->|HTTPS and WSS| Gateway["Express API and ws gateway"]
    Gateway <--> DB[("PostgreSQL")]
    Simulator["Simulator"] -->|Delivery transaction| DB
    DB -->|Committed outbox work| Relay["Relay"]
    Relay --> Redis[("Redis pub/sub and BullMQ")]
    Redis -->|Live updates| Gateway
    Redis -->|Jobs| Workers["Background workers"]
    Workers -->|Durable effects| DB
    Workers -->|Grounded tasks| AI["Gemini or Groq"]
```

## State transitions and real-time delivery

1. On startup, the simulator reads the persisted schedule, current fixture, next due delivery and committed position. The same scheduling loop handles recovery and normal operation. It advances due matches and starts successors according to the confirmed cadence and competition rules.
2. Serialize competing writes per match. In one PostgreSQL transaction, verify the expected simulator position, reserve the next ordered event position, append the delivery under a unique logical key, update the projection and simulator state, and record the outbox intent. A deterministic reducer tracks legal balls separately from delivery attempts and derives scorecards and results from persisted cricket facts.
3. Relay committed events asynchronously. Publication and job dispatch each track progress and retry with stable identities. Consumers can see work more than once. Unique keys and transactions ensure that retries produce one durable effect. Reconciliation can redeliver work after a relay crash or Redis restart.
4. For resumption, buffer live updates before capturing the replay boundary. Replay persisted events after the client cursor through that boundary, then drain and deduplicate buffered events. Normal delivery also checks for gaps. A consistent snapshot and cursor support resync when required by the contract. Heartbeats, bounded buffers and jittered reconnects handle dead or slow connections.
5. Serialize a prediction submission with the authoritative over window transition. Recheck the cutoff after acquiring the coordination lock where time is part of the rule. Settle eligible predictions from committed over facts and publish leaderboard revisions after settlement commits. Recover and compare standings from the settlement ledger.

Atomic scorecard updates cost transaction time and per-match coordination. They give reads a consistent score through a known event cursor and prevent partial delivery writes. Redis fan-out keeps the live path fast while replay and reconciliation add bounded database work. Measure lock wait, delivery latency and replay load before changing this balance.

## AI, security and mobile behavior

AI jobs use bounded concurrency, timeouts and retries, separate from simulation and live updates. Pass only relevant committed match facts, validate evidence and render statistics from known values. Unapproved chat stays private. Failed or delayed model work has a distinct status, while match progression and scoreboards continue.

Budget by job type and provider using request and token limits, rate-limit backoff, admission limits, and monitoring of quota, estimated spend and queue age. Reuse a valid durable result for the same job and source version. On quota exhaustion or degraded provider health, bound queue growth and expose honest pending or unavailable states. Provider selection, limits and costs will be measured before deployment.

Validate environment and client input on the server. Enforce JWT authentication and per-operation authorization at HTTP and WebSocket boundaries. Hash passwords with bcrypt and keep provider keys, database credentials and signing secrets in server-side deployment configuration. Recheck the public repository history, release artifacts, client bundles and logs for secret exposure before publishing.

Cache only public scorecard data for offline viewing and show its last-updated time. Protect push subscription ownership and deduplicate notifications. Support permission and capability states for voice alongside text interaction.

## Unattended deployment

The public HTTPS application and WSS gateway must remain operational independently of the developer and the developer's computer through at least January 31, 2027. Select external hosting with continuously running services, no inactivity suspension for the scheduler, and support for long-lived WebSockets without inactivity termination. Validate quotas, hosting limits and funding through the evaluation window. Docker Compose provides the reproducible local and CI topology.

- Supervise web, gateway, simulator, relay and worker processes with automatic start and restart. Separate process liveness from dependency readiness so a temporary PostgreSQL or Redis outage does not cause a restart loop. Retry dependencies with bounded backoff and resume from durable state. The simulator starts and resumes with zero browser traffic.
- Keep PostgreSQL storage independent of application release and process lifecycle. Take backups and rehearse restoration to another instance. Run verified migrations once per release. Use compatible schema transitions so the previous application can run during rollout or rollback. For incompatible transitions, test a repair or restore strategy first.
- Inject secrets through the hosting environment and keep runtime credentials out of source and deployment artifacts. Automate builds and release verification with GitHub Actions and host-side process supervision. A local machine is used for development only.
- Monitor public HTTP and WSS health externally, plus fixture advancement, delivery lag, replay errors, outbox age, database and Redis readiness, restart counts, AI quota and spend. Retain deployment and monitoring evidence through the evaluation window. Design probes to observe progress without starting it.

## Release verification

Verify the public endpoints from an independent client. Observe fixture progress after restarting the simulator and infrastructure without a site visit. Exercise WebSocket idle connections, reconnect and replay, and check event and scorecard consistency across releases and restoration. Simulate provider rate limits and budget exhaustion while measuring score progression. Record the target, runs, outcomes and limits in [Progress](docs/PROGRESS.md) and [Test matrix](docs/TEST_MATRIX.md). Keep implementation walkthroughs and source references in the [Developer guide](docs/DEVELOPER_GUIDE.md).
