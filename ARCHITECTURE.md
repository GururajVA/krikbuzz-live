# Krikbuzz Live architecture

Krikbuzz Live is a mobile-first cricket match centre designed for always-live simulated fixtures, durable scorecards and sub-second WebSocket updates. The workspace separates `apps/web`, `apps/api`, `packages/shared` and `packages/config`, with `infrastructure`, `tests` and `docs` owning system configuration, verification and design. This document specifies the architecture baseline for the [implementation plan](docs/IMPLEMENTATION_PLAN.md).

The implementation covers health and readiness, authentication, autonomous T20 scoring, replicated WebSocket delivery, over predictions, live standings, AI-moderated fan chat, grounded questions, ball commentary and innings highlights. The public release uses the single-gateway profile described below. [Public match centre](https://krikbuzz-live-va.malaysiawest.cloudapp.azure.com) · [Evaluator walkthrough](README.md#evaluator-walkthrough).

| Design area | Detailed reference |
| --- | --- |
| Module interfaces, frontend tree, HTTP lifecycle and versions | [Detailed architecture](docs/ARCHITECTURE.md) |
| Entity relationships, constraints, indexes, transactions and recovery | [PostgreSQL data model](docs/DATA_MODEL.md) |
| T20 scoring, fixture cycles and prediction policies | [Cricket and prediction rules](docs/CRICKET_RULES.md) |
| WebSocket lifecycle, Redis notices, exact replay and timing | [Real-time design](docs/REALTIME.md) |
| Grounded AI, commentary and fan moderation | [Engagement pipelines](docs/ENGAGEMENT.md) |
| Trust boundaries and defensive checks | [Security and threat model](docs/SECURITY.md) |
| Deployment, 50-client verification and 100,000-client sizing | [Capacity and deployment](docs/CAPACITY.md) |
| Product and submission obligations, exact public interface status | [Requirements](docs/REQUIREMENTS.md), [API contract](docs/API_CONTRACT.md) |

## System boundaries

| Component | Responsibility |
| --- | --- |
| Next.js web | Render match and scorecard views, predictions, leaderboards, fan chat and AI features. Use TanStack Query for server data and Zustand for local interface and connection state. Reconcile socket events with the cached match view and the last applied cursor. |
| Express API and native WebSocket gateway | Validate requests, enforce access, provide HTTP reads and writes, and serve ordered WebSocket subscriptions. A gateway replica can resume a subscription using PostgreSQL and Redis without requiring session affinity. |
| Simulator and relay | The simulator advances persisted fixtures without browser sessions. The relay leases committed outbox rows, publishes Redis notices and settles ready prediction windows in PostgreSQL. |
| Background worker | Claims commentary, innings summary and wicket notification work from PostgreSQL. Expiring leases and completion checks fence retries. Provider calls run outside score and lease transactions. |
| PostgreSQL and Prisma | Store authoritative fixtures, simulator position, match events, projections, predictions, settlements, approved chat, outbox records and durable worker jobs and results. |
| Redis and BullMQ | Redis carries advisory cross-replica notices and shared rate limits. BullMQ implements the independent `foundation` queue's `health-probe` job. Gateways recover missed events from PostgreSQL. |

The base Compose profile supports the two gateways shown here. The public Azure instance runs one gateway and uses the same replay and persistence paths.

```mermaid
flowchart LR
    Browser["Fan browsers"] <-->|HTTPS and WSS| Edge["TLS ingress and load balancer"]
    Edge -->|HTTPS| Web["Next.js web"]
    Edge <-->|HTTP and /ws| API1["API and WS replica 1"]
    Edge <-->|HTTP and /ws| API2["API and WS replica 2"]
    Web -->|Initial score| API1
    DB[("PostgreSQL primary")] -->|Committed head and ordered pages| API1
    DB -->|Committed head and ordered pages| API2
    Simulator["Simulator"] -->|Delivery, score and outbox transaction| DB
    Relay["Outbox relay"] <-->|Claim and acknowledge| DB
    Relay -->|Per-match sequence notice| Redis[("Redis pub/sub")]
    Redis -->|Advisory wake-up| API1
    Redis -->|Advisory wake-up| API2
    Worker["AI and push worker"] <-->|Durable jobs and leases| DB
    Worker -->|Intelligence revision notice| Redis
```

## State transitions and real-time delivery

1. On startup, the simulator reads the persisted schedule, current fixture, next due delivery and committed position. The same loop handles recovery and normal operation. The public match stays `demo`. Each cycle and innings gets a new immutable ID, and the match's ordered score stream continues across the boundary.
2. Serialize competing writes per match. In one PostgreSQL transaction, verify the expected simulator position, reserve the next ordered event position, append the delivery under a unique logical key, update the projection and simulator state, and record the outbox intent. A deterministic reducer tracks legal balls separately from delivery attempts and derives scorecards and results from persisted cricket facts.
3. The relay leases committed outbox rows, publishes advisory notices to Redis and acknowledges only published leases. An expired lease can repeat a notice. A gateway uses the notice to reconcile the PostgreSQL head for its subscribed match rooms.
4. Register a resuming session before reading the committed high-water mark. Replay to that boundary and retain only the highest confirmed newer head during replay. One writer fetches and sends the contiguous missing suffix. Each gateway also batches PostgreSQL head checks every 350 ms for active rooms, including after Redis loss, so an unannounced final ball is still delivered.
5. Open the next prediction window during its predecessor over. Resolve a body-only submission within the current fixture. Once that fixture ends, resolve its successor's first-over opener until the first attempt locks it. The optional `If-Match` header binds a specific advertised window, including a preview. Submissions take a shared lock on the row closed by the first attempted delivery. One unique key allows one pick per fan and window. The simulator records a complete total or cancellation intent with the final delivery. The relay settles that intent and commits a separate prediction revision. API replicas reconcile it from PostgreSQL, including when Redis is down.

```mermaid
sequenceDiagram
    participant F as Fan
    participant A as API
    participant P as PostgreSQL
    participant S as Simulator
    participant R as Settlement worker
    participant G as WebSocket gateways
    F->>A: Submit innings, over and bucket with optional If-Match
    A->>P: Lock window FOR SHARE and insert unique pick
    S->>P: Lock window on first attempted delivery
    S->>P: Commit final total or cancellation with ball
    R->>P: Claim window and commit outcomes and revision
    R-->>G: Announce revision through Redis
    G->>P: Read committed settlement revision
    G-->>F: Settlement and leaderboard update
    F->>A: Refresh standings from settled rows
```

Atomic scorecard updates cost transaction time and per-match coordination. They give reads a consistent score through a known event cursor and prevent partial delivery writes. Redis fan-out keeps the live path fast while replay and reconciliation add bounded database work. Measure lock wait, delivery latency and replay load before changing this balance.

## Database design

One stable match row owns the `demo` stream and next due time. Each cycle owns fixture-specific team and player snapshots. The seed creates the first cycle and roster under the match lock. The simulator assigns each innings a UUID and each delivery a contiguous sequence. It stores adjudicated delivery facts, an immutable event snapshot, innings and over projections, and the outbox pointer together. HTTP history and native WebSocket replay read through a captured head and preserve every delivery. The browser obtains an HTTP bootstrap snapshot and resumes WebSocket updates from its sequence. [Database ER diagram, constraints and indexes](docs/DATA_MODEL.md).

## Scaling model

Gateway instances reuse one Redis subscriber each and reconcile all active match heads in one primary query per pass. Socket sessions share immutable encoded delivery pages, with a last-sent cursor and one pending write per socket. Replica affinity is optional. Provision separate budgets for the gateway fleet, PostgreSQL, Redis and background workers. The 100,000-fan model is a sizing estimate and requires staged testing. [Capacity estimates and verification plan](docs/CAPACITY.md).

## Fan chat and moderation

The API authenticates a sender and uses one atomic Redis rolling window per user and match. An approved message is written with its author display name and the next chat sequence in the same short transaction. The transaction locks the room's chat head, independent of the simulator. WebSocket gateways receive the committed chat position through Redis and read approved messages from PostgreSQL. Their periodic primary reads also recover a lost final notice. Clients load older messages with an exclusive sequence cursor and reconnect with a separate chat cursor on the same match socket. [Chat flow](docs/ENGAGEMENT.md#chat-admission-moderation-and-public-ordering).

Gemini and Groq adapters classify plain text with a structured verdict and a deadline before the write starts. Per-instance concurrency limits keep review requests bounded. Provider errors fail chat posting closed and the simulator stays independent. Approved plaintext is rendered through React text nodes. Rejected or unavailable messages never enter the database, Redis channel or WebSocket stream.

## AI, security and mobile behavior

The responsive Next.js and React frontend uses Tailwind CSS, custom styles, Zustand and TanStack Query. A match-scoped layout keeps one socket while navigating between overview, scorecard, predictions, leaderboard, chat and questions. Charts are derived from committed deliveries through the applied score sequence. Browsing older commentary or chat anchors its reading position until the fan returns to the latest item. The browser revalidates the administrator's current role before showing simulation controls. [Frontend modules and browser checks](docs/DEVELOPER_GUIDE.md#m7-frontend-modules).

Delivery insertion creates durable AI jobs in PostgreSQL with a trigger. The separate worker claims due jobs with expiring leases, releases the database before model I/O, and commits fenced results and notification revisions. The simulator and gateways never wait for a provider. Results are keyed by source delivery or innings, so slow work can finish after a later ball or fixture. [Job and replay design](docs/ENGAGEMENT.md#ball-commentary-and-innings-summary).

Ask the Match captures the committed score and aggregates in one repeatable-read transaction. A constrained model plan selects a supported intent, and server functions render the answer from the pinned facts. Commentary and summaries follow the same split between model selection and factual rendering. The renderer never accepts player names, shot descriptions or numbers from a model. [Grounded questions](docs/ENGAGEMENT.md#grounded-question-answering).

AI jobs use bounded concurrency, timeouts and retries, separate from simulation and live updates. Pass only relevant committed match facts, validate evidence and render statistics from known values. Unapproved chat stays private. Failed or delayed model work has a distinct status, while match progression and scoreboards continue.

Budget by job type and provider using request and token limits, rate-limit backoff, admission limits, and monitoring of quota, estimated spend and queue age. Reuse a valid durable result for the same job and source version. On quota exhaustion or degraded provider health, bound queue growth and expose honest pending or unavailable states. The isolated Groq run verified commentary, moderation, Ask and innings summaries with 11 real requests and 4,302 total tokens. [Credentialed verification and usage](docs/TEST_REPORT.md#prompt-13f-credentialed-groq-verification).

Validate environment and client input on the server. Enforce JWT authentication and per-operation authorization at HTTP and WebSocket boundaries. Hash passwords with bcrypt and keep provider keys, database credentials and signing secrets in server-side deployment configuration. Recheck the public repository history, release artifacts, client bundles and logs for secret exposure before publishing.

The public PWA shell restores the last applied scorecard and timestamp from device storage and resumes normal ordered WebSocket replay when connectivity returns. The score cache holds public match snapshots only. The installable shell and the wicket notification handler share one service worker. Voice recognition and speech synthesis are browser capabilities. Transcriptions go through the same grounded Ask endpoint as typed questions.

PostgreSQL queues wicket identities transactionally with each dismissal. Worker replicas expand eligible devices in batches, claim attempts under leases, and send encrypted VAPID Web Push outside the match transaction. A subscription belongs to an authenticated account and device. Unique attempt keys, stable notification tags and a bounded worker-side display cache cover duplicate claims and delivery retries. The live-score pipeline advances independently of vendor push. [Engagement pipelines](docs/ENGAGEMENT.md#wicket-web-push).

## Unattended deployment

Application release `72818c3` runs on a single Azure for Students Linux VM in Malaysia West with 2 vCPUs, 4 GB RAM and a 128 GiB Standard SSD. The production Compose stack with its zero-cost overlay runs one Express/WebSocket gateway, standalone Next.js, the simulator, the outbox and settlement relay, and the background worker. Caddy terminates HTTPS and WSS on a stable Azure DNS hostname backed by a deletion-locked Standard static IPv4. [Public match centre](https://krikbuzz-live-va.malaysiawest.cloudapp.azure.com) · [Deployment and recovery steps](docs/DEPLOYMENT.md).

PostgreSQL and authenticated Redis use a private data network. Named volumes retain PostgreSQL history, Redis AOF state and Caddy’s TLS data. A one-shot migration service uses the application database role and finishes before the API, simulator and worker start. The simulator targets one delivery every 2,750 ms and preserves the same public cursor across restarts and fixture cycles. This topology trades away replica and host redundancy to stay within Student credits. A daily PostgreSQL backup runs on the VM. One encrypted copy was restored off-host through demo sequence 34882. Recovery from disk loss depends on the latest verified off-host copy. [Backup and monitoring evidence](docs/OPERATIONS.md#prompt-14b-operational-checkpoint).

The hosted API and worker share an 18-attempt rolling-day Groq Free pilot. The worker labels factual commentary and highlights when model capacity is unavailable. Ask calculates facts from PostgreSQL, and chat fails closed without a reliable moderation result. Hosted wicket push remains disabled while VAPID is unconfigured. [Zero-cost profile](docs/DEPLOYMENT.md#zero-cost-profile) · [Runtime AI evidence](README.md#cricket-intelligence).

Caddy checks `/api/score-readiness` for PostgreSQL-dependent routing. `/api/readiness` reports both PostgreSQL and Redis for operations. The scoreboard can continue on PostgreSQL during a Redis interruption, including new connections, and engagement that requires Redis returns its documented service error. The API trusts forwarding information from Caddy’s private address only. The base two-gateway profile provides process-level redundancy. Recovery from host loss requires an off-host backup and external monitoring.

The public HTTPS application and WSS gateway must remain operational independently of the developer and the developer's computer through at least January 31, 2027. Select external hosting with continuously running services, no inactivity suspension for the scheduler, and support for long-lived WebSockets without inactivity termination. Validate quotas, hosting limits and funding through the evaluation window. Docker Compose provides the reproducible local and CI topology.

- Supervise web, gateway, simulator, relay and worker processes with automatic start and restart. Separate process liveness from dependency readiness so a temporary PostgreSQL or Redis outage does not cause a restart loop. Retry dependencies with bounded backoff and resume from durable state. The simulator starts and resumes with zero browser traffic.
- Keep PostgreSQL storage independent of application release and process lifecycle. Take backups and rehearse restoration to another instance. Run verified migrations once per release. Use compatible schema transitions so the previous application can run during rollout or rollback. For incompatible transitions, test a repair or restore strategy first.
- Inject secrets through the hosting environment and keep runtime credentials out of source and deployment artifacts. Automate builds and release verification with GitHub Actions and host-side process supervision. A local machine is used for development only.
- Monitor public HTTP and WSS health externally, plus fixture advancement, delivery lag, replay errors, outbox age, database and Redis readiness, restart counts, AI quota and spend. Retain deployment and monitoring evidence through the evaluation window. Design probes to observe progress without starting it.

## Release verification

Verify public endpoints from an independent client. The 50-client run must deliver every committed ball to every connected client within 1 second, measured conservatively from the database commit to complete WebSocket receipt. Exact reconnect tests compare all missed balls with the database sequence, including changes during replay and cycle rollover. The [100,000-client model](docs/CAPACITY.md) estimates bandwidth, gateway count, replay load and hosted cost for later validation.

**Hosted evidence.** Independent checks confirmed trusted HTTPS and ordered WSS replay, autonomous scoring, fan signup and login, predictions, leaderboard and grounded deterministic Ask. After restarting PostgreSQL, the API and the simulator, the earliest tested ball remained intact and the sequence advanced. The later external run delivered all 400 expected pairs to 50 spectators under one second. Continuous operation through January 31 and recovery after total host loss remain open. [Hosted measurements](docs/PERFORMANCE_REPORT.md#prompt-13i-controlled-hosted-verification).

The later Azure update put `bd0264c` on the API and worker and enabled a Groq Free pilot guarded by a shared 18-attempt rolling-day Redis ledger. The rollout retained the single-gateway topology and the volumes for PostgreSQL, Redis and TLS. Degraded model paths preserve factual score data and prevent unmoderated chat. [Pilot verification](docs/TEST_REPORT.md#prompt-13h-b-hosted-groq-free-pilot).

**Local evidence.** Integration and browser suites, the two-gateway production topology, Redis recovery and the bounded credentialed Groq run were verified in local or CI environments. These results describe separate environments from the public Azure VM. [Test report](docs/TEST_REPORT.md) · [Performance report](docs/PERFORMANCE_REPORT.md) · [Operations](docs/OPERATIONS.md).

Observe fixture progress after restarting the simulator and infrastructure without a site visit. Verify idle sockets and committed data across releases and restoration. Exercise provider timeouts and budget exhaustion while measuring actual score progression. Record evidence in [Progress](docs/PROGRESS.md) and [Test matrix](docs/TEST_MATRIX.md). Maintain source references and reasoning in the [Developer guide](docs/DEVELOPER_GUIDE.md).

OpenAI Codex assisted with design, implementation, verification and deployment. The project’s disclosed AI assistance and separate runtime provider evidence are recorded in the README. [Development disclosure](README.md#ai-assisted-development).
