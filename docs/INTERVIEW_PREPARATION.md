# Technical interview preparation

Practice explaining what the system does, where a decision happens, and how you know it works. For each question, close the explanation, answer aloud in 60 to 90 seconds, then open the source and explain one branch from memory. Treat the follow-ups as new scenarios. A useful answer names the input, which process owns the decision, what changes durably, and what a caller sees on failure.

Read the supplied brief for the public behavior and the latest operational checkpoint for the hosted evidence. Earlier reports are dated snapshots. Keep the public Git revision, deployed image revisions, automated tests, and observed production behavior separate when you give evidence. [Original requirements](REQUIREMENTS.md#original-problem-statement) · [API contract](API_CONTRACT.md) · [Final evaluation](FINAL_EVALUATION.md#prompt-14b-follow-up) · [Production verification](TEST_REPORT.md#prompt-14b-operational-verification).

## Beginner

### 1. What problem does Krikbuzz Live solve?

**What is assessed.** Product understanding and the ability to separate user features from the infrastructure that supports them.

**Explanation.** Krikbuzz Live is a live match centre for continuously simulated fictional T20 matches. A spectator can open a public scorecard or recover missed balls after disconnecting. A signed-in fan can submit an over prediction, follow standings, and use moderated chat. Match intelligence answers questions from recorded facts and adds commentary and innings highlights without blocking the score. The public alias `demo` survives fixture rollover while each actual fixture has a permanent internal identity. The simulator runs independently of website visits.

**Follow-ups.** Why did the brief require durable replay? Which actions require an account? What keeps running when the last spectator closes the page?

**Common misunderstanding.** Describe the score as simulated. The system has no external live cricket data feed. [Requirements](REQUIREMENTS.md) · [Match process](../apps/api/src/simulator.ts) · [Match routes](../apps/api/src/matches/router.ts).

### 2. How do Next.js, Express, TypeScript, and Zod work together?

**What is assessed.** The boundary between the browser, the server, and a shared API contract.

**Explanation.** Next.js implements the pages and interactive components. A browser starts with the HTTP match feed, then receives subsequent score updates through a native WebSocket. Express serves the domain API and mounts its routes beneath `/api`. The gateway handles the separate `/ws` upgrade. Local development can use same-origin Next.js route handlers that forward allowed operations. Caddy sends public production `/api/*` and `/ws` traffic directly to the API. TypeScript describes shapes to the compiler. Shared Zod schemas check network and input data at runtime.

**Follow-ups.** Why parse a network response even if the expected TypeScript type is known? What would break if the server renamed the `balls` property?

**Common misunderstanding.** A type assertion changes what the compiler assumes. It performs zero validation of a received JSON value. [Frontend client](../apps/web/app/api-client.ts) · [Local matches bridge](../apps/web/app/api/matches/route.ts) · [Express app](../apps/api/src/app.ts) · [Match schemas](../packages/shared/src/match.ts) · [Production routes](../infrastructure/production/Caddyfile).

### 3. Which data is in PostgreSQL, and why is Redis used?

**What is assessed.** Whether you can identify the source of truth for a feature and reason about a dependency outage.

**Explanation.** PostgreSQL owns users, deliveries, innings state, prediction rows, approved chat, and durable jobs. Prisma provides a typed interface to PostgreSQL, with tagged parameterized queries where row locks or more specialized SQL are needed. Redis Pub/Sub wakes gateways when updates may be available. Gateways read the committed facts from PostgreSQL. Redis also coordinates shared limits and short leases. The provider-budget ledger uses Redis append-only persistence and confirmation before dispatch. The repository has a separate BullMQ foundation health probe. Domain jobs such as commentary and wicket alerts use PostgreSQL.

**Follow-ups.** What does a late subscriber get from Pub/Sub alone? What can a gateway recover if PostgreSQL is healthy and Redis has restarted?

**Common misunderstanding.** Redis AOF durability applies to the quota ledger. It does not turn a Pub/Sub notification into replayable match history. [Prisma database adapter](../apps/api/src/platform/database.ts) · [Schema](../apps/api/prisma/schema.prisma) · [Gateway](../apps/api/src/realtime/gateway.ts) · [Groq ledger](../apps/api/src/ai/free-groq.ts) · [Foundation queue](../apps/api/src/platform/queue.ts).

### 4. How do delivery attempts, legal balls, overs, and runs differ?

**What is assessed.** Whether you can reproduce a score update and explain the simulator’s rules.

**Explanation.** Each attempt, including a wide or no-ball, gets a durable ball event and advances the public sequence. Only legal deliveries advance the over count. The generator derives the next proposed outcome from the fixture seed, innings number, and attempt number. The scoring function adjudicates that outcome against innings state. At 10 legal balls, the display is `1.4`. A wide adding one run changes the score and public sequence while leaving the display at `1.4`. The run rate is `6 × runs ÷ legal balls`. Before the first legal ball the rate is unavailable, even if an illegal delivery scored an extra.

**Follow-ups.** Why can one completed running run rotate strike while an automatic penalty does not? What happens to a free hit after another illegal delivery? How does a chase end?

**Common misunderstanding.** The digits after the dot count balls. Treating `1.4` as a decimal over gives the wrong run rate. [Generator](../apps/api/src/matches/generator.ts) · [Scoring](../apps/api/src/matches/scoring.ts) · [Scoring tests](../apps/api/test/scoring.unit.test.ts) · [Supported cricket rules](CRICKET_RULES.md).

### 5. How does fan authentication differ from administrator authorization?

**What is assessed.** Password handling, token validation, and server-side access control.

**Explanation.** Signup validates and normalizes inputs, hashes the password with bcrypt, and stores a fan. The response contains a token and selected public user fields. Login compares the password against the stored hash and uses the same failure response for a missing account or a wrong password. The signed one-hour JWT identifies the account. On a protected request, middleware verifies the signature, expiry, issuer, audience, and subject and reads the current account and role from PostgreSQL. The simulate route additionally requires the admin role. Administrators are created through a separate private provisioning program. Hosted verification showed that an authenticated admin reached match lookup for a deliberately nonexistent match, a fan received 403, and a guest received 401.

**Follow-ups.** Why can a change to a stored role take effect on the next protected request? What happens to the web session after a reload? What would individual token revocation add?

**Common misunderstanding.** Hiding the simulate button improves usability. Authorization still belongs to the API. The JWT is signed and its payload is readable. [Authentication routes](../apps/api/src/auth/router.ts) · [Account handling](../apps/api/src/auth/accounts.ts) · [Authorization middleware](../apps/api/src/auth/middleware.ts) · [Admin provisioner](../apps/api/prisma/admin.ts) · [Auth tests](../apps/api/test/auth.integration.test.ts) · [Hosted evidence](TEST_REPORT.md#prompt-14b-operational-verification).

### 6. How does the offline PWA show a score, and what can it still do?

**What is assessed.** The difference between install metadata, cached UI, saved domain data, and synchronization.

**Explanation.** The web app manifest supplies installation metadata. The service worker caches a fixed offline shell with its assets. It serves that shell on a failed navigation to an allowed public page. The live page saves up to six recent, validated public match snapshots in local storage, with the latest ball sequence and visible match data. The shell reads the saved public record. After a connection returns, the browser can resume from an applied score cursor and replay missing deliveries. Account, chat, prediction, and live AI actions depend on connectivity.

**Follow-ups.** What does a first visit while offline display? Why does the cache refuse to overwrite a newer snapshot with an older one? How would you test a disconnect followed by two new balls?

**Common misunderstanding.** Installing the PWA does not create a local backend. Persistent score storage is separate from the in-memory sign-in session. [Manifest](../apps/web/app/manifest.ts) · [Service worker](../apps/web/public/sw.js) · [Public score cache](../apps/web/app/public-score-cache.ts) · [Offline shell](../apps/web/public/offline.js) · [Browser tests](../tests/e2e/bonus.spec.ts).

### 7. What do voice Ask and wicket notifications actually do?

**What is assessed.** How to explain browser features, permissions, configuration, and verified limits.

**Explanation.** Voice Ask uses the browser’s speech recognition when supported to fill editable question text. Answer playback uses browser speech synthesis. The submitted question goes through the ordinary grounded text endpoint. Wicket push uses a stored device preference and subscription, a separate worker, and a service worker that displays a wicket notification with a stable match-and-sequence tag. Production lacks VAPID configuration. Tests exercise notification handling and permission cases, and end-to-end vendor delivery and physical-device behavior remain open.

**Follow-ups.** Why is an open score socket separate from background Web Push? What is the fallback for a browser without speech recognition? How do you prevent an account from editing another account’s push preference?

**Common misunderstanding.** A passing browser mock proves a controlled behavior. It is insufficient evidence for production delivery through a push vendor. [Voice implementation](../apps/web/app/voice-question.tsx) · [Ask UI](../apps/web/app/match-intelligence.tsx) · [Push routes](../apps/api/src/push/router.ts) · [Push worker](../apps/api/src/push/worker.ts) · [Known limitations](KNOWN_LIMITATIONS.md).

## Intermediate

### 8. What prevents duplicate balls if a simulator and an admin request race?

**What is assessed.** Transaction boundaries, database locking, and the difference between the schedule and the caller.

**Explanation.** Both callers use `advanceMatch`. It begins a transaction and takes `FOR UPDATE` on the match row before checking time and the persisted `next_delivery_at`. When two callers arrive at a due slot, the first holds the row lock, commits its delivery, and advances the deadline. The second reads the updated deadline after acquiring the lock and can return an idle result. The innings state, over projection, prediction boundary, delivery, outbox item, and new match head commit together. To allocate the new public sequence, the transaction adds one to the stored head and checks the wire-safe integer range.

**Follow-ups.** What happens if a failure occurs after constructing the event but before the commit? Why is a mutex in the API process insufficient? Where does the code define the 2.75-second production interval?

**Common misunderstanding.** The authorized simulate endpoint requests one due attempt. A successful response may legitimately have `ball:null` if no attempt is due. [Transaction](../apps/api/src/matches/simulation.ts) · [Simulation tests](../apps/api/test/simulation.integration.test.ts) · [Deployment overlay](../infrastructure/compose.zero-cost.yaml).

### 9. Why use a transactional outbox when the application already has WebSockets?

**What is assessed.** The failure between a database commit and publication.

**Explanation.** A delivery and its outbox row commit atomically. The relay claims pending rows in bounded batches with `FOR UPDATE SKIP LOCKED`, leases them, then publishes compact notices to Redis outside the score transaction. After acknowledgement it marks rows published under its lease token. If it stops after publication and before acknowledgement, a later attempt can publish again. If Redis fails before publication, the committed delivery and pending work still exist. A gateway uses a notice to prompt PostgreSQL reconciliation and also has a periodic reconciliation path.

**Follow-ups.** What does a lease token protect when a worker resumes late? Why is the Redis message compact? Which durable records help recover after the last notice for a match was missed?

**Common misunderstanding.** An outbox supports recoverable publication attempts. End-to-end exactly-once network delivery would require stronger assumptions. The consumer defends correctness through ordered sequences and deduplication. [Outbox write](../apps/api/src/matches/simulation.ts) · [Relay](../apps/api/src/realtime/publication.ts) · [Real-time tests](../apps/api/test/realtime.integration.test.ts).

### 10. How does a spectator reconnect without a replay-to-live gap?

**What is assessed.** Cursor semantics, replay, and handling new events committed during recovery.

**Explanation.** The browser opens `/ws?matchId=demo&since=107` after applying ball 107. The gateway registers the session, synchronizes its subscription when possible, and captures a committed head. If the head is 110, it replays through 110 using ascending PostgreSQL pages. If 111 becomes durable during replay, the session increases its target and continues to 111 after the captured slice. Redis notices prompt reconciliation and polling detects a missed final notice. The browser advances its cursor only with a valid next ball, ignores repeats, and closes and retries when it sees a gap.

**Follow-ups.** Why does the cursor represent the last applied ball rather than the last frame observed? What happens for a client too slow to keep up? Why can predictions and commentary use their own cursors?

**Common misunderstanding.** Score sequence numbers are distinct from chat sequences and intelligence revisions. A commentary update can refer to a ball already displayed. [Gateway admission and join](../apps/api/src/realtime/gateway.ts) · [Session pump](../apps/api/src/realtime/session.ts) · [Browser hook](../apps/web/app/use-match-stream.ts) · [Real-time design](REALTIME.md).

### 11. How are predictions resolved, locked, settled, and ranked?

**What is assessed.** Correctness around deadline races, fixture rollover, retries, and report aggregation.

**Explanation.** A fan sends innings, over, and bucket. The server resolves the applicable window and can bind a browser’s advertised UUID via optional `If-Match`. Submissions take a shared row lock and recheck the scope and status. The first attempted delivery updates the same row, closing the window even when the attempt is a wide. Uniqueness on the window and fan prevents duplicates. The relay's settlement loop claims ready or cancellation-pending windows, inserts points once per scored pick, and records the public revision when the decision affects picks. Exact predictions earn 10, adjacent buckets earn 3, and other choices earn 0. Incomplete windows are void. Public standings sum settled points for the active fixture and use SQL `RANK()` for ties.

**Follow-ups.** What if a stale body-only request repeats the same coordinates next fixture? If the actual total is 11 and the picks are `0-5`, `6-10`, and `11+`, who gets which points? How does the client learn to refresh standings?

**Common misunderstanding.** The page’s countdown is advisory. The shared database lock defines the actual deadline. [Prediction service](../apps/api/src/predictions/service.ts) · [Over boundary](../apps/api/src/predictions/windows.ts) · [Settlement](../apps/api/src/predictions/settlement.ts) · [Race tests](../apps/api/test/predictions.integration.test.ts).

### 12. What happens to a chat message between clicking Send and appearing in the room?

**What is assessed.** Untrusted input handling, moderation, duplicate sends, and public data boundaries.

**Explanation.** The route authenticates the sender and resolves the match. Redis counts the rolling per-user attempt for that room before the handler validates the body and optional idempotency key. The key permits recovery from a lost HTTP response, with a short Redis lease for ongoing review and a database safeguard under the room’s sequence lock. A valid moderation approval allows the server to append the message in a PostgreSQL transaction. The content and chat sequence become visible to the gateway after the commit. A valid rejection returns 422. A provider failure or unverified decision returns 503 and the message stays out of the public stream. A user exceeding the per-room attempt limit gets 429.

**Follow-ups.** Why is a rejected send counted as an attempt? What happens if an approved response is lost and the caller repeats its key? Which fields are exposed to other viewers?

**Common misunderstanding.** A provider timeout is uncertainty. Treating it as approval would publish unreviewed content. The browser renders approved content as plain text. [Chat route](../apps/api/src/chat/router.ts) · [Moderation schema](../apps/api/src/chat/moderation.ts) · [Transactional store](../apps/api/src/chat/store.ts) · [Chat tests](../apps/api/test/chat.integration.test.ts).

### 13. How is Ask the Match grounded if a model is involved?

**What is assessed.** Snapshot consistency and the difference between choosing a question type and asserting a fact.

**Explanation.** The server applies question validation and admission. `readAnswerSnapshot` reads the committed head, current fixture, rosters, innings snapshots, and over totals in a repeatable-read transaction, and checks the latest score snapshot against the head. For an eligible question, a structured model classification can route a paraphrase. The server can also recognize explicit supported wording, which takes precedence over a disagreeing model intent after unsafe results are rejected. A renderer calculates and formats the answer using the snapshot. The model has no database or external search tool and supplies no numerical answer. On a provider failure a recognized question can still be answered from data if API admission succeeds. Unsupported or predictive questions can produce an explicit limitation.

**Follow-ups.** If the score changes during a slow model call, which score does the response describe? What if it classifies a recognized score question as weather? Why would answering from two separate uncoordinated reads be risky?

**Common misunderstanding.** A correct answer alone provides no evidence that Groq was called. A deterministic match-data answer can be equally correct. [Ask route](../apps/api/src/ai/router.ts) · [Snapshot and renderer](../apps/api/src/ai/answer.ts) · [Intelligence tests](../apps/api/test/intelligence.integration.test.ts).

### 14. How do commentary and innings summaries arrive without slowing scoring?

**What is assessed.** Background work, grounding, retries, and distinction between generated and factual output.

**Explanation.** A PostgreSQL trigger queues intelligence jobs when a delivery commits, including a summary for an ended innings. The worker claims jobs under expiring leases and can batch same-match commentary. It reads the exact delivery records and verifies their identity. The provider can return a supported emphasis or highlight selection for rendering from allowlisted facts. The server allocates a separate intelligence revision, stores output with its source, and signals the gateway. A stale lease cannot complete the job. The hosted Free profile writes terminal factual fallback for older or denied jobs so it can catch up.

**Follow-ups.** Can viewers see a ball before its commentary? What does `source: "generated"` mean when a deterministic renderer writes the sentence? Why is one model call per delivery expensive?

**Common misunderstanding.** The source label describes the provenance of the decision. A selected fact and a factual fallback are both rendered from actual persisted stats. [Job trigger](../apps/api/prisma/migrations/20261226060000_intelligence/migration.sql) · [Claims and completion](../apps/api/src/ai/jobs.ts) · [Editorial plans and renderer](../apps/api/src/ai/editorial.ts) · [Hosted AI evidence](TEST_REPORT.md#prompt-13h-b-hosted-groq-free-pilot).

### 15. How is a public request routed on Azure?

**What is assessed.** Deployment, networking, separation of processes, and practical observability.

**Explanation.** A static Azure public IP and DNS hostname lead to Caddy on the VM. It terminates TLS and routes web pages to Next.js, and `/api/*` and `/ws` to the Express gateway. The Compose stack runs the simulator, relay, worker, PostgreSQL, and Redis alongside those services. Datastores use private networks and persistent volumes. Public liveness gives exactly `{"status":"ok"}` when the HTTP process can answer. The production upstream health check relies on score readiness and therefore only requires PostgreSQL. Full readiness also reports Redis dependency health.

**Follow-ups.** Why can the public feeds still work when full readiness fails due to Redis? Why are the Next.js bridges useful for local development? Which containers and volumes should remain untouched during an ordinary API replacement?

**Common misunderstanding.** HTTPS reachability alone says nothing about whether balls are being committed. A separate read-only probe checks the sequence actually advances. [Caddy routes](../infrastructure/production/Caddyfile) · [Compose topology](../infrastructure/compose.production.yaml) · [Readiness handlers](../apps/api/src/app.ts) · [Uptime probe](../infrastructure/production/public-uptime.mjs).

## Advanced

### 16. How is the Groq budget shared across processes, and why is coverage so low?

**What is assessed.** Back-of-the-envelope capacity reasoning and rate-limit enforcement under concurrency.

**Explanation.** One delivery every 2.75 seconds is roughly `86,400 ÷ 2.75 ≈ 31,418` deliveries in a day. Six per model batch still needs about 5,237 requests to cover every ball, before Ask, moderation, summaries, and retry overhead. The hosted pilot shares 18 attempts per rolling day, split into 13 moderation, two Ask, two commentary, and one summary. Two full commentary batches cover at most 12 deliveries, roughly 0.038%. The guarded transport uses Redis server time, an atomic budget reservation by pool, and local append-only confirmation on its dedicated connection before dispatch. It meters actual reported usage when available. Request and token caps, background spacing, and shared provider cooldown conserve capacity.

**Follow-ups.** Why are separate workload pools useful? What happens if an AOF confirmation or the provider fails? How would you measure the value of a different quota or batch policy?

**Common misunderstanding.** The 18 is the deployed rolling-day guard. The code and Compose samples can have different defaults, and the provider enforces its organization-wide limits separately. [Budget guard](../apps/api/src/ai/free-groq.ts) · [Runtime wiring](../apps/api/src/ai/runtime.ts) · [Quota tests](../apps/api/test/free-ai.integration.test.ts) · [Coverage arithmetic](FINAL_EVALUATION.md#real-ai-and-free-plan-coverage).

### 17. How would you diagnose Redis failure, PostgreSQL failure, or provider exhaustion?

**What is assessed.** Whether you can isolate a failure by observing liveness, readiness, the sequence, and feature-specific symptoms.

**Explanation.** Start with the public liveness response, then compare score readiness and full readiness. If both dependency-backed checks fail and the committed head stays frozen, check the PostgreSQL connection and simulator. If score readiness succeeds but full readiness reports Redis unavailable, the score gateway can still reconcile PostgreSQL. Features that need Redis admission fail closed. If both dependencies are healthy but chat returns a moderation 503 and commentary shows fallback, check shared provider admission and metering. A denied provider call leaves scores independent. A recognized Ask question can use the deterministic path when the Ask admission store itself remains available.

**Follow-ups.** How do you tell a lost Pub/Sub notice from a stalled simulator? What does an external WebSocket progress probe add? What happens after Redis reconnects?

**Common misunderstanding.** A healthy HTTP liveness endpoint shows that Express can respond. It gives no assurance that stateful dependencies or the provider are available. [Readiness implementation](../apps/api/src/platform/readiness.ts) · [Gateway recovery](../apps/api/src/realtime/gateway.ts) · [Chat route](../apps/api/src/chat/router.ts) · [Ask admission](../apps/api/src/ai/admission.ts) · [Operations](OPERATIONS.md#health-resources-and-alerts).

### 18. What did the external 50-client test prove, and what would you measure next?

**What is assessed.** Reading performance evidence without confusing a bounded measurement with a general guarantee.

**Explanation.** The external verifier used the submitted HTTPS/WSS endpoint from one external network. Fifty spectators watched eight committed balls, forming 400 expected client-ball pairs. All 400 arrived, the conservative maximum was 508.1 ms, and there were no observed misses, duplicates, reordering, or disconnections. The verifier brackets the server clock and adds margin; the measured interval begins at the event timestamp established before commit and ends on full frame receipt. This meets the under-one-second target for that run. A different earlier local 120-ball run contained 50 late pairs at a 1,232.5 ms maximum. Longer endurance, more network locations, global scale, and production host failure remain separate tests.

**Follow-ups.** Why can a p95 under one second miss a requirement that applies to every pair? What would you chart in a 30-minute run? How would you distinguish a slow browser connection from a slow outbox?

**Common misunderstanding.** Keep the external number separate from the roughly 94 ms maximum measured in the 50-client same-host stage. The latter omits the external network path. [Hosted performance report](PERFORMANCE_REPORT.md#prompt-13i-controlled-hosted-verification) · [Historical results](FINAL_EVALUATION.md#performance-and-reliability) · [Load verifier](../apps/api/test-support/realtime-load.ts).

### 19. Why does production use one gateway, and what would two gateways improve?

**What is assessed.** Capacity, failure domains, and economically sensible trade-offs.

**Explanation.** The Student-credit deployment activates the single-gateway overlay to keep the running footprint small. The base profile supports two gateway containers. A client can reconnect to a different gateway using the same authoritative PostgreSQL sequence, with Redis notices helping reduce latency on both. A second gateway can distribute connections and cover an isolated gateway process loss. On the same VM it shares the host, network, and datastore failure domain. Before expanding, measure actual connection memory, network egress, tail latency, database read load, and backlog under realistic usage. Look after recovery limits as well as traffic capacity.

**Follow-ups.** If the VM disappears, what would a second gateway on the same host accomplish? How would you keep clients recovering across a rolling gateway replacement? When would adding replicas create more database work?

**Common misunderstanding.** Two-gateway verification is local. Production uses one gateway, and 100,000 viewers are a capacity planning case. [Production base](../infrastructure/compose.production.yaml) · [Zero-cost overlay](../infrastructure/compose.zero-cost.yaml) · [Capacity analysis](CAPACITY.md) · [Hosting costs](HOSTING_COSTS.md).

### 20. What does a successful database backup and restore prove?

**What is assessed.** Understanding of recovery point, validation, and preserving a stable public sequence.

**Explanation.** A nightly systemd timer uses the backup scripts to run a PostgreSQL custom-format dump, verify archive readability and checksum, and retain the seven newest successful scheduled backups. Prior verified backups are preserved separately. The operational exercise transferred one encrypted archive to Windows, then restored it into a disposable network-isolated PostgreSQL container. It recovered 34,882 contiguous deliveries and matched the final restored event to public history. That checkpoint proves recoverability through the tested sequence. A manual off-host copy cannot recover later deliveries if the VM and its newer archives disappear together. The public stream must recover the missing published suffix before reopening `demo`.

**Follow-ups.** How would you distinguish a successful dump from a successful restore? If spectators saw 34,900, why would restoring 34,882 require a recovery decision? How would recurring verified exports or point-in-time recovery change that loss window?

**Common misunderstanding.** A volume surviving container replacement is useful but gives no protection from loss of that disk. The native GitHub notification probe passed a manual test. Only an observed scheduled run demonstrates cron dispatch. [Backup script](../infrastructure/production/backup.sh) · [Retention script](../infrastructure/production/nightly-backup.sh) · [Timer](../infrastructure/production/krikbuzz-backup.timer) · [Isolated restore evidence](TEST_REPORT.md#prompt-14b-operational-verification).

### 21. How would you test a feature without risking production or invoking a real model?

**What is assessed.** Choosing the right test layer and interpreting what CI establishes.

**Explanation.** A unit test verifies the pure scoring calculation with a fixed outcome. A PostgreSQL and Redis integration test exercises transactions, concurrent writes, admission, race and retry behavior, and real WebSocket replay. Browser journeys cover mobile interaction, contracts, and offline or permission states. CI first verifies the lockfile, migrations and idempotent seed, formatting, lint, types, app build, and automated tests. Its separate production rehearsal starts a disposable Compose stack and tests HTTPS/WSS and autonomous scoring. Controlled providers exercise generated plans, invalid output, timeouts, and exhaustion without spending the hosted provider’s quota.

**Follow-ups.** Which test would catch two duplicate fan predictions arriving concurrently? Where do you test a relay crash after publish? How does exact-commit CI evidence differ from a green run on a previous revision?

**Common misunderstanding.** A mocked-provider test proves the application’s response to the supplied fixture. It cannot evaluate a model vendor’s live moderation accuracy. [CI configuration](../.github/workflows/ci.yml) · [Cricket unit tests](../apps/api/test/scoring.unit.test.ts) · [Free AI integration](../apps/api/test/free-ai.integration.test.ts) · [Test report](TEST_REPORT.md).

### 22. Which security controls are meaningful, and what is outside the evidence?

**What is assessed.** Mapping a specific risk to a server-side control and stating residual risk honestly.

**Explanation.** Schema validation limits payload shape, length, and cursor values. Tagged SQL binds request values. Password hashing and signed tokens protect account access; the database role and resource checks guard actions. Exact browser origins and bounded upgrades, pages, and socket buffers reduce public resource abuse. Logs use request IDs and controlled metadata. Provider credentials stay server-side. A secret scan of reviewed commits and dependency checks support change hygiene. The security review calls out remaining concerns, including session revocation and deeper deployed policy or sustained misuse testing.

**Follow-ups.** Why must forwarded addresses be trusted only from the configured ingress? What risk does rendering chat as text reduce? How can a cursor still be expensive despite using ordered keyset queries?

**Common misunderstanding.** CORS is a browser policy. The mutation still needs authentication and authorization, and a public socket intentionally allows anonymous score viewing. [Security review](SECURITY_REVIEW.md) · [Request pipeline](../apps/api/src/app.ts) · [Runtime environment validation](../apps/api/src/platform/env.ts) · [Gateway limits](../apps/api/src/realtime/gateway.ts).

### 23. How would you explain AI-assisted development and the next improvement?

**What is assessed.** Ownership, evidence literacy, and ability to defend a concrete choice independently.

**Explanation.** The repository discloses that Codex assisted with architecture, code, tests, debugging, documentation, and deployment, while the candidate set requirements and authorized release decisions. Explain that accurately and add only personal contributions you can describe truthfully. Groq integration is a separate runtime capability, evidenced by observed hosted model-assisted decisions and fallback labels. For a next improvement, choose one unresolved limitation, state the user impact, explain the design and cost, and define an acceptance test. For example, an approved recurring encrypted off-host backup should prove restored continuity and identify the remaining recovery window before the team relies on it.

**Follow-ups.** Which function could you walk through without notes? What result would rule out your proposed improvement? How would you explain a partial requirement to a reviewer?

**Common misunderstanding.** Assistance disclosure and technical understanding are separate responsibilities. A generic architecture speech or claim of sole authorship cannot substitute for accurate reasoning about the code. [Development disclosure](../README.md#ai-assisted-development) · [Hosted provider evidence](TEST_REPORT.md#prompt-13h-b-hosted-groq-free-pilot) · [Final evaluation](FINAL_EVALUATION.md#prompt-14b-follow-up).

## Mock interview without notes

Take 15 minutes. Give each explanation from your own observation, then reopen the named files and write down one detail you missed.

1. **Draw the data path** in two minutes. Include the score transaction, the relay, Redis, the gateway, and the browser cursor.
2. **Resolve a race** in three minutes. A fan submits an over prediction as its first delivery is a wide. Explain both lock orderings, the resulting HTTP responses, and when settlement later awards points.
3. **Trace a provider outage** in three minutes. Predict what the next live ball, a moderated chat send, a common Ask question, and commentary will do. Distinguish provider failure from Redis admission failure.
4. **Quantify evidence** in three minutes. Explain the 400 pair count, 508.1 ms maximum, and the boundaries of the claim. Then calculate what two six-ball commentary batches can cover in one day.
5. **Defend one operational choice** in four minutes. Explain what loss of one API process, the VM, or the Windows checkpoint means. Name one zero-cost next test and how you would recognize success.

Use the [learning roadmap](LEARNING_ROADMAP.md) for practice order and the [code walkthrough](CODE_WALKTHROUGH.md) to find the precise branch each answer describes.
