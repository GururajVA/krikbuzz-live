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

## Pending

- Incorporate the remaining authoritative API contract and rubric when provided. The health, authentication and M2 match operations are implemented.
- Continue with WebSocket publication and replay, predictions and other fan features on their milestone instructions. The M2 live scoreboard uses HTTP polling. The 50-client WebSocket acceptance check awaits that transport.
- Choose an always-running hosting plan and verify its costs, restart behavior, persistent data and WebSocket settings. Verify the publicly accessible live URL. Validate unattended operation and observe availability through the evaluation period.
- Finalize the submission description against the verified implementation, check its length and line count, and use the synchronized developer guide and actual code for the candidate's technical walkthrough.

## Source-dependent blockers

| Blocked deliverable | Needed input |
| --- | --- |
| Exact HTTP and WebSocket operation and payload definitions | Authoritative API specification and canonical examples |
| Per-criterion test and point mapping, mandatory/good-to-have/bonus split | Official rubric and feature classification |
| Official overrides to the documented T20, prediction and engagement defaults | Additional competition, prediction, chat and extended-feature rules where prescribed |
| Evaluation-period coverage | Actual hosting term and observed availability |
| Verified competition compliance and required disclosures | Official AI-assistance and project-ownership policy, and genuine project evidence |
| Verified deployment operation and uptime | Actual hosting target and budget, deployed URL and recorded observations |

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
