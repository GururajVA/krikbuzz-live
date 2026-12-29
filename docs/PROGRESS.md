# Project progress

## Phase 0 complete — documentation only

- Inspected the generated workspace and its ancestor project instructions. The starting workspace contained empty `work/` and `outputs/` directories and had no Git repository.
- Preserved the supplied brief and documented all named features, stack requirements, engineering constraints and evaluation totals.
- Recorded missing source material in the contract and requirements documents. Added a provisional architecture, version baseline, phase plan, risk register and requirement-to-test map.
- Wrote the shared instructions for future coding-agent sessions. Application work awaits the user's next phase instruction.
- Verified the nine-file inventory, internal links and anchors, all 20 original engineering rules, and test-matrix coverage for all 20 project requirement IDs.

### Official submission addendum

- Incorporated the public GitHub cutoff, live URL and unattended deployment obligations, January 31, 2027 minimum availability date, submission description, AI technical interview and competition integrity requirements. The original brief and initial context commit are preserved.
- Added the root `README.md`, substantive `ARCHITECTURE.md`, placeholder-only `.env.example`, `.gitignore` and the [Developer guide](DEVELOPER_GUIDE.md). The initial guide identifies planned operations and the source references to add as code lands.
- Added deployment and maintenance verification to the [phase plan](IMPLEMENTATION_PLAN.md) and [test matrix](TEST_MATRIX.md), including no-visitor startup, restart and redeploy recovery, idle socket behavior, provider quota and cost limits, public secret checks and genuine submission evidence.
- Updated the shared agent instructions so subsequent phases explain and document implementation decisions, algorithms, transactions, concurrency and security and keep the developer guide current.
- Verified the required files, internal links, coverage of all 22 addendum requirements, unchanged original brief and prior test rows, and the three-line template and environment ignore behavior.

### Implementation-ready architecture

- Established the tracked monorepo directories for web, API, shared code, config, infrastructure, docs and tests. Workspace manifests, dependencies and executable source await Phase 1.
- Specified frontend and server module boundaries, HTTP lifecycle, PostgreSQL ER model, stable `demo` identity and unique cycle and innings identity, transactions, durable outbox and safe recovery.
- Specified exact, bounded replay through a single socket writer, Redis reconciliation, T20 and prediction rules, grounded AI and chat flows, security controls and unattended deployment.
- Added the confirmed every-pair 50-client sub-second test and a 100,000-client planning model. Added a phase-by-phase dependency, acceptance and command matrix. Any actual capacity and timing claim awaits implementation and measured runs.
- Verified the 26-file layout, 109 local links and anchors, structural syntax of eight Mermaid blocks, and traceability for 50 requirement IDs. Checked the original brief, submission rows and API inventory against the preceding commit, and independently checked the cricket example and sizing arithmetic. Diagram rendering was unavailable because the tool-only parser dependency could not be fetched.

## Phase 3 complete — Project Foundation

- Initialized the pnpm workspace and frozen lockfile. Implemented the Next.js and Tailwind shell, Express API, shared health schema, strict TypeScript, ESLint, Prettier, and GitHub Actions verification. The shell reflects real API reachability and an empty scorecard.
- Implemented exact HTTP 200 `{"status":"ok"}` at `GET /api/health` and separate checked readiness at `GET /api/readiness`. Added validated server environment, structured logging, centralized errors, allowlisted CORS, and signal-based graceful shutdown.
- Added Prisma configuration and the initial six-table PostgreSQL migration, Redis connection roles, a separate BullMQ worker, and a local multi-target Docker/Compose stack. The Redis-only worker needs neither the database URL nor the signing secret.
- Added the transactional `demo` seed with one cycle, two fictional teams, 22 roster players and zero score events. Seed reruns preserve existing IDs and state. Detailed persistence and module references are in [Data model](DATA_MODEL.md) and [Developer guide](DEVELOPER_GUIDE.md).

### Foundation verification

| Check | Result |
| --- | --- |
| Dependency installation and production build | Initial install and frozen-lockfile reinstall passed. `pnpm build` compiled the API, shared package and production Next.js shell. |
| Source checks | `pnpm format:check`, `pnpm lint`, `pnpm typecheck` and `git diff --check` passed. Validated 149 repository links and anchors. |
| PostgreSQL migration and seed | Prisma schema validation and migration status passed. Deployed to fresh PostgreSQL 18.4 databases. Ran `pnpm db:seed` twice and confirmed `demo`, one cycle, two teams and 22 roster players. |
| Unit and API contracts | Eight Vitest and Supertest tests passed, including the exact liveness bytes, readiness independence, CORS and error responses. |
| Live integration | Three tests passed with a freshly migrated PostgreSQL database and Redis 8.12.2. They cover concurrent seed retries, dependency readiness and a real BullMQ queue-to-worker round trip. The initial cold run timed out under concurrent compilation. Bounded startup and seed budgets were corrected before rerunning the same assertions. |
| Browser | Two Playwright mobile Chromium tests passed against the built web and API, covering real reachability and recovery after an induced network failure. |
| Docker Compose | `docker compose up --build -d --wait` built all four application targets and booted the six-service stack in an isolated project. PostgreSQL 17.12 migrated from an empty volume and reseeding preserved the match, cycle and roster IDs. The API and web health bridge returned exactly HTTP 200 `{"status":"ok"}`, and the separately running worker completed a real BullMQ probe. |
| Dependency recovery and shutdown | Stopping Redis produced HTTP 503 readiness while liveness stayed HTTP 200. Readiness recovered after Redis restarted. With direct Node entry points, the API and worker received Docker's `SIGTERM`, logged completed cleanup and exited with code 0. |

### Local Compose startup follow-up

