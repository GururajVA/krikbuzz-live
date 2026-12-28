# Krikbuzz Live code walkthrough

Start with one ball and follow it from the simulator to the scoreboard. Then follow one protected HTTP request and one AI request. These paths explain why a temporary infrastructure failure has different effects on the score, chat and commentary. Read the [developer guide](DEVELOPER_GUIDE.md) for background, and use the [API contract](API_CONTRACT.md) when checking exact request fields or status codes.

The paths below describe the repository. The submitted site runs API and worker revision `bd0264c`, simulator, relay and web revision `72818c3`, and one gateway. The repository also contains a two-gateway configuration and later operational tooling. Keep those distinctions when presenting a source file or a test. [Final evaluation](FINAL_EVALUATION.md) · [Production checkpoint](OPERATIONS.md#prompt-14b-operational-checkpoint).

## Code reading order

For each group, read the named function, identify what it receives and returns, and open a test before moving on. Start with the six steps in the presentation outline if time is limited.

### 1. Follow a public request

| File | Imports, important calls and data flow | Failure path and test to read |
| --- | --- | --- |
| [Shared entry point](../packages/shared/src/index.ts) and [match schemas](../packages/shared/src/match.ts) | `index.ts` imports Zod and exports the health, account and product schemas. `match.ts` defines `ballEventSchema`, `ballMessageSchema`, `matchFeedSchema`, limits and cricket helpers such as `formatOvers`. TypeScript types inferred from Zod keep browser and API signatures aligned. A Zod parser also checks values at runtime. | TypeScript alone cannot detect a malformed network payload. Read the tests of the actual wire shape and exact health body. [Contract integration](../apps/api/test/contract.integration.test.ts) · [Health unit checks](../tests/unit/health.test.ts). |
| [API process](../apps/api/src/server.ts), [Express application](../apps/api/src/app.ts) and [HTTP errors](../apps/api/src/http/errors.ts) | `server.ts` imports `node:http`, environment readers and dependency factories. It creates the Express application and attaches the WebSocket upgrade handler to the same HTTP server. `createApp` installs proxy settings, JSON limits and routers. `createErrorHandler` translates `ApiError` and known transport failures to the public envelope. | Liveness uses no dependency call. Readiness reports PostgreSQL and Redis, while score-readiness checks PostgreSQL for proxy routing. Errors are logged without returning internal details. [Contract integration](../apps/api/test/contract.integration.test.ts) · [Dependency integration](../tests/integration/foundation.test.ts). |
| [Root layout](../apps/web/app/layout.tsx), [site shell](../apps/web/app/site-shell.tsx) and [match route layout](../apps/web/app/matches/%5Bid%5D/layout.tsx) | The Next.js App Router supplies layouts and route parameters. `SiteShell` provides the client with TanStack Query and the shared UI. The match layout gives `MatchScoreboard` the match ID and socket origin. Selectors and route views avoid reconnecting the socket merely to change a scoreboard tab. | The score panel distinguishes loading, missing matches, stale data and an available last-known score. Read the real browser journey through match pages. [Experience browser checks](../tests/e2e/experience.spec.ts). |
| [API client](../apps/web/app/api-client.ts), [local match route bridge](../apps/web/app/api/matches/%5Bid%5D/%5Baction%5D/route.ts) and [scoreboard](../apps/web/app/match-scoreboard.tsx) | `requestApi` accepts a Zod schema, parses a successful response and turns an HTTP error into `ApiRequestError`. The Next bridge forwards bounded requests to the server-side API origin during local use. In production Caddy sends same-origin `/api/*` requests directly to Express. `MatchScoreboard` combines the queried match, `useMatchStream`, a cached public match and the active UI view. | An invalid response fails validation. A failed network request can use a usable cached public score. [Match browser tests](../tests/e2e/matches.spec.ts) · [Offline browser tests](../tests/e2e/bonus.spec.ts). |

### 2. Follow an account into a protected action

| File | Imports, important calls and data flow | Failure path and test to read |
| --- | --- | --- |
| [Auth form](../apps/web/app/auth/auth-form.tsx), [session store](../apps/web/app/auth/auth-session.tsx) and [admin page](../apps/web/app/admin/page.tsx) | `AuthForm` imports React form state, Next navigation and shared schemas. It submits to signup or login and puts the validated reply in Zustand via `useAuth`. `AuthSessionExpiry` clears expired state. The admin page verifies `/api/auth/me` and sends the Bearer token to the simulator action. | The form shows a bounded public error. A browser tab's in-memory session disappears on refresh. The Express role check still applies if a caller bypasses the UI. [Auth browser tests](../tests/e2e/auth.spec.ts) · [Experience browser checks](../tests/e2e/experience.spec.ts). |
| [Auth router](../apps/api/src/auth/router.ts) and [admission](../apps/api/src/auth/rate-limit.ts) | `createAuthRouter` imports Express, Zod wire schemas and account functions. Signup and login apply Redis quotas separately to the source IP and normalized email. The server signs a token only on a successful account operation. | Malformed input returns 400. Exhausted admission returns 429 with `Retry-After`. An unavailable admission store returns 503. [Auth integration](../apps/api/test/auth.integration.test.ts). |
| [Accounts](../apps/api/src/auth/accounts.ts), [Bearer middleware](../apps/api/src/auth/middleware.ts) and [one-shot admin provisioner](../apps/api/prisma/admin.ts) | `createAccounts` uses bcrypt and Prisma. `signup` fixes the role to `fan`, `login` compares a submitted password to a hash, and `publicUserFields` excludes the digest. `signAccessToken` uses HS256 with a one-hour expiration. `authenticate` validates the issuer, audience and subject, then reads the current account in PostgreSQL. `requireRole` checks that row's role. The provisioner hashes a private input and inserts an admin account using the same schema. | Duplicate signup yields 409. Wrong passwords and unknown users share the same 401 and comparison path. Invalid or expired tokens return 401. A current fan at `/simulate` receives 403. The provisioner refuses to promote an existing fan with the same email. [Auth integration](../apps/api/test/auth.integration.test.ts) · [Hosted admin verification](TEST_REPORT.md#prompt-14b-operational-verification). |

### 3. Follow a delivery through PostgreSQL

| File | Imports, important calls and data flow | Failure path and test to read |
| --- | --- | --- |
| [Schema](../apps/api/prisma/schema.prisma), [database factory](../apps/api/src/platform/database.ts) and [fixture seed](../apps/api/prisma/demo-fixture.ts) | Prisma models cover users, matches, cycles, innings, deliveries, over state, outbox and feature state. `createDatabase` builds the PostgreSQL-backed Prisma client. The seed initializes `demo` and its roster. Read the unique match/sequence key on `Delivery` along with the relations back to the innings and cycle. | The seed is safe to run again. Re-running it on existing match data should preserve the score and sequence. [Seed integration](../apps/api/test/seed.integration.test.ts) · [Data model](DATA_MODEL.md). |
| [Simulator entry](../apps/api/src/simulator.ts), [generator](../apps/api/src/matches/generator.ts) and [scoring](../apps/api/src/matches/scoring.ts) | The simulator imports the database and `advanceMatch` and runs without an HTTP visitor. `generateDelivery` hashes the cycle seed, innings number and attempt ordinal for repeatable simulated randomness. `applyDelivery` adjudicates the candidate and creates new cricket state. `inningsCard` presents that state and `matchResult` decides the final chase outcome. | Wides and no-balls count as attempts and can move the score without increasing legal deliveries. A failed transaction leaves the same persisted attempt state available for a later try. [Scoring units](../apps/api/test/scoring.unit.test.ts) · [Simulation integration](../apps/api/test/simulation.integration.test.ts). |
| [Simulation transaction](../apps/api/src/matches/simulation.ts), [HTTP match routes](../apps/api/src/matches/router.ts) and [history page reader](../apps/api/src/matches/history.ts) | `advanceMatch` imports scoring, generation, Prisma and `recordPredictionBoundary`. It locks the match row, checks the due time, updates fixture and innings state, writes the event and outbox, then advances `currentEventSeq`. The admin action uses the same function. `readDeliveryPage` supports ordered, bounded keyset reads over stored events. | A second contender sees the next due time and returns idle. The integration tests force a failure before commit and assert that both the ball and cursor roll back. The history route can refuse an overloaded pool with `HISTORY_BUSY` and the client can retry from its last applied cursor. [Simulation integration](../apps/api/test/simulation.integration.test.ts) · [Contract integration](../apps/api/test/contract.integration.test.ts). |

### 4. Follow a committed event to a spectator

| File | Imports, important calls and data flow | Failure path and test to read |
| --- | --- | --- |
| [Relay entry](../apps/api/src/relay.ts) and [publication](../apps/api/src/realtime/publication.ts) | The relay starts independent loops for score outbox publication and prediction settlement. `publishPending` uses a Prisma claim with `SKIP LOCKED`, a lease token and short expiry, then an ioredis pipeline. It acknowledges claimed rows in PostgreSQL after Redis replies. | If publication fails, the lease can expire and another relay can retry. A stale acknowledgment cannot finalize another claim because it must match the lease token. Repeated notices are harmless. [Relay integration](../apps/api/test/realtime.integration.test.ts). |
| [Gateway](../apps/api/src/realtime/gateway.ts), [page readers](../apps/api/src/realtime/pages.ts) and [socket session](../apps/api/src/realtime/session.ts) | `attachScoreGateway` imports `ws`, shared query schemas, channel helpers and the Postgres-backed page readers. Room heads are monotonic high-water marks. `createScoreSession` pumps bytes in order through replay and live targets. Page readers serialize validated events and reuse a bounded cache for identical in-flight reads. | Reconciliation catches a missing Redis notice. The heartbeat and buffer limits close stale or slow sockets. An ahead-of-head cursor fails. Tests exercise replay with commits during handoff, Redis interruption, recovery on a restarted gateway and slow readers. [Realtime integration](../apps/api/test/realtime.integration.test.ts). |
| [Browser stream hook](../apps/web/app/use-match-stream.ts), [score hero](../apps/web/app/score-hero.tsx) and [detailed scorecard](../apps/web/app/scorecard-detail.tsx) | The hook imports React, Zustand and shared schemas. It starts from the loaded score snapshot, applies ordered ball frames and exposes separate state for chat, intelligence and prediction frames. The score components render the current delivery and scorecard. The details view can fetch innings history. | The hook ignores repeats and closes on a gap for replay. A quiet or disconnected socket changes the status without erasing the last applied score. [Match browser checks](../tests/e2e/matches.spec.ts) · [Experience browser checks](../tests/e2e/experience.spec.ts). |

### 5. Read the feature transactions

| File | Imports, important calls and data flow | Failure path and test to read |
| --- | --- | --- |
| [Prediction route](../apps/api/src/predictions/router.ts), [prediction service](../apps/api/src/predictions/service.ts) and [window boundaries](../apps/api/src/predictions/windows.ts) | The router composes Bearer handling, role checks and shared Zod input. `submitPrediction` imports Prisma SQL and takes a shared lock on the target window while it revalidates fixture scope and writes one pick. `recordPredictionBoundary` changes windows as part of the simulator transaction. `readPredictionWindows` and `readLeaderboard` return views of committed rows. | A cancelled or explicitly stale window, already-started over or duplicate pick fails. The server handles rolling fixtures instead of trusting a browser's time. [Prediction integration](../apps/api/test/predictions.integration.test.ts). |
| [Prediction settlement](../apps/api/src/predictions/settlement.ts) and [prediction panel](../apps/web/app/prediction-panel.tsx) | `settleNextPredictionWindow` imports shared schemas and Prisma and claims a ready or cancel-pending window. It writes points once per pick, finalizes the window and allocates an auxiliary revision if affected picks exist. `usePredictionRefresh` refreshes queried windows and leaderboard from observed match changes. | An incomplete over is voided, and a stale client receives the fresh durable result on re-query. One over's outcome can never increment the ball cursor. [Prediction integration](../apps/api/test/predictions.integration.test.ts). |
| [Chat router](../apps/api/src/chat/router.ts), [Redis admission](../apps/api/src/chat/admission.ts), [moderation](../apps/api/src/chat/moderation.ts) and [chat store](../apps/api/src/chat/store.ts) | `createChatRouter` joins auth, attempt quotas, idempotency, moderation and persistence. `attemptChat` uses Redis across processes, while `createModerationService` bounds provider calls and validates the verdict. `appendApprovedChat` allocates a chat sequence under a database row lock only after approval. | Rejected text returns 422 without persistence. No valid provider decision returns 503. Concurrent retry protections combine the Redis lease with a database uniqueness constraint. [Chat unit tests](../apps/api/test/chat.unit.test.ts) · [Chat integration](../apps/api/test/chat.integration.test.ts). |

### 6. Read the AI boundary

| File | Imports, important calls and data flow | Failure path and test to read |
| --- | --- | --- |
| [Intelligence routes](../apps/api/src/ai/router.ts) and [Ask answer pipeline](../apps/api/src/ai/answer.ts) | The route imports shared schemas, optional Bearer authentication, Redis admission and `readAnswerSnapshot`. The latter reads a repeatable PostgreSQL transaction. `answerMatch` matches roster names, classifies the question, constrains an optional AI intent and formats an answer from that snapshot. | An unsafe request returns 400. An unsupported question is acknowledged without inventing a fact. A known intent can use deterministic facts if the model is unavailable, subject to HTTP admission. [Intelligence integration](../apps/api/test/intelligence.integration.test.ts). |
| [Delivery job trigger](../apps/api/prisma/migrations/20261226060000_intelligence/migration.sql), [worker process](../apps/api/src/worker.ts), [intelligence jobs](../apps/api/src/ai/jobs.ts) and [editorial rendering](../apps/api/src/ai/editorial.ts) | The trigger enqueues commentary for the delivery and summary work on an innings end. `worker.ts` imports the job runner, providers, quota guard and usage meter. `claimCommentaryBatch` uses a match-scoped transaction lock and leases. `planCommentaryBatch` and `planSummary` validate small model choices. `finishIntelligenceJob` validates the lease token and stores a revisioned update. | A crashed worker loses its lease eventually. Under Free mode, aged or blocked work receives factual output and completes. The general configuration can revisit eligible provisional fallback according to its retry rules. [Intelligence integration](../apps/api/test/intelligence.integration.test.ts) · [Free-mode integration](../apps/api/test/free-ai.integration.test.ts). |
| [Provider adapter](../apps/api/src/ai/provider.ts), [AI runtime](../apps/api/src/ai/runtime.ts), [Free Groq guard](../apps/api/src/ai/free-groq.ts) and [usage meter](../apps/api/src/ai/usage.ts) | The adapter turns a typed request into a provider-specific JSON request. `createAIRunner` bounds in-flight work and wait time. The guard wraps the verified Groq model and reserves request and estimated token capacity in Redis before network dispatch. `recordEditorialUsage` keeps hourly per-task measurements in PostgreSQL. | Invalid response, timeout, budget denial and provider throttling are different outcomes. Quota storage failure prevents dispatch. Tests use controlled provider responses for failures and pacing. [Provider unit tests](../apps/api/test/ai-provider.unit.test.ts) · [Free-mode integration](../apps/api/test/free-ai.integration.test.ts). |

### 7. Read device features and operations

| File | Imports, important calls and data flow | Failure path and test to read |
| --- | --- | --- |
| [Manifest](../apps/web/app/manifest.ts), [PWA registration](../apps/web/app/pwa.tsx), [public cache](../apps/web/app/public-score-cache.ts), [service worker](../apps/web/public/sw.js) and [offline renderer](../apps/web/public/offline.js) | Next.js serves the install metadata, and `PwaSupport` registers the worker when supported. The worker serves a fixed offline shell and handles push events. The browser caches validated public match data and the last score cursor. `offline.js` displays the saved score and its age. | Offline viewing requires a previous saved score. A saved snapshot is shown as last known and live replay resumes online. [Bonus browser checks](../tests/e2e/bonus.spec.ts). |
| [Voice control](../apps/web/app/voice-question.tsx), [push UI](../apps/web/app/wicket-alerts.tsx), [push routes](../apps/api/src/push/router.ts) and [push worker](../apps/api/src/push/worker.ts) | `useVoiceQuestion` uses browser recognition and passes editable text to Ask. `SpeakAnswer` uses browser synthesis where supported. Push UI uses the service worker, permission and subscription inputs. The authenticated API keeps account-bound preferences. The worker claims delivery attempts and `createPushSender` handles eligible endpoints. | Denied permission or missing browser support leaves typed Ask usable. Hosted wicket push requires configured VAPID, which is absent at the audited deployment. Physical-device delivery and audible speech remain unverified. [Push integration](../apps/api/test/push.integration.test.ts) · [Bonus browser checks](../tests/e2e/bonus.spec.ts). |
| [Dockerfile](../infrastructure/Dockerfile), [production Compose](../infrastructure/compose.production.yaml), [zero-cost overlay](../infrastructure/compose.zero-cost.yaml) and [Caddyfile](../infrastructure/production/Caddyfile) | Multi-stage image targets split web, backend and database tools. Compose starts separate simulator, relay, worker and transport services with persistent volumes. The overlay shapes cadence, gateway count and quota settings. Caddy terminates TLS and forwards `/api/*` and `/ws` to Express, and page paths to Next.js. | PostgreSQL-dependent score readiness keeps the proxy's score health distinct from Redis-dependent feature readiness. One public gateway provides no second gateway on that host. [Production rehearsal](TEST_REPORT.md#production-image-rehearsal) · [Deployment instructions](DEPLOYMENT.md). |
| [Backup helper](../infrastructure/production/backup.sh), [nightly wrapper](../infrastructure/production/nightly-backup.sh), [systemd timer](../infrastructure/production/krikbuzz-backup.timer), [external probe](../infrastructure/production/public-uptime.mjs) and [workflows](../.github/workflows/ci.yml) | The nightly wrapper calls `pg_dump`, verifies the checksum and reads the complete archive before promotion and retention. The public Node probe uses HTTPS and a native WebSocket to verify exact health and a fresh ball. CI builds, tests and rehearses isolated production images. The separate [monitor workflow](../.github/workflows/public-uptime.yml) runs the public probe on GitHub. | Backup rotation happens only after verification. A local disk snapshot still needs a separate recovery copy. Manual hosted probe and failure notification have evidence. Check the current progress before claiming scheduled alert delivery. [Backup regression](../tests/operations/nightly-backup.sh) · [Operations checkpoint](OPERATIONS.md#prompt-14b-operational-checkpoint). |

## End-to-end execution flows

### 1. A delivery reaches the browser

```mermaid
sequenceDiagram
    participant S as Simulator
    participant P as PostgreSQL
    participant R as Relay
    participant N as Redis
    participant G as WebSocket gateway
    participant B as Browser
    S->>P: Lock demo and check nextDeliveryAt
    Note over S,P: Generate and adjudicate one attempt
    S->>P: Commit score, seq, ball and outbox together
    R->>P: Claim unpublished outbox rows
    R->>N: Publish sequence notice
    N-->>G: Wake reconciliation
    R->>P: Acknowledge matching lease
    G->>P: Read committed head and delivery page
    G-->>B: Send validated ball frame
    B->>B: Apply contiguous seq and render score
```

`simulator.ts` calls `advanceMatch`. The row lock covers the due-slot decision and the write. `generateDelivery` chooses a candidate, and `applyDelivery` changes the score, wickets, strike, and legal-ball count where appropriate. The transaction records the prediction boundary, commits the full event, and reserves its outbox row. `publishPending` runs afterward. Redis sends an advisory sequence notice and the gateway rereads the committed head. Its PostgreSQL reconciliation also runs periodically, so the diagram's Redis notification is the fast path. The browser validates the frame and applies it in sequence through `useMatchStream`.

For example, at five legal balls in an over, a wide adds runs and the next match `seq` while holding the over at five legal balls. The next legal delivery can complete the over. `seq`, attempt and legal-ball position serve different purposes. Trace the inputs in [generator](../apps/api/src/matches/generator.ts) · [scoring](../apps/api/src/matches/scoring.ts) · [transaction](../apps/api/src/matches/simulation.ts) · [browser hook](../apps/web/app/use-match-stream.ts).

### 2. A fan signs up and logs in

```mermaid
sequenceDiagram
    participant B as AuthForm
    participant A as Express auth router
    participant R as Redis quotas
    participant P as PostgreSQL
    B->>A: POST /api/auth/signup
    A->>R: Check IP, validate body, then check normalized email
    A->>A: bcrypt hash password
    A->>P: Insert account with role fan
    A-->>B: HTTP 201 with token and public user
    B->>A: POST /api/auth/login
    A->>R: Check attempt quotas around validation
    A->>P: Find account by normalized email
    A->>A: bcrypt compare or dummy hash comparison
    A-->>B: HTTP 200 with token and public user on success
    B->>B: Set in-memory Zustand session
```

Both successful paths return `token` and `user`. `createAccounts` returns a public projection with no password digest, and the browser validates the body before setting the session. A duplicate races against a database unique constraint and is translated to 409. A login with an unknown email or wrong password gives the same 401. The quotas are before the expensive account operation. [Auth form](../apps/web/app/auth/auth-form.tsx) · [Router](../apps/api/src/auth/router.ts) · [Accounts](../apps/api/src/auth/accounts.ts) · [Integration](../apps/api/test/auth.integration.test.ts).

### 3. An administrator authenticates

```mermaid
sequenceDiagram
    participant O as Private one-shot operator command
    participant P as PostgreSQL
    participant B as Admin browser
    participant A as Express middleware
    O->>P: Provision role admin using a password hash
    B->>A: Sign in through normal login and receive token
    B->>A: GET /api/auth/me with Bearer token
    A->>A: Verify JWT signature, claims and expiry
    A->>P: Load current user role by subject
    A-->>B: Public user with current role
    B->>A: POST /api/matches/:id/simulate with token
    A->>P: Recheck the current role
    alt current role is admin
        A->>P: Attempt one due delivery through advanceMatch
    else current role is fan
        A-->>B: HTTP 403
    end
```

Authentication answers who is making the request. Authorization answers whether that current account can simulate. The JWT proves identity and has no trusted role claim. Signing up cannot provision an admin. The hosted proof used an unknown fixture so the admin got through the protected middleware to `MATCH_NOT_FOUND` without creating a manual ball in `demo`. Use the local integration test to demonstrate the due-delivery branch. [Provisioner](../apps/api/prisma/admin.ts) · [Middleware](../apps/api/src/auth/middleware.ts) · [Match route](../apps/api/src/matches/router.ts) · [Hosted verification](TEST_REPORT.md#prompt-14b-operational-verification).

### 4. A spectator disconnects and reconnects

```mermaid
sequenceDiagram
    participant B as Spectator browser
    participant G as Gateway room and session
    participant P as PostgreSQL
    B->>B: Retain last applied ball seq 120
    P->>P: Commit 121 to 124 while browser is away
    B->>G: Upgrade with matchId demo and since 120
    G->>G: Register session and wait for room subscription if available
    G->>P: Read committed head H at 124
    G->>P: Read ordered pages for 120 less than seq through H
    P->>P: Commit 125 during replay
    G-->>B: Send 121 through 124 in order
    G->>P: Refresh head after a notice or periodic reconciliation
    G-->>B: Send newly committed 125
    B->>B: Ignore repeats and apply the next contiguous seq
```

Reconnection uses the browser's last **applied** ball, so a connection that dies while sending still recovers. `join` registers the session before capturing `H`. `createScoreSession` drains the fixed history boundary with `replayThrough`, while its target can advance to a newer observed database head. The suffix is represented by a head value and reread from PostgreSQL. No unbounded RAM buffer of new events is needed. A cross-replica reconnect reads the same history. Chat and intelligence carry separate cursors and prediction messages use a revision. [Gateway](../apps/api/src/realtime/gateway.ts) · [Session](../apps/api/src/realtime/session.ts) · [Browser reconnection](../apps/web/app/use-match-stream.ts) · [Realtime integration](../apps/api/test/realtime.integration.test.ts).

### 5. A prediction is accepted, locked and settled

```mermaid
sequenceDiagram
    participant F as Fan
    participant A as Prediction API
    participant P as PostgreSQL
    participant S as Simulator
    participant R as Relay settlement loop
    participant G as Gateway and Redis notice path
    F->>A: POST innings, over and bucket
    A->>P: Resolve window and lock it FOR SHARE
    A->>P: Check current scope and insert unique pick
    A-->>F: HTTP 201 with points null
    S->>P: On first attempted ball, lock the current window
    S->>P: At completed over, commit runs and mark ready
    R->>P: Claim ready window FOR UPDATE SKIP LOCKED
    R->>P: Commit points, final state and any update revision
    R-->>G: Publish advisory prediction revision
    G->>P: Read committed prediction updates
    G-->>F: WebSocket revision prompts client refresh
    F->>A: Read current leaderboard and personal picks
```

The simulator and prediction writer use the same window row to resolve the acceptance race. The first **attempt**, even a wide or no-ball, closes the window. The mandatory body has only `innings`, `over` and `bucket`. The UI can additionally send the optional quoted `If-Match` ID to bind to the chosen window across fixture rollover. The database also prohibits duplicate picks for one user and window. When an over finishes at eight runs, a `6-10` pick earns 10 points and a `0-5` or `11+` pick earns 3. An over abandoned by an early innings end follows the cancellation path and is voided. The rank is calculated from settled picks for the current fixture. [Window rules](../apps/api/src/predictions/windows.ts) · [Service](../apps/api/src/predictions/service.ts) · [Settlement](../apps/api/src/predictions/settlement.ts) · [Prediction integration](../apps/api/test/predictions.integration.test.ts).

### 6. A chat message is moderated and broadcast

```mermaid
sequenceDiagram
    participant F as FanChat browser
    participant A as Chat route
    participant R as Redis admission
    participant M as Moderation provider
    participant P as PostgreSQL
    participant G as Gateway
    F->>A: POST text with Bearer and optional idempotency key
    A->>R: Enforce rolling user and match attempt quota
    A->>A: Validate text and check retry identity if supplied
    A->>M: Request bounded structured verdict
    alt approved
        A->>P: Allocate chat seq and insert approved row
        A->>R: Start asynchronous advisory publication if Redis is ready
        A-->>F: HTTP 201 with committed message
        R-->>G: Wake room reconciliation
        G->>P: Read committed chat rows
        G-->>F: Deliver approved chat frame
    else rejected by policy
        A-->>F: HTTP 422 and no stored message
    else provider unavailable or invalid
        A-->>F: HTTP 503 and no stored message
    end
```

Chat admits up to five attempts per user and match within ten seconds. Attempts include rejected text and retries. An optional UUID identifies a request rather than merely duplicating the text. An approved same-key retry can return the original message. The API's Redis lease prevents overlapping reviews, and the store's uniqueness check protects the committed result if Redis loses that lease. Moderation runs before opening the chat write transaction. Spectators receive only the public chat fields. [Router](../apps/api/src/chat/router.ts) · [Admission](../apps/api/src/chat/admission.ts) · [Moderation](../apps/api/src/chat/moderation.ts) · [Store](../apps/api/src/chat/store.ts) · [Chat integration](../apps/api/test/chat.integration.test.ts).

### 7. Ask the Match is grounded in committed data

```mermaid
sequenceDiagram
    participant B as AskMatch browser
    participant A as Intelligence router
    participant R as Redis admission
    participant P as PostgreSQL
    participant M as Model adapter
    B->>A: POST question
    A->>R: Apply user or IP admission
    A->>A: Validate question and reject unsafe requests
    A->>P: Read repeatable snapshot and check committed seq
    P-->>A: Fixture facts captured together
    opt eligible question and available provider budget
        A->>M: Request an allowed intent label
        M-->>A: Structured intent or failure
    end
    A->>A: Choose deterministic intent or accepted model label
    A->>A: Format answer from saved snapshot facts
    A-->>B: Exact JSON answer envelope
```

Try “What is the current score?” The snapshot captures the match head, rosters and the latest ball plus recorded overs for each innings in the current cycle. If another delivery commits during the question, the answer still uses the captured state. The model can help route cricket paraphrases. The server gives a recognized explicit intent precedence over a disagreeing plan. Unsupported future questions or missing facts receive a clear response. A known score question can still be answered without a model if the earlier HTTP admission step succeeds. [Snapshot and intent selection](../apps/api/src/ai/answer.ts) · [Ask route](../apps/api/src/ai/router.ts) · [Intelligence integration](../apps/api/test/intelligence.integration.test.ts).

### 8. A Groq commentary job runs asynchronously

```mermaid
sequenceDiagram
    participant S as Simulator transaction
    participant P as PostgreSQL job table
    participant W as Worker
    participant Q as Shared quota guard
    participant M as Groq
    participant G as Gateway
    S->>P: Insert delivery and enqueue via trigger
    P-->>S: Commit scoring without provider call
    W->>P: Claim due same-match batch with lease token
    W->>P: Read committed ball facts
    W->>Q: Reserve budget for commentary batch
    opt admitted and fresh batch
        Q->>M: Request structured editorial choices
        M-->>W: Choices or provider failure
    end
    W->>W: Validate choices and render against each ball
    W->>P: Fence lease and commit result with separate revision
    W-->>G: Publish advisory revision via Redis
    G->>P: Read intelligence revision for clients
```

`claimCommentaryBatch` can group up to the configured batch size, with a wait window and match-scoped claim protection. `planCommentaryBatch` validates per-delivery choices and renders text from facts. It can preserve valid choices and mark missing or invalid results as fallback. The job token and lease check prevent an old worker from writing after reclaim. On innings end, a summary job instead uses `planSummary` and provides three factual highlights. Both output kinds link to the source ball's sequence and obtain a separate intelligence revision. [Job trigger](../apps/api/prisma/migrations/20261226060000_intelligence/migration.sql) · [Job runner](../apps/api/src/ai/jobs.ts) · [Rendering](../apps/api/src/ai/editorial.ts) · [Provider adapter](../apps/api/src/ai/provider.ts).

### 9. The provider budget is exhausted

```mermaid
flowchart TD
    W[Chat, Ask, or editorial provider request] --> Q[Reserve rolling request and token budget in Redis]
    Q --> D{Limits and AOF confirmation pass}
    D -->|Yes| G[Dispatch Groq request]
    G --> M[Reconcile metered tokens]
    G -->|Provider 429| C[Set shared cooldown and report throttling]
    D -->|No| X[Return budget denial without provider dispatch]
    C --> F[Use feature-specific failure behavior]
    X --> F
    F --> A[Known Ask intent can use committed facts]
    F --> B[Chat cannot publish without moderation]
    F --> E[Editorial worker persists labeled fallback]
    S[Independent simulator transaction] --> P[Ball commits and WebSocket delivery continues]
```

`guardFreeGroqProvider` wraps the API and worker client. `createFreeGroqAdmission` atomically checks interactive and editorial pools, global limits and cooldown, then confirms Redis persistence using `WAITAOF` before allowing the vendor call. The deployed rate is 18 requests per rolling day across tasks. The workload allocations leave at most two commentary attempts, about 12 planned deliveries with a six-ball batch. Redis loss can also cause separate HTTP chat or Ask admission to return 503 earlier. Once provider exhaustion occurs, no later `generated` label is assigned to an ungenerated result. [Free guard](../apps/api/src/ai/free-groq.ts) · [Keyless outage tests](../apps/api/test/free-ai.integration.test.ts) · [Live limits](FINAL_EVALUATION.md#real-ai-and-free-plan-coverage).

### 10. PostgreSQL is backed up and restored

```mermaid
flowchart TD
    T[VM timer or controlled operator start] --> L[Acquire lock, check disk, record minimum demo seq]
    L --> D[Call backup helper for a consistent PostgreSQL dump]
    D --> V[Verify checksum and read full archive]
    V -->|Passed| P[Atomically publish staged archive and rotate successful jobs]
    V -->|Failed| S[Leave earlier verified archives in place]
    P --> E[Operator creates encrypted off-host copy]
    E --> R[Verify ciphertext, decrypt and restore in isolated PostgreSQL]
    R --> C[Compare constraints, contiguous seq and public event]
    C --> H{Restored prefix includes last publicly emitted seq}
    H -->|Behind| B[Keep affected stream closed until history is recovered]
    H -->|Matches required prefix| U[Eligible for separately authorized cutover review]
```

`nightly-backup.sh` runs at 02:15 UTC via systemd, after checking a lock and available disk. It records the pre-dump sequence as a lower bound because scoring can advance during the backup. `backup.sh` creates a custom-format PostgreSQL snapshot. The wrapper validates it before moving the staged directory into the seven-copy rotation. The manual Windows checkpoint was encrypted on the VM and verified and restored in an isolated PostgreSQL environment. The drill proved data through sequence 34882. It did not perform a production restore or establish recovery through later sequences. [Nightly wrapper](../infrastructure/production/nightly-backup.sh) · [Helper](../infrastructure/production/backup.sh) · [Regression](../tests/operations/nightly-backup.sh) · [Restore evidence](OPERATIONS.md#encrypted-windows-checkpoint).

## A 20-minute walkthrough in your own words

| Time | Open on screen | Explain or demonstrate without a script |
| --- | --- | --- |
| 0:00–2:00 | Match centre and the layout of `apps`, `packages`, `infrastructure` and `tests` | Show the score and name the engineering goals. Explain independently running simulation and why a reconnect should catch up. Identify which processes run on the submitted host. |
| 2:00–6:00 | `advanceMatch`, `applyDelivery` and the `Delivery` and `MatchEventOutbox` models | Follow one wide. Show the due check and `FOR UPDATE`, the legal-ball rule and the atomic write. Predict what a second simulator sees when it gets the match lock. |
| 6:00–10:00 | `publishPending`, gateway `join`, session `pump` and `useMatchStream` | Sketch `120 → 124 → 125` on paper. Identify the exclusive cursor and replay watermark. Explain why committed 125 can still arrive after Redis misses its notice. |
| 10:00–13:00 | `authenticate`, `requireRole`, `submitPrediction` and `recordPredictionBoundary` | Walk one private request from Bearer verification through a current database role to its feature lock. Show why simultaneous late submissions cannot change the result. |
| 13:00–17:00 | `readAnswerSnapshot`, `planCommentaryBatch`, `createModerationService` and `guardFreeGroqProvider` | Contrast a hanging provider's effect on an accepted score, known Ask question and pending chat message. Show where a model's decision ends and where server-rendered facts begin. |
| 17:00–20:00 | `Caddyfile`, `nightly-backup.sh` and the hosted measurements and restore evidence | Describe the single gateway, report the all-pair outcome from the bounded test, and say how far a verified restore can recover. Name one limitation you would verify before increasing traffic. |

Rehearse once with the diagrams, then close this document and rebuild the delivery and reconnection flows on paper. Narrate what changes in memory, what changes in PostgreSQL, and when an HTTP or socket response can leave. For a code claim, point to a function and one assertion. For a hosted claim, point to a dated evidence row and name its boundary. Use [the learning roadmap](LEARNING_ROADMAP.md) for timed exercises and [the interview preparation](INTERVIEW_PREPARATION.md) for follow-ups.
