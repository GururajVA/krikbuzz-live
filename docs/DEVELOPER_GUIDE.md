# Krikbuzz Live developer guide

## Current status

The foundation contains Next.js, Express, PostgreSQL through Prisma, Redis and a BullMQ queue probe. M1 adds authentication. M2 adds the simulator and scorecards. M3 adds ordered WebSockets and G1 adds Redis-based horizontal delivery. M4 implements prediction windows and live standings. M5 adds moderated fan chat. M6 adds commentary and grounded Ask. G2 adds innings highlights. M7 adds the responsive match centre and protected admin view. The worker uses PostgreSQL for domain jobs. [Progress](PROGRESS.md) records executed verification.

The current workspace shares the health schema and demo ID through [shared code](../packages/shared/src/index.ts), and TypeScript defaults live under [shared config](../packages/config/tsconfig/base.json). Integration, browser and later load checks live under `tests`, with a dedicated seed check beside the API. [Workspace and dependency boundaries](ARCHITECTURE.md#workspace-and-dependency-boundaries).

## Reduced deployment and CI fixes

- The optional [zero-cost overlay](../infrastructure/compose.zero-cost.yaml) selects one Caddy upstream and sets `SIMULATION_INTERVAL_MS` to 2,750 in both the API and simulator. [`advanceMatch`](../apps/api/src/matches/simulation.ts) checks and writes the next deadline inside the existing PostgreSQL match transaction. The default profile runs at two seconds with two gateways. Check actual committed intervals and exact replay before qualifying a host.
- The hosted API and worker run `bd0264c` with an 18-attempt Free pilot shared between chat, Ask and editorial work. The simulator, relay and web retain `72818c3`. See the [Free-plan request path](#groq-free-request-path-local-13h-a) and the [hosted verification](TEST_REPORT.md#prompt-13h-b-hosted-groq-free-pilot).
- [`claimCommentaryBatch`](../apps/api/src/ai/jobs.ts) acquires a nonblocking transaction-scoped per-match lock before taking queue rows with `SKIP LOCKED`. This keeps concurrent claimants from splitting a ready batch before either reaches its size threshold. The lock releases with the claim transaction, before provider I/O. Durable lease tokens still fence completions. Check due time and contention for the selected match before diagnosing an empty batch. [Claim regression](../apps/api/test/intelligence.integration.test.ts).
- The [wicket browser test](../tests/e2e/bonus.spec.ts) deliberately installs a competing service-worker registration on the same origin. It finds the page's scope and observes both native push completions. Comparing the exact notification and the native display count after both dispatches detects duplicate display.
- The [nightly backup verifier](../infrastructure/production/nightly-backup.sh) takes a host lock, records the pre-dump `demo` high-water mark, and verifies the full custom archive before publishing it atomically. A separate directory limits retention to the schedule's own archives. The [public uptime probe](../infrastructure/production/public-uptime.mjs) checks exact liveness and a new delivery from an independent runner. Keep restore comparison and alert receipt separate from ordinary application health. [Failure handling and recovery evidence](OPERATIONS.md#prompt-14b-operational-checkpoint).

## Modules and important operations

### Foundation source

| Module | Responsibility and entry points |
| --- | --- |
| HTTP startup and shutdown | The server validates environment, opens process-scoped dependencies and installs signal handlers. On shutdown it stops admitting ready traffic, closes HTTP and then disconnects PostgreSQL and Redis. The worker stops PostgreSQL-backed AI and push processing and the BullMQ probe consumer before disconnecting its database and Redis clients. The shared shutdown handler gives cleanup a 20-second deadline. [API entry point](../apps/api/src/server.ts), [worker entry point](../apps/api/src/worker.ts), [shutdown handler](../apps/api/src/platform/shutdown.ts). |
| HTTP routes and errors | `createApp` adds allowlisted CORS, a 32 KB JSON limit and server-generated request IDs. It serves liveness and readiness. JSON, URI, not-found and unexpected errors use the central error mapper. Logs correlate requests by ID, method, route template, timing and outcome. [Express app](../apps/api/src/app.ts), [error handler](../apps/api/src/http/errors.ts), [logger](../apps/api/src/platform/logger.ts). |
| Infrastructure clients | `createDatabase` creates a Prisma client with the PostgreSQL adapter. `createRedisConnection` distinguishes API, producer and worker retry settings. `createReadinessCheck` combines independent PostgreSQL and Redis checks. [Database client](../apps/api/src/platform/database.ts), [Redis client](../apps/api/src/platform/redis.ts), [readiness checks](../apps/api/src/platform/readiness.ts). |
| Fixture and migration | Prisma config and schema resolve the migration and seed. `seedDemoFixture` locks the match and creates the roster once in one transaction. The declared demo ID stays stable; the seed leaves previously stored cycles, rosters and event counters intact. [Data model](DATA_MODEL.md#implemented-foundation), [Prisma configuration](../apps/api/prisma.config.ts), [fixture seed](../apps/api/prisma/demo-fixture.ts). |
| BullMQ foundation | `createFoundationQueue` and `createFoundationWorker` share the `foundation` queue name and configured prefix. The consumer accepts `health-probe` jobs with a UUID correlation ID and returns that ID with an `ok` status. The integration producer submits a probe. Match scheduling, settlement, AI and push work use PostgreSQL. [Queue](../apps/api/src/platform/queue.ts), [integration suite](../tests/integration/foundation.test.ts). |
| Health bridge | The browser calls a same-origin route, which reads server-only `API_ORIGIN`, requests liveness with a three-second timeout, validates the response and avoids caching. [Match centre](../apps/web/app/page.tsx), [status component](../apps/web/app/match-service-status.tsx), [health bridge](../apps/web/app/api/health/route.ts). |

### Local startup and service checks

For the host workflow, configure an ignored root `.env` using the local values in [.env.example](../.env.example) and start PostgreSQL and Redis using the configured addresses. With the workspace dependencies installed, run `pnpm db:deploy`, `pnpm db:seed` and then `pnpm dev`. The seed command generates the Prisma client before opening the database connection. Start the standalone worker in a separate process with `pnpm worker:dev`. The local Compose stack handles the data services and one-shot migration and seed before starting the application containers. [Workspace commands](../package.json), [Compose stack](../infrastructure/compose.yaml).

In Compose the API, worker and web containers start directly with Node. Compose init forwards `SIGTERM` to each process. When checking shutdown, inspect the API and worker logs for the start and completion messages and confirm both containers exit with code 0. [Container entry points](../infrastructure/Dockerfile).

### M1 authentication

The shared schemas validate the exact login and signup inputs. The API creates a fan explicitly, while PostgreSQL enforces a unique normalized email. Login compares against a dummy bcrypt digest on unknown emails and returns the same credentials error. The JWT contains a user ID. Authentication verifies the signature, issuer, audience and expiry and reads the current role from PostgreSQL. The role middleware protects the manual simulation command. [Shared schemas](../packages/shared/src/index.ts), [accounts](../apps/api/src/auth/accounts.ts), [middleware](../apps/api/src/auth/middleware.ts).

Redis uses an atomic fixed-window counter per operation, source address and normalized email. The API HMACs rate-limit identifiers and fails closed on store errors. Source addresses are derived from the directly connected peer by default. A private ingress listed in `TRUSTED_PROXY_ADDRESSES` may supply the verified client address. The per-email budget still applies independently. [Admission limiter](../apps/api/src/auth/rate-limit.ts) · [Environment validation](../apps/api/src/platform/env.ts).

The administrator command uses environment input and the same password policy. A conflicting fan account never gains admin privileges through a setup rerun. The web bridge forwards only signup and login and caps each body at 32 KiB. The account screen gates access using an in-memory Zustand session. Server middleware remains responsible for API authorization. [Admin setup](../apps/api/prisma/admin.ts), [web bridge](../apps/web/app/api/auth/%5Baction%5D/route.ts), [web session](../apps/web/app/auth/auth-session.tsx).

The API defaults to loopback port 4000 and logs at `info`. Production configuration requires PostgreSQL and Redis URLs and a `JWT_SECRET` of at least 32 characters. Give all API replicas the same signing secret so tokens and rate-limit buckets work across replicas. Production CORS starts with an empty allowlist and takes explicit HTTPS origins. Set `API_ORIGIN` for the web runtime, and give producers and workers the same `QUEUE_PREFIX`. The default queue prefix is `krikbuzz` and worker concurrency is 2, configurable from 1 to 64. Supply production secrets through the hosting environment. [Environment validation](../apps/api/src/platform/env.ts).

### M2 simulator and score feed

| Module | Responsibility and entry points |
| --- | --- |
| Simulator entry point | `run` starts on boot, invokes `advanceMatch` for `demo` and sleeps until the next poll. It retries failures against the database. On shutdown it cancels the sleep, waits for in-flight work and disconnects. It consumes neither Redis nor model credentials. [Simulator](../apps/api/src/simulator.ts). |
| Transaction and rollover | `advanceMatch` locks the match row, checks due time against the PostgreSQL clock and writes one attempt. `rollOver` copies fixture roster references into a new cycle and switches the first batting side. [Simulation](../apps/api/src/matches/simulation.ts). |
| Cricket rules | `startInnings` initializes the roster state. `applyDelivery` adjudicates a winning attempt, applies run and strike changes, records wickets, and evaluates completion. `inningsCard` calculates presentation rates and `matchResult` determines the winner or tie. `generateDelivery` selects weighted outcomes from the cycle seed and attempt identity. [Scoring](../apps/api/src/matches/scoring.ts), [generator](../apps/api/src/matches/generator.ts). |
| Feed and history | `createMatchesRouter` returns a repeatable-read scoreboard snapshot, serves admin-only manual simulation and uses `ballHistory` to stream every delivery above the cursor through a pinned head. [Routes](../apps/api/src/matches/router.ts), [wire schemas](../packages/shared/src/match.ts). |
| Mobile scoreboard | `MatchScoreboard` uses TanStack Query to bootstrap from a validated same-origin feed, then displays the latest ball applied by the socket coordinator. [Scoreboard](../apps/web/app/match-scoreboard.tsx), [bridge](../apps/web/app/api/matches/route.ts). |

### M3 and G1 real-time modules

| Module | Responsibility and entry points |
| --- | --- |
| Outbox relay | `publishPending` claims rows with an expiring token, publishes versioned Redis notices after the claim commits and acknowledges the current token. `relay.ts` retries pending batches in an independent process. [Publication](../apps/api/src/realtime/publication.ts), [relay entry point](../apps/api/src/relay.ts). |
| Gateway and match rooms | `attachScoreGateway` handles origin and path validation, active rooms, Redis re-subscription, PostgreSQL head reconciliation, heartbeat scheduling and graceful socket shutdown. [Gateway](../apps/api/src/realtime/gateway.ts). |
| Replay and delivery | `createScoreSession` owns the cursor and one ordered write, retaining a single highest target during initial replay. `createPageReader` shares encoded pages and bounds in-flight reads. `readDeliveryPage` verifies every immutable sequence and is also used by HTTP history. [Session](../apps/api/src/realtime/session.ts), [page reader](../apps/api/src/realtime/pages.ts), [database history](../apps/api/src/matches/history.ts). |
| Browser recovery | `useMatchStream` stores the applied score and cursor together in Zustand, retries with exponential backoff and jitter, and reconnects from that cursor on a gap. A network outage leaves the last score visible. [Stream hook](../apps/web/app/use-match-stream.ts). |
| Verification harness | `measureDelivery` launches API processes and the relay, waits for the relay's Redis connection, instruments the commit boundary and checks complete receipts, order and every outbox acknowledgment. On a missing acknowledgment it records the relay's exit state, observed Redis readiness, deferred publications and pending lease times before fixture cleanup. Use dedicated PostgreSQL and Redis instances. Distinct channel prefixes alone cannot isolate relays that lease work from the same database. [Load harness](../apps/api/test-support/realtime-load.ts) · [Integration suite](../apps/api/test/realtime.integration.test.ts) |

### M5 fan chat modules

| Module | Responsibility and entry points |
| --- | --- |
| HTTP | `createChatRouter` handles authenticated sends and public history. It calls the Redis limiter before moderation and maps rejection to 422. `readChatHistory` reads the newest page or seeks below an exclusive sequence. [Router](../apps/api/src/chat/router.ts), [persistence](../apps/api/src/chat/store.ts). |
| Redis admission | `attemptChat` implements a Lua sorted-set update with Redis server time. `acquireChatRequest` prevents two replicas from reviewing the same optional request key simultaneously. Lease release compares the owner before deleting. [Admission](../apps/api/src/chat/admission.ts). |
| Provider | `createModerationProvider` adapts the configured Gemini or Groq transport. `createModerationService` validates the verdict, enforces deadlines and concurrency, and converts uncertain outcomes to 503. The provider receives only text plus the system policy. [Moderation](../apps/api/src/chat/moderation.ts). |
| Ordered delivery | `appendApprovedChat` locks the chat head and commits the row with the new sequence. After commit, Redis hints wake gateways. `createChatPageReader` reads committed pages and verifies contiguity. The room's periodic primary read also advances the chat head when a hint was lost. [Store](../apps/api/src/chat/store.ts), [WS pages](../apps/api/src/realtime/pages.ts), [gateway](../apps/api/src/realtime/gateway.ts). |
| Browser | `FanChat` merges paginated history, approval acknowledgments and live events by sequence and renders text through React. `useMatchStream` resumes its own chat checkpoint independently of ball position. [Fan chat](../apps/web/app/fan-chat.tsx), [stream hook](../apps/web/app/use-match-stream.ts). |

The LLM call happens before the transaction and holds no database locks. Approval creates one row with the sender's display name, its creation timestamp and the next room sequence. A retry with a UUID reuses the committed row even if its original HTTP response was lost. The Redis lease reduces repeated provider calls. The database unique key and lookup under the chat head lock protect the write even when that lease expires. Because the matched room uses the permanent public match identity, its history continues across demo cycles.

### M6 and G2 intelligence modules

| Module | Responsibility and entry points |
| --- | --- |
| Provider transport | `createAIProvider` sends separate trusted policy and untrusted data and parses the vendor response envelope. `createAIRunner` enforces reservation, concurrency and deadline before validating a plan. [Provider](../apps/api/src/ai/provider.ts), [runner](../apps/api/src/ai/runtime.ts). |
| Durable worker | The delivery trigger records commentary and terminal innings jobs. `claimIntelligenceJob` takes an expiring lease with `SKIP LOCKED`. `processIntelligenceJob` loads the source ball and calls the provider with no transaction held. `finishIntelligenceJob` checks the lease token, saves the result and commits a revision. [Migration](../apps/api/prisma/migrations/20261226060000_intelligence/migration.sql), [worker jobs](../apps/api/src/ai/jobs.ts). |
| Editorial rendering | `planCommentary` asks the model for an emphasis and renders the line from ball data. `planSummary` validates exactly three distinct evidence IDs before rendering their verified sentences. Fallback carries a separate source and can upgrade later in the standard profile. [Editorial rules](../apps/api/src/ai/editorial.ts). |
| Ask the Match | `readAnswerSnapshot` pins the fixture roster, innings projections and over totals in repeatable read. `answerMatch` maps the question to an allowlisted intent and constructs the answer from those facts. Model output has no fields for free-form text or numbers. [Answers](../apps/api/src/ai/answer.ts), [HTTP routes](../apps/api/src/ai/router.ts). |
| Browser and notifications | `MatchIntelligence` keeps the latest result per source ball and identifies scorecard fallback. The gateway reads intelligence revision pages after a Redis notice or primary reconciliation. [Browser panel](../apps/web/app/match-intelligence.tsx), [gateway](../apps/api/src/realtime/gateway.ts). |

For delayed commentary, compare its lease and available time with the backlog log. The score outbox and intelligence queue have independent workers and locks. Check provider configuration, quotas and Redis reservation budgets if fallback persists. Direct provider probes require a separately approved allowance. When the score changes while the API classifies a question, verify the answer against the originally captured head. [Examples](ENGAGEMENT.md#verified-examples).

`claimCommentaryBatch` examines a bounded window of due rows and chooses one match with a full batch or an expired batching window. `SKIP LOCKED` and expiring tokens allow several workers to claim independent jobs. `processCommentaryBatch` reads the underlying deliveries together, releases database locks before calling AI, and fences each completion separately. `planCommentaryBatch` maps validated choices by sequence and treats duplicates as invalid. A PostgreSQL revision is allocated only for a committed generated result or a first fallback, so retries do not repeatedly announce the same fallback. [Worker jobs](../apps/api/src/ai/jobs.ts), [editorial grounding](../apps/api/src/ai/editorial.ts).

In the standard profile the worker reserves each provider attempt in Redis with that provider's minute and day caps. On HTTP 429 it extends a shared cooldown and can route the batch to an opted-in secondary provider. Metrics use one PostgreSQL hour per provider, model and task, with counters for responses that lack metering or price. Compare these estimates to the vendor's bill. Provider calls and metering run outside the delivery transaction. [Admission](../apps/api/src/ai/admission.ts), [usage persistence](../apps/api/src/ai/usage.ts), [operations](OPERATIONS.md#ai-quotas-and-recovery).

### Groq Free request path (local 13H-A)

The zero-cost overlay pins Groq to `openai/gpt-oss-20b` when a provider is configured. Each gateway and the worker apply the same limits to one Redis ledger. `guardFreeGroqProvider` maps the structured request to a workload, then reserves an attempt and a conservative token estimate based on the request's UTF-8 bytes, framing and completion cap. `createFreeGroqAdmission` uses Redis server time and an atomic Lua check for the rolling 60-second and 24-hour windows. Before dispatch, `WAITAOF` must acknowledge the reservation on the same dedicated quota connection. That wait stays off the scoring and replay connections. [Guard and ledger](../apps/api/src/ai/free-groq.ts), [Redis client](../apps/api/src/platform/redis.ts), [environment validation](../apps/api/src/platform/env.ts).

The default application ceilings are 8 requests and 7,200 tokens per minute, and 90 requests and 180,000 tokens per day. Chat, Ask, commentary and innings summaries have separate daily request and token pools. Commentary and summaries are paced, and their reservations leave minute capacity for interactive requests. Once Groq reports token usage, the ledger reconciles the daily charge. The minute window retains the larger of reserved and reported tokens. Unmetered attempts retain their original reserve. A provider 429 extends the shared cooldown. Guarded attempts use the existing hourly PostgreSQL usage table for all four workloads. The provider's organization limits still apply to any use outside the app. [Quota and fallback tests](../apps/api/test/free-ai.integration.test.ts), [usage persistence](../apps/api/src/ai/usage.ts).

The worker skips a provider call for a commentary batch containing a delivery more than two minutes old, or for a summary more than 15 minutes after its source delivery. It still renders and stores factual results. If a fresh job produces fallback, the Free worker completes it on that pass and preserves the `fallback` source. This prevents completed fallback from becoming a new retry queue. Jobs whose leases expire before a result is saved remain recoverable. Existing fallback rows and generated results remain readable. Ask uses the deterministic resolver when the model is unavailable, and chat withholds a message unless it has a valid approving verdict. [Claim, freshness and completion](../apps/api/src/ai/jobs.ts), [engagement contract](API_CONTRACT.md).

If Groq calls stop, check that the API and worker use the same Redis endpoint, prefix and validated caps. Check Redis persistence with `INFO persistence`, the quota connection's readiness, shared cooldown and hourly usage. A missing AOF acknowledgment denies dispatch. If only commentary is delayed, compare the oldest due time and counts in the worker's bounded backlog log with a sample of fresh job leases. The Free profile excludes already rendered fallback from those counts. Preserve the Redis volume on restart and inspect quotas without clearing the ledger or running a standalone probe against the production key. [Reduced deployment configuration](../infrastructure/compose.zero-cost.yaml).

### M7 frontend modules

| Module | Responsibility and entry points |
| --- | --- |
| Navigation and theme | The application shell owns the query cache, keyboard skip link, account navigation and dark/light switch. Only the theme preference persists locally. [Site shell](../apps/web/app/site-shell.tsx). |
| Match workspace | The per-match route layout holds one socket across the Overview, Scorecard, Predictions, Leaderboard, Fan chat and Ask views. The layout mounts the score and navigation before the chosen panel. Discovery uses the actual match list and local name filtering. [Workspace](../apps/web/app/match-scoreboard.tsx), [discovery](../apps/web/app/matches/page.tsx). |
| Score and history | `useMatchStream` applies contiguous deliveries and separates connection status from score freshness. A socket opening does not mark the old score live. `useInningsDeliveries` seeks from the innings start, merges HTTP and socket deliveries by sequence, and caps visible state at the applied score. [Stream hook](../apps/web/app/use-match-stream.ts), [history](../apps/web/app/ball-history.ts). |
| Scorecard and over chart | The selected innings comes from its last committed delivery snapshot. The chart adds all team runs in each over, including wides and no-balls, and displays totals after the selected innings' delivery range is complete. Its tab list supports arrow, Home and End navigation. [Scorecard](../apps/web/app/scorecard-detail.tsx). |
| Reading position | `useFeedReading` anchors the visible feed while reading older entries. A new-item control resumes newest-first following, and deduplication by delivery or chat sequence preserves ordering. Intelligence revisions can update an existing commentary row. [Feed hook](../apps/web/app/feed-reading.ts), [timeline](../apps/web/app/match-intelligence.tsx), [chat](../apps/web/app/fan-chat.tsx). |
| Profile and admin | Account displays the retained session and the authenticated prediction history supported by the API. Admin verifies the current PostgreSQL role via `/api/auth/me` before showing controls. The existing simulator route still verifies authorization and decides if a delivery is due. [Profile](../apps/web/app/account/page.tsx), [admin](../apps/web/app/admin/page.tsx). |

The broadcast banner uses the local [stadium WebP](../apps/web/public/match/under-lights.webp). It was generated with the built-in image tool from this prompt.

> Wide photorealistic editorial sports photograph for a fictional T20 cricket match-centre banner. A floodlit cricket oval at blue hour, viewed low from beside the boundary. Silvery-white broadcast floodlights and grandstand silhouettes are concentrated on the right side, with the strip and short green turf visible on the lower right. Left half quiet and very dark with unobtrusive grass and stands, designed to support bright overlaid score text. Unbranded credible cricket stadium details, cinematic documentary exposure, deep charcoal and desaturated emerald, subtle fine photographic grain. Wide landscape, no dramatic gradients, no visible text or letters, no signage, no team logos, no watermark, no UI, no legible faces.

### Push, offline and voice modules

| Source | Responsibility |
| --- | --- |
| [Push router](../apps/api/src/push/router.ts) | Scopes browser preferences to the authenticated user and match. The `PUT` transaction locks the owner row to enforce the device cap for concurrent opt-ins. |
| [Push worker](../apps/api/src/push/worker.ts) | `expandWicket` inserts unique attempts and saves a batch cursor. `claimPush` fences a lease. `deliverClaim` checks current preferences, sends outside the lease transaction, and records or retries the result. |
| [Wicket trigger](../apps/api/prisma/migrations/20261226100000_wicket_push/migration.sql) | Writes one notification event identity for a wicket in the scoring transaction. Attempts and subscriptions have independent lifetimes. |
| [Wicket alert controls](../apps/web/app/wicket-alerts.tsx) | Requests permission in the click handler and joins the native PushManager subscription to the account's preference. Unsubscribe removes the server record and browser registration's push subscription. |
| [Service worker](../apps/web/public/sw.js) and [offline score storage](../apps/web/app/public-score-cache.ts) | Serve the public offline shell, deduplicate notification display and navigate to the match on click. Persist applied public snapshots and resume from the corresponding ball. |
| [Voice controls](../apps/web/app/voice-question.tsx) | Manage the browser's recognition and playback lifecycle. Return editable question text to [Ask](../apps/web/app/match-intelligence.tsx). |

### Planned domain modules

| Module | Responsibility | Planned operations |
| --- | --- | --- |
| Web match centre | Render mobile scorecard and engagement flows with TanStack Query server state and Zustand connection and UI state. | Load the initial scorecard, apply ordered live updates, resume from the last applied cursor, and surface pending, stale or failed views. |
| Express API and WebSocket gateway | Enforce transport contracts, validate inputs and authorize each protected action or subscription. | Resolve the authenticated identity, read a consistent snapshot, register a subscription, replay missed events and hand off to live updates. |

## Request and event flows

### Foundation liveness, readiness and queue probe

- `GET /api/health` returns HTTP 200 with `{"status":"ok"}` to show the API process responds. It runs independently of dependency health. The web status checks this route through its bridge and labels the result as API reachability.
- `GET /api/readiness` calls a PostgreSQL `SELECT 1` and Redis `PING` in parallel. Overlapping requests share the current checks, and each dependency receives a two-second response deadline. If both checks succeed, return HTTP 200 with both dependency states. A failed or timed-out check returns 503 and identifies the unavailable dependency. Shutdown returns 503 while the listener remains available. This checks dependency access. Consult migration and seed status separately.
- The BullMQ producer enables two attempts, exponential backoff beginning at 500 ms, and bounded retention by age and count. API and producer Redis connections use a 2-second command timeout and one retry per request. Worker connections permit ongoing retry while Redis reconnects. The probe validates its payload and completes through Redis. It leaves match state untouched.

### Fixture to scorecard

1. Automatic and admin requests call `advanceMatch`. Inside the transaction, it locks `matches` with `FOR UPDATE` and reads `clock_timestamp()`. Callers waiting for the same slot see the next due time after the winner commits and return without writing.
2. The reducer uses the committed innings projection and candidate outcome. Wide and no-ball attempts leave the legal count unchanged. Strike changes on odd completed runs and when a legal sixth ball ends the over. The innings state records partnership boundaries and the match result.
3. The transaction writes the innings and over projections, durable adjudicated delivery and event snapshot, the associated outbox pointer, and the next due time. All are rolled back if any write fails. Following a crash, the next writer reads the persisted due time and resumes a single overdue attempt before returning to regular cadence.
4. The browser bootstraps with the current HTTP scoreboard and follows WebSocket deliveries. The HTTP history route captures the committed head and streams 128-row batches in sequence without a public result limit. An interrupted history response can retry from its last applied cursor.

The scoring reducer tracks the event cursor, delivery attempt and legal ball count separately. This keeps replay ordering independent of how an over counts deliveries. Verify edge cases against the applicable competition rules and compare a rebuilt scorecard with the transactional projection.

For a demo rollover, trace the stable match aggregate and `demo` public ID to the new `match_cycles` record and distinct innings records. The score cursor continues even when inning and over ordinals restart. Walk through a wide, no-ball, end-of-over strike swap and chase-ending extra using the [worked cricket examples](CRICKET_RULES.md#worked-examples). Match each transition to transaction and uniqueness constraints in the [data model](DATA_MODEL.md).

### WebSocket recovery

A snapshot pairs the scorecard with the cursor from the same database view. `join` registers the session before sampling the PostgreSQL replay head. During replay a higher confirmed head is retained as one integer, so the writer can read the contiguous suffix even when live notices are reordered. A single writer owns both paths. Each gateway also reconciles its active room heads every 350 ms so a missed final Redis notice is recovered. A slow reader is closed so it can resume from the most recent applied sequence on a healthy replica. Follow the same transaction and complete-message receipt in the load harness to explain the latency bracket. [Real-time acceptance](REALTIME.md#acceptance-verification).

### Prediction submission and settlement

`recordPredictionBoundary` opens the upcoming over without delaying a ball. At its first attempted delivery the simulator updates the same window row that `submitPrediction` locks with `FOR SHARE`. The row lock orders the race, and the unique `(window_id, user_id)` key decides duplicate submissions. Without a header, the server combines the numeric coordinates with the current fixture. Once its persisted `ended_at` is set, first-innings over one resolves to the next fixture's opener. The first delivery of that fixture locks the opener in the same transaction that advances the cycle. The post-lock scope and status checks reject stale or closed windows. Optional `If-Match` pins the UUID presented to the browser. [Simulator integration](../apps/api/src/predictions/windows.ts), [HTTP service](../apps/api/src/predictions/service.ts).

`readPredictionWindows` returns open windows from the current and next fixture and, for a signed-in user, up to ten of their latest accepted picks for this match from the preceding fixture onward. Each pick carries its window and settled points when available. `readLeaderboard` ranks scored predictions in the current fixture only. [Prediction routes](../apps/api/src/predictions/router.ts).

`settleNextPredictionWindow` claims terminal work with `FOR UPDATE SKIP LOCKED`. It reads the frozen team total, inserts point awards in one statement and marks the window final. A separate revision row serializes public notification order in the same transaction. The relay publishes a Redis hint after commit. Gateways can recover the persisted notification even if Redis misses it. `readLeaderboard` aggregates only the current fixture's settled points with competition ranks. The browser uses revisions to refetch the current predictions and standings. [Settler](../apps/api/src/predictions/settlement.ts), [browser](../apps/web/app/prediction-panel.tsx).

If a submission is rejected, check the window UUID and `prediction_windows.status` before retrying. A `ready` or `cancel_pending` backlog means the relay's settlement loop has work to process. Compare `predictions`, `prediction_settlements` and `prediction_updates` for a specific window when investigating a missing rank. The public leaderboard resets at cycle rollover while the previous cycle stays in the database.

### Grounded AI and private moderation

Background jobs bind to a committed delivery, innings or match snapshot. They retrieve the necessary structured facts, apply provider deadlines and cost controls, and validate proposed evidence before presenting output. Statistics and cricket outcomes are rendered from verified facts. Commentary and Q&A communicate unavailable or insufficient evidence accurately. Moderation keeps pending and rejected messages private across history, replay and live delivery. AI delays, quota exhaustion and provider outages leave simulation and scoring operational.

## Significant decisions and trade-offs

| Decision | What to understand |
| --- | --- |
| Durable event log and transactional projection | A single commit supports fast reads and ordered recovery. Projection reconciliation tests provide evidence that the two representations agree. |
| Redis fan-out with PostgreSQL replay | Redis reduces live delivery latency. Durable replay and reconciliation add database work and keep clients recoverable after notification loss. |
| Server-side prediction coordination | Serializing eligibility at the over boundary makes acceptance consistent and can increase lock contention near the cutoff. |
| Separate provider work | Queue limits, deadlines, retry controls and spend monitoring protect scoring and keep downstream failure visible. Evidence validation limits which generated claims can be published. |
| Always-on remote hosting | An unattended simulator and stable WebSocket service require externally hosted processes with automatic restart and durable database storage across releases. This introduces hosting, monitoring, and provider costs to track through the evaluation period. |
| Server trust boundaries | Validate and authorize on every protected HTTP or WebSocket path. Keep provider credentials and session secrets server-side, redact logs and use safe examples for public configuration. Session transport and cross-origin policy follow the confirmed contract. |

See the [architecture](../ARCHITECTURE.md), [design decisions](DECISIONS.md) and [API contract](API_CONTRACT.md).

For interview preparation, explain why the application uses a primary replay head instead of Redis delivery order, how one over can accept independent users under shared locks, how the relay survives a crash between publication and acknowledgment, and why a slow or failing provider cannot affect simulation. Use the implementation's eventual source locations and measured results to support these explanations.

## Failure scenarios and debugging

### Foundation diagnostics

| Symptom | Diagnostic sequence |
| --- | --- |
| API or worker fails at startup | Inspect the service log for the rejected environment key names. Check the local `.env` location or the injected production settings. For an API bind failure, inspect the reported error code and configured host and port. |
| Health is 200 and readiness is 503 | Read the `dependencies` fields on the API readiness response. Verify the named service addresses and availability. If readiness succeeds but fixture reads fail, inspect migration status, the database target and seed logs. In Compose, check `docker compose -f infrastructure/compose.yaml logs db-init api` to distinguish initialization from API startup. |
| Web says API unavailable | Check the API liveness route directly, then the web response to `/api/health`. Verify `API_ORIGIN` is a reachable HTTP or HTTPS origin for the web process. Use the status card's retry action after correcting reachability. |
| A BullMQ probe stays queued | Compare producer and worker Redis target, queue name and prefix. Check the worker's ready/error/failed messages and use the probe job ID to trace it. An unsupported job name or invalid UUID payload fails in the processor. |
| Seed fails or unexpectedly changes fixture scope | Check that generation and migration target the configured PostgreSQL service. Inspect the `demo` row, cycle ordinal, existing roster snapshots and the event counter. A normal reseed preserves initialized state. Use the isolated [seed integration test](../apps/api/test/seed.integration.test.ts) to reproduce concurrent seed attempts. |

### Authentication diagnostics

| Symptom | Diagnostic sequence |
| --- | --- |
| Login returns 503 | Check API readiness and the web's `API_ORIGIN`. If the response has `X-Request-Id`, use it to find the upstream status and infrastructure errors in the API logs. |
| Login or signup returns 429 | Read `Retry-After`. Check the shared Redis configuration and whether the ingress routes users through a common source address. |
| A protected request returns 401 or 403 | For 401, check token expiry and signing-key consistency across replicas. For 403, check the user's stored role in the target database. Keep tokens out of logs and support messages. |

### Simulation diagnostics

| Symptom | Diagnostic sequence |
| --- | --- |
| Live score stops changing | Compare successive `GET /api/matches` responses and the timestamps of the latest balls. Check simulator logs, PostgreSQL connectivity, migration status, the demo cycle and `matches.next_delivery_at`. Verify the simulator process is supervised separately from the API. |
| Manual simulation returns `ball:null` | Compare `nextDeliveryAt` with the database clock. Another caller may already have advanced that slot. If no time is scheduled, verify the fixture was seeded. |
| Score totals disagree with delivery history | Query deliveries by innings and order by attempt, start with the snapshotted lineup, and fold the canonical outcomes through `applyDelivery`. Compare this to `innings.state` and the over totals. The [simulation integration suite](../apps/api/test/simulation.integration.test.ts) demonstrates the reconciliation. |

### Real-time diagnostics

| Symptom | Diagnostic sequence |
| --- | --- |
| Socket upgrade fails | Check `/ws` routing, the single `matchId` and `since` values, the configured public origin and ingress upgrade headers. The HTTP snapshot's latest sequence is a starting cursor. |
| Score streams fall back to periodic delivery | Confirm the relay runs and compare outbox creation and publication times. An unclaimed row points toward startup, connectivity or claim progress. A leased row calls for inspecting publication and acknowledgment. PostgreSQL reconciliation can keep the stream moving while publication is unavailable. Redis command success records that Redis accepted the notice. Client sequence evidence comes from the WebSocket. [Redis Pub/Sub delivery semantics](https://redis.io/docs/latest/develop/pubsub/#delivery-semantics) |
| Reconnect loops or scores lag | Inspect close codes. For 1013, check socket buffering, gateway resource pressure and the shared replay budget. For 1011, check primary availability and committed sequence continuity. Reconnect from the last applied cursor to reproduce the issue. |

### Planned domain diagnostics

Use fixture, event cursor, prediction window or job identifiers to correlate evidence without recording secrets or private content. The steps below describe what to inspect once the corresponding diagnostics exist.

| Symptom | Diagnostic sequence |
| --- | --- |
| Simulation stalls without viewers or after a restart | Check scheduler health, the next due fixture, the last committed delivery and database connectivity. Verify that the worker starts with the service and reuses the persisted position. Confirm autonomous progress from an external observer. |
| Scorecard skips, repeats or appears stale | Compare the client's last applied cursor with the gateway replay boundary and database high-water mark. Inspect relay progress, Redis subscriber reconnects and buffer limits. Confirm that scorecard state converges after replay. |
| A boundary prediction is rejected or a leaderboard entry repeats | Compare the window ID, its first attempted delivery and `locked_at`. Check uniqueness, finalization and the committed revision. |
| Chat returns 503 | For `CHAT_ADMISSION_UNAVAILABLE`, check Redis connectivity on all replicas. For `CHAT_MODERATION_UNAVAILABLE`, check provider selection, private key presence, structured-output support, logs for timeout or saturation, and quota. Use the request ID to correlate HTTP and service logs without copying message contents. Confirm that GET history and score updates still work. |
| Chat reaches HTTP but misses WebSockets | Compare the room chat head and approved row sequences with the client's `chatSince`. Check the chat channel prefix on each replica and inspect gateway reconciliation. A dropped Redis notice should still be repaired from the primary. |
| Commentary stalls | Inspect durable job state, queue depth, evidence validation and provider errors. Check quotas, configured cost limits and bounded retries. |
| A release breaks live connections or appears to lose data | Check external HTTPS and WebSocket access, restarts and migration status. Compare database identity and pre-release records against the deployed service. Use the documented recovery or rollback path after it exists. |
| A private value appears in output | Isolate the affected path. Review secret injection, response and log redaction, and public repository checks. Rotate any credential that was exposed and verify the corrected path before release. |

### Push, offline and voice diagnostics

| Symptom | Diagnostic sequence |
| --- | --- |
| A device cannot enable alerts | Check HTTPS or loopback, browser permission, an active service worker, and the API's `publicKey` field for the device. Confirm the API and worker use the same VAPID pair. On iOS/iPadOS, check that the app was added and launched from the Home Screen. |
| A wicket has no alert | Match the delivery sequence with `push_wickets` and `push_attempts`. Compare subscription activation time with wicket creation and check the worker's outcome, attempt count and sanitized status code. HTTP 2xx from a provider means acceptance. Use the actual device to verify display. |
| An offline scorecard is empty or fails to resume | Visit the match online and inspect the `krikbuzz-offline-v1` asset cache and `krikbuzz:public-scores:v1` entry. Compare the displayed cursor with the first new socket `since` and confirm ordered convergence to the HTTP head. |
| Speech input is missing, denied or times out | Check speech recognition availability, browser microphone settings and the operating-system permission. Test typed input through the same Ask route to isolate browser recognition from the API. |

### Audit changes and verification entry points

| Module | Responsibility and diagnostic |
| --- | --- |
| [HTTP history](../apps/api/src/matches/router.ts) | Reserves an admission slot before database work and releases it in `finally`. It pins the committed head and streams all pages with backpressure. HTTP 503 `HISTORY_BUSY` carries `Retry-After` when all 32 local slots are busy. |
| [Real-time pages](../apps/api/src/realtime/pages.ts) | Coalesces matching database reads and encodes an immutable UTF-8 buffer once per cached frame. The session must pass `{binary:false}` to `ws` so external consumers still receive JSON text. Compare `seq` and the text opcode in the direct contract integration test. |
| [Prediction reads](../apps/api/src/predictions/service.ts) | Reads open windows and the caller's bounded recent picks in one repeatable-read transaction. The two queries use a single physical connection in sequence. |
| [Moderation service](../apps/api/src/chat/moderation.ts) | Enforces the request deadline across the shared budget reservation and the provider call. A provider call only starts after a successful reservation. A rate-limited provider path leaves no public message. |
| [Load harness](../apps/api/test-support/realtime-load.ts) | Measures the writer and WS receipts with one monotonic clock. Optional process telemetry and the separate reconnect exercise give resource and recovery evidence without changing production behavior. |

## Source and verification references

### Production operation

The [production Compose file](../infrastructure/compose.production.yaml) runs both API replicas from the same non-root image and shares the database and Redis addresses. The Next.js standalone image includes public assets and the service worker. The separate tools image includes Prisma and the release verifier. Use `compose ps --all` to distinguish the expected one-shot `db-init` exit from an API or worker failure. If edge health and full readiness disagree, check Redis and confirm new WSS clients still recover through PostgreSQL. `verify:release` records exact public-contract responses and same-host live-ball latency without access to private database data. Keep the measurement host on the same clock as PostgreSQL for its timing assertion. [Deployment runbook](DEPLOYMENT.md).

`provider-check` runs the real provider adapter against synthetic delivery, innings and question facts in the base profile. `readProviderEnvironment` validates the same model, key and timeout fields used by the API and worker. The one-shot container has only provider settings and cannot join the private data network. The local 13H-A overlay clears its provider credentials because this diagnostic bypasses runtime admission. It exits `2` when the provider is unconfigured. Verifying live moderation and generated output under the Free budget requires separately approved checks through the guarded API and worker. [Provider smoke source](../apps/api/test-support/ai-smoke.ts), [environment parser](../apps/api/src/platform/env.ts).

Use the [implementation plan](IMPLEMENTATION_PLAN.md) to identify when each module lands and the [test matrix](TEST_MATRIX.md) to find its required evidence. The [progress log](PROGRESS.md) records completed work and verified outcomes.

The foundation has [Supertest route checks](../tests/unit/health.test.ts), [environment validation checks](../tests/unit/environment.test.ts), [PostgreSQL and Redis integration checks](../tests/integration/foundation.test.ts), [seed integration checks](../apps/api/test/seed.integration.test.ts) and [Playwright shell checks](../tests/e2e/foundation.spec.ts). The integration suite uses dedicated `TEST_DATABASE_URL` and `TEST_REDIS_URL` targets. Apply migrations to the designated test database before running the integration suite. Use the actual run results in progress when describing verification.

After each phase, add a repository-relative link to the real entry point or module, the important function or symbol, its relevant test and any applicable diagnostic command. Explain the transaction or invariant it enforces, how failures are handled and the trade-off behind significant changes. Update references when the code moves.

For technical interview preparation, walk through the actual code for a match delivery, a reconnect, a prediction at cutoff, and a provider outage. Practice explaining how to reproduce and diagnose each case using recorded evidence. Base the three-line submission description on verified work, keep proposed improvements separate from completed scope, and follow the competition's rules on AI assistance and project ownership.