The Windows host already had PostgreSQL listening on `5432`. The local Compose stack resumed with `KRIKBUZZ_POSTGRES_PORT=15432` in the ignored root `.env`, selected explicitly with `--env-file .env`. The one-shot initializer exited successfully, the `demo` fixture contained one cycle and 22 players across two teams, and both the web and API responded. The original PostgreSQL listener was still accepting connections on `5432`.

### Public repository preparation

- GitHub reported a public repository created at `2026-12-25T16:53:59Z`, after the competition cutoff. The repository has GitHub secret scanning and push protection enabled. [Krikbuzz Live repository](https://github.com/GururajVA/krikbuzz-live)
- Expanded the local Git and Docker exclusions for credentials, dumps, database state and logs. Checked the ignore patterns and confirmed that the environment sample contains only disposable local defaults and blank provider and JWT secrets. The initial Gitleaks audit reported zero findings across the five existing commits.
- Added the repository layout, deployment instructions and a three-line foundation-stage submission draft to the README. GitHub Actions records the hosted checks for the published commit. [Foundation checks](https://github.com/GururajVA/krikbuzz-live/actions)

## M1 complete — Authentication and roles

- Implemented signup and login with the required `{token,user}` envelope. The API normalizes emails, hashes passwords with bcrypt, issues one-hour JWTs and rate-limits authentication attempts through Redis. PostgreSQL enforces unique normalized emails.
- Public signup assigns `fan` and rejects an injected `role`. The API checks the current database role on protected requests. The simulation endpoint denies anonymous callers and fans. An authorized admin reaches HTTP 501 until the simulator is implemented.
- Added the environment-driven `pnpm auth:admin` command and mobile signup, login and account pages. The frontend session lives in memory and ends on logout, expiry or a full reload. [API contract](API_CONTRACT.md#m1-authentication), [Developer guide](DEVELOPER_GUIDE.md#m1-authentication).

| Check | Result |
| --- | --- |
| Installation and source checks | Frozen-lockfile install, `pnpm format:check`, `pnpm lint`, `pnpm typecheck` and `pnpm build` passed. |
| Database | Applied the foundation and M1 migrations to a fresh, isolated PostgreSQL database. |
| Unit and integration | Eight unit and nine integration tests passed using the local PostgreSQL and Redis services. Six integration tests cover auth responses, concurrency, password validation, token rejection, role escalation and rate limits. |
| Browser | Four mobile Chromium tests passed, including signup, protected navigation, logout, incorrect and correct login, reload, and the web bridge body limit. The bridge now relays the login API's HTTP 401 after the initial test exposed an upstream body-streaming error. |
| Admin setup | Ran `pnpm auth:admin` twice with disposable inputs and verified exactly one admin in PostgreSQL. Verified a conflicting fan email is rejected and the stored role remains `fan`. |

## M2 complete — Live match feed and T20 scoring

- Implemented the standalone PostgreSQL-backed simulator. It starts independently of user traffic, schedules each delivery two seconds after the last, and continues the `demo` stream across match cycles and new innings IDs.
- Implemented T20 scoring and result calculation, including legal-ball overs, separate extras, strike and bowler rotation, free hits, batter and bowler figures, partnerships, chase rates and over completion. The transaction commits the delivery, over, innings projection, cursor, next due time and outbox pointer together.
- Added the match listing, complete ascending historical replay using `since`, and the admin command that attempts a due delivery through the same engine. The mobile scoreboard polls the committed feed and keeps the last score visible when updates are delayed. [API contract](API_CONTRACT.md#m2-matches-and-deliveries), [Cricket rules](CRICKET_RULES.md), [Developer guide](DEVELOPER_GUIDE.md#m2-simulator-and-score-feed).

| Check | Result |
| --- | --- |
| Build and source checks | Formatting, lint, strict type checking and production build passed. |
| PostgreSQL | All three migrations and the seed ran on fresh isolated PostgreSQL databases. |
| Unit and integration | 15 unit and 13 integration tests passed. Covered legal and illegal scoring, innings and chase results, competing writes, atomic rollback, process restart, 136 historical deliveries in multiple internal batches, and score reconstruction from canonical deliveries. |
| Demo rollover | Scripted the actual `demo` fixture in an isolated database. An all-out innings and a winning wide advanced into the next fixture with sequences 1–12 intact and distinct IDs for all three innings. |
| Browser | Five Playwright tests passed. The mobile scoreboard displayed a changing live score, retained it during a feed failure and recovered. |
| Docker Compose | A fresh stack with two simulator replicas recorded the first 12 deliveries and their outbox rows before browser traffic. The maximum gap between those deliveries was 2,004 ms. Restarting both replicas resumed at sequences 14–16, and three more deliveries committed while Redis was stopped. The web bridge, HTTP history and 390 px and 1,440 px scoreboards passed smoke checks. |

## M3 and G1 complete — WebSocket replay and multi-replica delivery

- Added public `/ws?matchId=<id>&since=<seq>` with `type:"ball"` messages, PostgreSQL-ordered replay, heartbeat and bounded socket writes. An active session retains the highest confirmed live sequence while sending older pages, then continues through the same writer.
- Added the independently supervised outbox relay and per-match Redis subscriptions. Gateways batch active PostgreSQL heads every 350 ms to recover an unannounced final ball. The browser reconnects with jitter, resumes from its last applied score and preserves the visible score while offline. [API contract](API_CONTRACT.md#m3-websocket-score-stream), [real-time design](REALTIME.md), [developer guide](DEVELOPER_GUIDE.md#m3-and-g1-real-time-modules).
- Fresh isolated PostgreSQL applied all four migrations. Formatting, lint, type checking and the production build passed. All 37 automated tests passed, including 15 unit, 17 integration and 5 mobile Chromium tests. Integration covered commits forced during replay, fixture rollover, channel isolation, a dropped Redis connection, a final unpublished ball with no later notice, expired lease recovery, a gateway restart, duplicate and reordered notices, heartbeat and socket buffer limits.
- A fresh Docker Compose stack acknowledged three outbox rows before opening the browser. Chromium received a contiguous socket feed and resumed from its last applied score after a graceful containerized API restart.

### Full-cadence local WebSocket benchmark

`pnpm load:ws --clients 50 --balls 120 --max-latency-ms 1000` ran from 21:40:36 to 21:44:35 UTC on December 25, 2026. It used two local API processes with 25 sockets each, a separate relay, real Redis and PostgreSQL, and the real simulator transaction at its two-second cadence. The writer and socket receipts were observed with the same monotonic process clock. PostgreSQL had `synchronous_commit` and `fsync` enabled. The conservative measure starts immediately before the transaction callback returns and ends when the complete message reaches the WS client. It bounds commit-to-receipt from above. No hosted ingress was in this measurement.

| Latency measure | p50 | p95 | p99 | Maximum |
| --- | ---: | ---: | ---: | ---: |
| Conservative commit-to-receipt bound | 41.08 ms | 70.19 ms | 86.32 ms | 93.36 ms |
| From PostgreSQL commit acknowledgement | 35.96 ms | 64.86 ms | 81.61 ms | 87.99 ms |

The run observed all 6,000 of 6,000 expected client-ball pairs for demo sequences 1–120, with zero missed, duplicate, late, invalid or out-of-order events and zero disconnected clients. All 120 outbox rows were acknowledged. The largest application message was 6,452 bytes. The 100,000-fan analysis is a sizing model awaiting staged deployment measurements. [Capacity plan](CAPACITY.md).

## M4 complete — Over predictions and live leaderboard

- Implemented fan-only prediction submissions, eligible over lookup, personal results and a public current-cycle leaderboard. The body stays `{innings,over,bucket}`. A quoted `If-Match` window ID distinguishes repeated coordinates and opening-over previews. [M4 API contract](API_CONTRACT.md#m4-predictions-and-leaderboard).
- Opened ordinary windows during the preceding over and advertised first-over previews for innings changes and match rollover. The simulator's first attempted delivery shares a PostgreSQL lock with submission. Concurrent picks are unique and a wide or no-ball locks the over. [Cricket and prediction rules](CRICKET_RULES.md#over-predictions-and-ranking).
- Added independent settlement work using committed over totals. Awards are 10, 3 or 0 points. Incomplete and unplayed overs cancel and are excluded from accuracy. A transaction writes final points and a revision together. WebSocket settlement and leaderboard updates reach both API replicas without consuming ball sequence numbers.
- All 43 automated tests passed, comprising 15 unit, 22 integration and 6 browser tests. Verified first-delivery races, extras in actual totals, concurrent settlement, cancellation, duplicate picks, rollover and a real mobile prediction-to-leaderboard flow. Ran the migration on a clean database and on the existing 120-delivery benchmark database. The earlier 120 delivery rows remained present. Formatting, lint, strict type checking, build and Compose validation passed.
- The full-cadence local regression delivered all 6,000 expected client-ball pairs for sequences 121–240 across two API processes and 50 clients. No missed, duplicate, late or out-of-order balls. Conservative commit-to-receipt p50 was 46.21 ms, p95 71.81 ms, p99 85.94 ms and maximum 132.74 ms. The largest observed interval between new deliveries was 2.017 seconds. This run used local services and real PostgreSQL and Redis.

## M5 implemented and locally verified — Moderated fan chat

- Added authenticated `POST /api/matches/:id/chat`, public paginated history and match-isolated WebSocket messages. An independent PostgreSQL chat sequence orders approved messages across cycles. Optional UUID retry keys deduplicate committed sends across replicas. [Chat contract](API_CONTRACT.md#m5-fan-chat).
- Redis enforces five attempts per account per match in ten seconds. Gemini and Groq REST adapters request a structured moderation verdict under a deadline and per-replica concurrency cap. A 422 rejection or 503 moderation failure never stores a chat message. The API logs outcomes and latency without text or provider payloads.
- The new migration applied on a fresh PostgreSQL database with all earlier migrations and the demo seed. Formatting, linting, strict type checks, the production build and Compose config validation passed. All 52 automated tests passed (19 unit, 26 integration and 7 Playwright). Integration verified two real API/WS replicas with PostgreSQL and Redis, including sliding-window expiry, duplicate sends, lost Redis notices and replay. Chromium verified mobile posting, paging and literal rendering of HTML/script text.
- `pnpm load:ws --clients 50 --balls 30 --max-latency-ms 1000` delivered all 1,500 client-ball pairs at normal cadence across two local API processes. There were zero missed, late, duplicate or out-of-order deliveries. Conservative commit-to-receipt p50 was 45.21 ms, p95 79.67 ms, p99 84.43 ms and maximum 85.94 ms. This measured scoreboard performance after adding chat without concurrent model traffic.
- Automated tests used deterministic moderation fixtures and adapter HTTP response fixtures. A real provider smoke test remains pending because neither provider's credentials are configured in the verification environment.

## M6 and G2 implemented and locally verified — Grounded match intelligence

- Added a shared Gemini and Groq transport, ready-to-retry commentary and innings jobs, an independent WebSocket intelligence stream, mobile commentary and highlights, and the exact `POST /api/matches/:id/ask` contract. The model selects a typed plan. The renderer derives all content and numbers from committed facts. [Grounding and verified examples](ENGAGEMENT.md).
- Verified the migration on a fresh database and upgraded a copy of the M5 database. The upgrade preserved all 42 existing deliveries and queued 42 commentary jobs. Tested the production build, formatting, linting, strict TypeScript and Compose configuration.
- All 58 automated tests passed (19 unit, 31 integration, 8 Playwright). A deliberately stalled provider left three ball deliveries available to WebSocket clients before timeout. Coverage includes fabricated claims, invalid and stale outputs, fallback upgrades, a job backlog, prompt injection, a score change during an Ask request and exactly three summary highlights.
- The 30-ball local run at normal cadence delivered all 1,500 client-ball pairs to 50 clients across two replicas. Conservative commit-to-receipt p50 was 57.41 ms, p95 104.30 ms, p99 126.71 ms and maximum 132.52 ms. There were zero missed, late, duplicate or out-of-order balls. This benchmark measured the score path with durable job creation. The separate failure test exercised stalled AI requests.
- `pnpm ai:smoke` exited with code 2 because no live provider key was configured. The live provider result remains unverified. The automated suites used test fixtures only.

## M7 implemented and locally verified — Complete responsive match centre

- Replaced the original single-page panel stack with a broadcast scoreboard and responsive two-column match workspace. Added fixture discovery, dedicated match views, dark and light themes, account prediction history and a protected simulator dashboard. The original write operations and server authorization stay in place.
- The match layout retains one score connection between views. Scorecard tables and the over chart read stored deliveries. Commentary and chat preserve scroll position with a separate new-item control. The browser distinguishes replay and offline snapshots from a fresh live score.
- Reviewed mobile and desktop Chromium renders. Tightened the mobile ball-position column, aligned the standings headers and preserved the previous offline/reconnect assertions against the new scorecard structure. [Frontend walkthrough](DEVELOPER_GUIDE.md#m7-frontend-modules).
- All 62 automated tests passed (19 unit, 31 integration and 12 Playwright). Browser projects used Pixel 7 emulation and 1440×960 desktop Chromium. They exercised real fixture discovery, the sticky score jump, commentary reading position, theme changes, Ask the Match, offline recovery, prediction settlement and the guarded admin command. The production build, lint, strict types and frozen lockfile check passed.

## Bonus features implemented — Wicket alerts, offline scorecards and voice

- Ran the 62 pre-existing tests before implementing bonuses. All 72 local automated checks passed after the change (21 unit, 33 PostgreSQL/Redis integration and 18 full Chromium Playwright tests across mobile and desktop). The deploy migration was applied to isolated test databases. The production build, lint, type checks, formatting, frozen lockfile and Compose config checks passed.
- Wicket alerts use authenticated browser preferences, a PostgreSQL wicket trigger, durable leased work and encrypted Web Push. The full Chromium service-worker check displayed one notification for a repeated event. The controlled transport tests covered the actual VAPID envelope and provider expiration handling.
- The installable shell saves public applied scores and keeps the stale timestamp visible offline. Offline recovery uses the stored sequence through the existing replay protocol. Persistent Chromium reported no installability errors. Firefox loaded the saved score with the web server stopped and returned to the live match after restart.
- Voice input supports browser permission and error states and an editable transcript. Submission uses the existing grounded Ask route. Browser speech synthesis can read the resulting answer aloud when available.
- The post-change full-cadence benchmark covered 50 clients, two API gateways and 30 balls. All 1,500 client-ball pairs arrived with zero missed, duplicate, late or out-of-order deliveries. Conservative p50, p95, p99 and maximum were 76.4, 183.4, 276.8 and 281.9 ms locally. [Verification scope and device checks](TEST_MATRIX.md#bonus-verification).

## Independent local QA, security and performance audit

- Verified all required public HTTP operations and the text WebSocket frame with an external client. The final audit covered 76 distinct automated tests, with repeat passes for affected contract, simulation, prediction and WebSocket suites. A real PostgreSQL TCP interruption preserved liveness and recovered the exact missing range after reconnect. [Test report](TEST_REPORT.md).
- Re-ran local full-cadence load at 1, 10, 50, 100 and 200 clients on one and two gateways. The two-gateway 120-ball run delivered all 6,000 pairs within one second, with a 713.1 ms conservative maximum and zero misses, duplicates, ordering errors or reconnect failures. Recorded CPU, memory, event-loop delay, database counters and query plans. [Performance report](PERFORMANCE_REPORT.md).
- Patched two high-severity transitive dependencies. Repeat scans reported zero known npm advisories and no Git or static browser secret leaks. Added bounded history admission, a shared moderation budget and opt-in trusted ingress configuration. Reused encoded WebSocket buffers and deferred inactive match panels. [Security review](SECURITY_REVIEW.md).
- Verified public repository metadata and the submission draft's shape. The public revision observed was `8fd055f`. The audit leaves evaluator behavior for repeated prediction coordinates, credentialed AI, vendor push and physical devices, production ingress and evaluation-period availability open. [Known limitations](KNOWN_LIMITATIONS.md).

## Production release preparation

- Selected an always-running Docker VPS after checking DigitalOcean, Railway, Render and Fly.io. Added production Compose, two API containers, a standalone Next.js image, separate simulator, AI worker and relay, authenticated private PostgreSQL/Redis, and Caddy TLS. The recommended 8 GiB DigitalOcean configuration lists $48/month before ancillary costs. No resources were purchased. [Hosting decision](DEPLOYMENT.md#hosting-decision).
- Rehearsed a fresh volume, migrations and idempotent `demo` seed, autonomous progression, HTTPS and WSS, protected admin action, automatic simulator restart, Redis interruption and relay recovery. Restored a verified PostgreSQL dump to a separate rehearsal database. [Release test evidence](TEST_REPORT.md#production-image-rehearsal).
- Ran 50 clients through the rehearsal HTTPS proxy for 30 balls. All 1,500 pairs arrived on time with no misses, duplicates or reordering. The conservative maximum was 247.1 ms. The final public run requires a provisioned host and DNS. [Proxy rehearsal](PERFORMANCE_REPORT.md#production-proxy-rehearsal).
- Added public smoke/load tooling, a production-rehearsal CI job, deployment and recovery instructions, and real desktop and mobile screenshots. The release-preparation regression rerun passed all 77 automated checks. Chat was verified to fail closed without credentials. Live provider checks, public HTTPS/WSS and operational uptime are pending.
- Added the one-shot production `provider-check` command. Verified with a rebuilt tools image that it receives only provider settings, starts without the data services and exits `2` when the key is absent. The follow-up passed 25 unit tests, lint, strict type checking and formatting. [Provider acceptance steps](DEPLOYMENT.md#provision-an-administrator-and-run-public-checks).

## Unattended operations and AI cost follow-up

- Expanded the hosting comparison and sized the requested three-second workload and the current two-second simulator. Contabo Cloud VPS 4 is the lowest-priced adequately sized paid candidate surveyed. OCI Always Free needs capacity and reclamation qualification, and the required full free deployment has not been established. No services were purchased. [Hosting and AI costs](HOSTING_COSTS.md).
- Added bounded commentary batches, durable per-delivery validation and retry, separate provider quotas and cooldowns, optional background failover, and hourly token and cost estimates. The migrations and seed ran on a clean local database. The follow-up passed 27 unit and 37 PostgreSQL/Redis integration tests, including mixed output, expired batches and shared rate limits.
- Ran a local production process and dependency restart drill. `demo` advanced from 188 to 203 in 30 seconds without a visitor. Redis interruption preserved scoring, PostgreSQL recovery resumed deliveries without restarting the API, and the simulator process restarted automatically. The public history API returned all 217 stored deliveries in order. The bounded sampler verified all three health paths and reported container, PostgreSQL and Redis usage. [Operations runbook](OPERATIONS.md), [test report](TEST_REPORT.md#unattended-operation-rehearsal).
- The local production proxy delivered 120 balls to 50 simultaneous clients with all 6,000 receipts, zero misses/duplicates/reorders and 318.7 ms conservative maximum latency. Replay verification passed. A separate 136-delivery database sample had a 2,023 ms maximum healthy gap. The checksum-verified backup restored `demo` with all 410 deliveries and the new AI usage schema. The public run and off-host backup qualification remain pending. [Measurement](PERFORMANCE_REPORT.md#unattended-operations-proxy-verification).

## Prompt 13D — Evaluator contract and documentation reconciliation

- Removed the historical-coordinate check that returned HTTP 428 for body-only predictions. Resolve the numeric body within the current fixture or its upcoming opener when the current fixture has ended. Explicit `If-Match` remains optional and rejects stale IDs. Both forms take the same window lock, and PostgreSQL enforces one pick per fan and window. The scoring and settlement paths retain 10/3/0 awards and live revisions. [Prediction contract](API_CONTRACT.md#m4-predictions-and-leaderboard) · [Decision D41](DECISIONS.md).
- Reconciled the documentation with the supplied M1–M7, G1–G2 and A–C classifications, actual frontend stack, PostgreSQL-backed domain jobs, BullMQ foundation probe, and the bounded prediction history. Added common SSH private-key names to Git and Docker ignore rules.
- On isolated PostgreSQL and Redis, all 27 unit, 37 integration and 18 Playwright tests passed. The targeted five-case prediction suite also passed. Formatting, lint, strict types, the production workspace build, Compose validation and all three production image builds passed. The production and full workspace dependency audits found zero advisories. [Verification](TEST_REPORT.md#prompt-13d-verification).
- Both full-cadence WebSocket runs delivered all 6,000 pairs and passed cross-gateway replay. The first run exceeded the conservative one-second limit on 50 pairs. The unchanged rerun had zero late pairs and an 88.6 ms maximum. Public-load verification remains pending. [Measurements](PERFORMANCE_REPORT.md#prompt-13d-websocket-regression).

## Prompts 13E and 13F — Publication and credentialed AI

- Published 13 commits through `60ea682` by fast-forward. Redacted history scans reported zero findings. Both GitHub Actions jobs passed for that exact commit. [Baseline workflow](https://github.com/GururajVA/krikbuzz-live/actions/runs/52018532393).
- Verified live Groq `openai/gpt-oss-20b` in a one-shot process using isolated local PostgreSQL and Redis. The three-call diagnostic and all four feature checks passed. Eleven requests used 3,679 input and 623 completion tokens, with zero retries. All 27 unit tests and 37 integration tests passed. Formatting, lint and strict type checking passed. [Prompt 13F results](TEST_REPORT.md#prompt-13f-credentialed-groq-verification).

## Prompt 13G-A — Hosting and capacity feasibility

- Published the single AI evidence commit `e33cc99` by fast-forward. Separate redacted scans of that commit and the full 21-commit history found no leaks. Its first GitHub Actions attempt passed the production rehearsal, integration tests and build. Playwright returned 17 passes and one failure when mobile Chromium did not show the injected wicket notification within five seconds. [Published workflow](https://github.com/GururajVA/krikbuzz-live/actions/runs/52073521961) · [Initial verify job](https://github.com/GururajVA/krikbuzz-live/actions/runs/52073521961/job/161013526852).
- The same-SHA rerun failed earlier with 36 integration passes and one failure. Concurrent commentary claims returned an empty set where sequences 1–5 were expected. The row-locking query can split a ready batch between claimants and then treat both partial claims as unready. This is a candidate explanation to qualify. Playwright was skipped, so the notification failure remains unresolved. The shorter accelerated CI load scenario did pass all 600 pairs, with a 60.35 ms maximum. Both CI attempts remain failed and neither qualifies the public gate. [Rerun verify job](https://github.com/GururajVA/krikbuzz-live/actions/runs/52073521961/job/161015237007) · [Batch claim](../apps/api/src/ai/jobs.ts).
- Recommended Contabo Core VPS 6 and the verified Groq model on a plan with sufficient account quota. The 36-day forecast is $76.63 with an existing hostname or $88.44 with a new nonpremium `.com`, before taxes and region fees. The production choice, spend, public host and provider billing await approval. [Options and assumptions](HOSTING_COSTS.md#prompt-13g-a-recommendation).
- Prepared unattended operation, real AI capacity, recovery and every-pair 50-client acceptance. Documented that a fresh checkout can repeat the three-call diagnostic, while the full Prompt 13F live probe needs a reviewed versioned harness. [Acceptance plan](OPERATIONS.md#prompt-13g-a-public-acceptance-plan).

## Prompt 13G-A2 — Local CI corrections and ₹0 qualification

- Fixed the commentary claim collision with a nonblocking transaction-scoped per-match advisory lock. The new two-connection regression failed against the previous query. Two focused cases passed in each of ten consecutive runs after the fix.
- Fixed the browser test's selection of a service-worker registration and its wait for native dispatch completion. In Chromium, an unrelated registration selected by the old test produced the same empty notification list even though delivery succeeded on that other scope. The amended test runs with a competing scope and retains the exact visible notification and duplicate assertions. Five mobile and five desktop repetitions passed. The original CI trace lacks the registration information needed to attribute that run conclusively.
- The reduced profile uses one API replica, a 2,750 ms target, one editorial worker slot and a shared rolling Groq Free quota. Quota and cooldown checks passed against local Redis. Score writes continued, fallback retained its factual source label and moderation failed closed. Full local verification passed 29 unit, 40 integration and 18 Chromium tests, lint, strict types and the production build. Both Compose variants and Caddy upstreams were validated offline. An additional reduced-profile runtime rehearsal stopped at Docker Desktop's manual-pause check before containers started. The previous 50-client results remain recorded. [Test report](TEST_REPORT.md#prompt-13g-a2-local-ci-recovery) · [Performance report](PERFORMANCE_REPORT.md#prompt-13d-websocket-regression).
- Replaced the paid recommendation with a conditional Google Cloud Free Trial, with Azure for Students as a no-card fallback. In the CPU model test, warm commentary passed for six balls, but the summary fell back and moderation incorrectly approved an instruction override. Keep the local model out of the release. Public hosting, account eligibility, hosted capacity and continuous genuine AI generation remain unverified. [Zero-cost review](HOSTING_COSTS.md#zero-cost-deployment-qualification).

## Prompt 13G-B — Submitted Azure release

- Application commit `72818c3` passed both GitHub Actions jobs and was deployed to the Malaysia West Azure for Students VM with one API/WebSocket replica. Hosted verification covered public HTTPS/WSS, autonomous scoring, engagement and restart persistence. The provider stayed unconfigured. The user confirmed submission after publishing documentation commit `989dc8e`. [Published release verification](https://github.com/GururajVA/krikbuzz-live/blob/989dc8e/ARCHITECTURE.md#release-verification).

## Prompt 13H-A — Local zero-cost production AI readiness

- Added shared rolling minute and day limits for Groq Free requests and tokens, AOF-confirmed admission on a dedicated Redis connection and separate chat, Ask, commentary and summary allocations. Dispatch accounting now includes interactive calls. The production overlay passes one quota configuration to the API, optional replica and worker and keeps its key out of the standalone diagnostic.
- Free editorial jobs keep genuine plans when a fresh dispatch succeeds. Other deliveries and summaries keep labeled factual results without repeated provider work. The worker drains old jobs with factual rendering, and the API retains deterministic grounded Ask and fail-closed chat. No schema migration or public API change is required.
- Rechecked legitimate free options. Groq supports bounded interactive use and editorial sampling. Cloudflare Clef-flash may fit the full commentary workload with compact inputs. Adapter compatibility, eligibility, metering and quality remain unverified. Existing CPU results do not qualify the Azure VM for local inference. [Capacity review](HOSTING_COSTS.md#prompt-13h-a-production-ai-capacity).
- Strict types, lint, formatting, production build, both Compose configurations, 31 unit tests, 43 integration tests and two focused Chromium journeys passed. The initial full integration run failed relay acknowledgment despite delivering all 600 pairs. The isolated real-time run and full rerun passed the same acknowledgment assertion. [Verification record](TEST_REPORT.md#prompt-13h-a-local-ai-readiness).
- The [post-approval rollout](OPERATIONS.md#prompt-13h-a-free-ai-rollout-after-approval) requires a private production key, current limits for the existing Free organization and separate permission for publication and rollout. This phase used no live provider requests and left the public deployment outside testing.

## Prompt 13H-A — Pre-release reliability review

- Reproduced the benchmark's relay readiness gap with Redis intentionally unavailable to the relay. The original acknowledgment incident remains undetermined. The hardened harness waits for relay Redis readiness and captures lease and process evidence when acknowledgment falls short. Tested both failure before acknowledgment and an expired lease reclaimed by a second publisher.
- Four original benchmark reruns and three focused 14-test reruns passed. The 47-case integration suite passed. At normal cadence all 30 outbox rows and 1,500 WebSocket pairs passed the strict checks. The local maximum was 98.4 ms. [Reliability evidence](TEST_REPORT.md#prompt-13h-a-pre-release-reliability-investigation).
- Verified outage handling, workload isolation, terminal Free fallback through a worker restart and quota persistence across a real local Redis AOF restart and a new Node process. Prepared a post-approval rollout with an initial 18-attempt shared cap and bounded hosted verification. [Deployment checks](OPERATIONS.md#prompt-13h-a-free-ai-rollout-after-approval).

## Prompt 13H-B — Local production preflight

- Rehearsed application revision `8a76687` on December 28, 2026 with a separate loopback-only production Compose project. Both release smoke runs passed across an API replacement. A PostgreSQL dump passed archive and checksum checks, the simulator advanced without visitors, and the original delivery prefix survived selective API and worker replacement. The worker recorded 18 factual fallback results and zero provider attempts. [Preflight results](TEST_REPORT.md#prompt-13h-b-local-production-preflight).
- The read-only public check confirmed trusted HTTPS and HTTP 200 with the exact health payload. GitHub `main` was at `989dc8e` and the last verified deployed application revision was `72818c3`. The Azure for Students spending limit was On. The Cost Management query did not return metered usage for this subscription, so current credit consumption and remaining balance still need verification.

## Prompt 13H-B — Hosted Groq Free pilot

- Published `bd0264c` and waited for both GitHub Actions jobs to pass on that SHA. Verified the existing Azure for Students spending limit was On, staged the new backend, and checked a PostgreSQL archive with SHA-256 and a full archive read. Only the API and worker were replaced. The database, Redis AOF, simulator, relay, web and Caddy continued using their existing containers. [Release evidence](TEST_REPORT.md#prompt-13h-b-hosted-groq-free-pilot).
- Verified trusted public HTTPS and WSS, signup, login, a body-only prediction, leaderboard, real moderation and grounded Ask, a six-line commentary batch and a three-highlight summary from a naturally completed innings. The independent spectator verified scoring through sequence 30997 while the worker generated and published results. The pilot remains capped at 18 attempts per rolling day.

## Prompt 13I — Production stability and cost review

- Published documentation commit `fe91c60` by fast-forward after formatting and redacted history checks. Both GitHub Actions jobs passed for that revision. The VM checkout, API and worker remained on `bd0264c` and the simulator, relay and web retained their existing images. [Release evidence](TEST_REPORT.md#prompt-13i-production-stability-and-recovery).
- Verified public TLS and exact liveness, autonomous scoring, zero unplanned container restarts in the sample, durable PostgreSQL history, AOF writes, public IP delete protection and both existing backup archives. No Krikbuzz backup schedule, off-host recovery copy or verified external alert destination was found. [Operations audit](OPERATIONS.md#prompt-13i-production-operations-checkpoint).
- The staged Azure test passed all 920 same-host pairs. The separate external 50-client check delivered all 400 pairs under one second, with a conservative maximum of 508.1 ms. All 27 focused keyless tests passed. Hosted fallback matched committed facts. The shared Free ledger had seven reservations after one normally scheduled commentary request. Verification triggered zero Groq requests. [Performance](PERFORMANCE_REPORT.md#prompt-13i-controlled-hosted-verification) · [Quota and stability evidence](TEST_REPORT.md#prompt-13i-production-stability-and-recovery).
- The Azure for Students spending limit remains On. The refreshed ₹9,182 balance covers the roughly ₹6,900 projected credit draw through January 31, including margin at the observed resource configuration and traffic. Retain the current pilot and infrastructure. [Credit forecast](HOSTING_COSTS.md#prompt-13i-azure-credit-forecast).

## Prompt 14 — Independent final evaluation

- Audited M1–M7, G1–G2, bonuses A–C, and the submission requirements against source, automated evidence and hosted checks. GitHub main was still `fe91c60` with both CI jobs green. The 13I documentation commit `66faf32` remains unpublished. The hosted API and worker were on `bd0264c`, with the simulator, relay and web on `72818c3`.
- Rechecked public health, autonomous scoring, durable replay, all three stored prediction settlements, and mobile offline restoration and reconnect. The recorded external 50-spectator run delivered 400 of 400 pairs with a 508.1 ms maximum across eight balls. This evaluation passed 31 keyless unit tests and found no findings in the redacted 29-commit history scan or production dependency audit. It initiated zero live Groq requests and made no production changes.
- The production database has no administrator, and Web Push is disabled without VAPID. The single gateway, capped Groq coverage, and missing verified backup schedule, off-host restore and independent alert limit unattended readiness. The audit proposes a narrow operational Prompt 14B for review. [Final evaluation](FINAL_EVALUATION.md).

## Prompt 14B — Administrator, backups and independent monitoring

- Privately provisioned exactly one production administrator using the current one-shot command. The administrator authenticated and reached the protected simulator route's match lookup. The probe used a nonexistent match to avoid any manual tick of `demo`. Normal fan signup passed, and the hosted `demo` route rejected a fan with 403 and a guest with 401.
- Enabled the verified 02:15 UTC daily backup service on the existing VM, with seven successful scheduled archives retained separately from existing manual backups. The controlled backup and ciphertext transfer passed checksum and archive validation. A disposable, network-isolated PostgreSQL 17.12 restore contained exactly 34,882 contiguous balls, one admin and 33 validated foreign keys. The temporary SSH rule was removed. The Windows archive is one encrypted off-host recovery checkpoint. [Recovery procedure](OPERATIONS.md#prompt-14b-operational-checkpoint).
- Published the two previous documentation commits by fast-forward with the GitHub-hosted uptime probe. The hosted check passed, and the operator confirmed receipt of the deliberate failure drill. Public HTTPS, exact health, ordered replay and continuing simulation passed after the production work. The deployed images and their restart counts remained unchanged. Redis AOF and the shared 18-attempt Groq guard were verified without issuing any model requests. Azure for Students spending protection remains On. [Verification](TEST_REPORT.md#prompt-14b-operational-verification).
- Both CI jobs passed on `c5ecfb3`, including the new backup failure and retention test. GitHub showed no automatically scheduled uptime runs by 19:20 UTC on December 28. The workflow schedule was refreshed, and a successful automatic run remains an acceptance check. [Backup CI](https://github.com/GururajVA/krikbuzz-live/actions/runs/52331343504) · [Monitoring](OPERATIONS.md#independent-public-monitoring).

## Prompt 15 — Developer understanding and walkthrough preparation

- Expanded the [developer guide](DEVELOPER_GUIDE.md) into a progressive explanation of the implementation, its invariants and alternatives. The [code walkthrough](CODE_WALKTHROUGH.md) traces ten end-to-end flows and a 20-minute presentation. The [interview bank](INTERVIEW_PREPARATION.md) pairs source-backed answers with follow-ups and common errors. The [learning roadmap](LEARNING_ROADMAP.md) starts with an exact two-hour course and includes local exercises with expected outcomes.
- The single read-only GitHub check at December 28, 2026, 19:32 UTC found no `schedule` runs for the uptime workflow. Prompt 14B's successful manual probe and acknowledged failure drill are distinct evidence. Automatic dispatch remains unverified. [Monitoring checkpoint](OPERATIONS.md#independent-public-monitoring).
- The learning preparation used the repository baseline `6a3d39d`, local code and recorded evidence. All 31 keyless unit tests passed. Production received no deployment changes, restarts or Groq requests from this phase. Developer understanding is demonstrated by the learner's own explanations and exercises. Prompt 16 awaits a separate instruction.

## Prompt 16 — Final handover

- Reviewed the four learning documents from `25b11f0`, corrected chat admission order and clarified the conservative latency bound. The public learning set can be published together. Personal rehearsal records, credentials, and recovery artifacts belong in private storage. [Handover and publication decision](FINAL_HANDOVER.md#learning-material-and-publication-decision).
- On December 28, 2026 UTC, the unchanged public hostname passed trusted HTTPS, exact health, scoring progress, and a six-frame ordered replay matched against HTTP history. Azure reported spending protection On, the Standard static address retained its delete lock, and the API and worker at `bd0264c` and simulator, relay and web at `72818c3` stayed running. This phase made zero Groq verification requests. [Release evidence](FINAL_HANDOVER.md#revisions-and-evidence).
- The initial public handover at `c569002` passed both exact-SHA CI jobs. On December 29 the first observed nightly backup succeeded and passed checksum with minimum sequence 48614. The encrypted off-host restore remains verified through sequence 34882. Two automatic GitHub probes succeeded during the overnight sample. The separate controlled failure notification was verified earlier. Keep reviewing cadence and the actual archive age. [Initial handover CI](https://github.com/GururajVA/krikbuzz-live/actions/runs/52373989264) · [Daily checklist](FINAL_HANDOVER.md#daily-checklist-through-january-31) · [Monitoring evidence](FINAL_HANDOVER.md#monitoring-fallback).

## Pending maintenance and product gaps

- Incorporate any additional official contracts and rubric details. The hosted admin role and protected path are verified. A positive hosted due-tick mutation was intentionally left out of the operational smoke.
- Keep the pilot caps. Complete longer production endurance and broader network coverage as needed. The bounded 50-client latency target has passed through the external ingress.
- Verify external push provider registration and delivery, notification click-through, installation and live speech recognition on supported physical devices. The local persistent Chromium push registration request timed out, and the native microphone denial check succeeded.
- Observe the submitted Azure release through the evaluation period. Inspect daily archive freshness, independent probe history, credits and the recovery point. Host-loss recovery still depends on the age and contents of the latest authorized off-host copy.

## Source-dependent blockers

| Blocked deliverable | Needed input |
| --- | --- |
| Compatibility beyond the supplied HTTP and WebSocket contracts | External evaluator fixtures and any additional canonical examples |
| Detailed point mapping within the confirmed evaluation categories | Official per-criterion and individual bonus allocations |
| Official overrides to the documented T20, prediction and engagement defaults | Additional competition, prediction, chat and extended-feature rules where prescribed |
| Evaluation-period coverage | Actual hosting term and observed availability |
| Verified competition compliance and required disclosures | Official AI-assistance and project-ownership policy, and genuine project evidence |
| Continuous availability and recovery from host loss | Observed uptime through January 31 and a verified recovery path for any events newer than the manual off-host checkpoint |

Independent implementation work may be planned from the current brief in later authorized phases. See [Implementation plan](IMPLEMENTATION_PLAN.md).

## Risk register

| Priority | Risk | Planned control and evidence |
| --- | --- | --- |
| Highest | Unknown contract or weights cause evaluator incompatibility and misplaced effort. | Transcribe and lock supplied external behavior with fixtures. Map rubric criteria before claiming coverage. |
| Highest | Cricket edge cases or retries corrupt innings totals or produce extra deliveries. | Commit state and event together, use unique logical delivery keys, test rule boundaries and compare replay and projection results. |
| Highest | Pub/sub loss, disconnect races, or overloaded gateways leave clients stale. | Use ordered durable replay and reconciliation, bounded buffers, and multi-replica fault and latency tests. |
| Highest | A last-moment prediction arrives after the intended cutoff or a retried settlement counts twice. | Enforce cutoff under shared database coordination, use settlement uniqueness and exercise concurrent boundary scenarios. |
| High | AI returns unsupported facts, saturates infrastructure, or moderation leaks pending content. | Validate evidence, render facts server-side, isolate queues, withhold unapproved chat, and verify timeout, invalid-output and quota paths. |
| High | Native packages and runner, credentials or database differences undermine reproducibility. | Lock package patches, verify Compose and CI builds, and exercise migrations and live configured dependencies. |
| High | Mobile browsers differ in push installation, offline caching and microphone support. | Verify supported platforms on real devices where needed, expose capability and permission states, and distinguish cached data from live. |
| High | Deployment behavior differs under connection spikes, restart or data recovery. | Measure load and lag, validate readiness and graceful shutdown, and test data retention and restoration for the deployment target. |
| Highest | Hosting sleeps, drops idle sockets, or depends on visitor traffic or the developer workstation. | Qualify the hosting plan, verify idle socket behavior and recovery from an externally hosted deployment with zero visitors, and monitor through January 31, 2027 at minimum. |
| High | Provider quotas or cost limits undermine unattended AI delivery. | Review available capacity, set task and spend limits, measure token and request usage, and test safe degradation without disturbing scores. |
| High | Public release is ineligible, exposes credentials or claims unverified behavior. | Use authentic GitHub metadata, review history and artifacts for secrets, and reconcile submitted statements with the release evidence and ownership rules. |
