# Engineering decisions

The table records proposed architecture choices under the original brief and official submission addendum. Decisions that depend on missing source material appear below.

| ID | Decision | Rationale and trade-off |
| --- | --- | --- |
| D01 | Use a pnpm monorepo with independently runnable web, API and worker entry points. | Share types and verification commands while keeping responsibilities clear. Split deployment only where isolation or measured scale warrants it. |
| D02 | Commit the match event, scorecard projection and outbox intent together in PostgreSQL. | A crash cannot acknowledge a score update without durable state. The publisher and consumers handle duplicates, and the event log supports recovery and projection audits. Outbox retries and lag require operational visibility. |
| D03 | Use Redis pub/sub for low-latency updates and PostgreSQL for replay and reconciliation. | All gateway replicas see normal updates, and any replica can restore a client after loss. Reconciliation costs database reads, so batch by active match and bound replay and socket buffers. |
| D04 | Coordinate prediction acceptance with a shared over row lock and first attempt or terminal change with an exclusive lock. Read the deadline from the database after lock acquisition. | Independent users can submit concurrently. A unique key resolves same-user races, while the terminal transition and idempotent settlement protect the result. Measure contention near cutoff and keep transactions short. |
| D05 | Isolate AI in bounded worker queues and render statistics from validated source facts. | Provider delays and failure do not affect the score stream. Evidence binding and restricted fact rendering add validation work and limit what free-form text can claim. |
| D06 | Use stable version lines with exact patches and container tags resolved during bootstrap. | The selected lines fit the required stack. Installation, peer dependency resolution, native bcrypt, Prisma generation, browser dependencies and Docker builds require verification together. See [Architecture](ARCHITECTURE.md#proposed-version-baseline). |
| D07 | Run the deployed services on always-running external infrastructure with supervised workers, durable PostgreSQL outside the application release lifecycle, and simulator startup independent of incoming traffic. | Meets the unattended evaluation requirement and supports recovery after process or infrastructure restart. Continuous compute and durable backups have recurring costs. Hosting selection depends on validated idle WebSocket behavior and coverage through the evaluation period. See [root architecture](../ARCHITECTURE.md). |
| D08 | Bound AI request rates, job retries and provider usage budgets without limiting score processing. | Protects ongoing operation from variable model costs and quotas. Optional work may be deferred according to the agreed requirements, and the UI reflects delays or unavailable outputs accurately. Provider capacity and pricing need verification for the selected environment. |
| D09 | Give `demo` one immutable match aggregate and monotonic transactional score sequence. Give every cycle and innings a new UUID. | One cursor recovers across fixture rollover without mixing identities or polluting cycle standings. The stream must remain queryable through evaluation. |
| D10 | Register eligible sessions before sampling the primary boundary. Use a single ordered writer and periodic tail repair. | Catches overlapping replay and live events and repairs a lost final Redis notice. Uses bounded buffers and coalesced primary reads. |
| D11 | Use versioned simplified T20 and upcoming-over buckets. Provisional points are 10 for exact, 5 adjacent, 0 otherwise. Void incomplete overs. | Keeps the reducer auditable and avoids grading a partially observed over. Keep policy versions on durable state and update decisions when official specifics arrive. See [Cricket and prediction rules](CRICKET_RULES.md). |
| D12 | Derive per-cycle leaderboards from finalized settlements and cache by cycle revision. | Fully rebuildable standings and a small coordination record cost an aggregate query per new revision. A measured hot query can justify a transactional projection before large-scale launch. |
| D13 | Use separate public score, approved-chat and auxiliary notification streams. | Moderation and AI cannot create score gaps or consume the score row lock. Secondary streams need their own scoped ordering or cache refresh semantics. |
| D14 | Measure every client-ball pair from committed fact to complete socket receipt. Treat 100,000 fans as a sizing and load-validation case. | Conservative commit bracketing makes the 50-client target testable without misreporting commit or UI delay. Higher capacity depends on measured resource budgets and failure behavior. |

## Decisions awaiting source or measurements

| Area | Open decision | Dependency |
| --- | --- | --- |
| Public protocol | Exact HTTP operations, WebSocket handshake, ordering and replay behavior, and evaluator examples | Authoritative API contract |
| Cricket semantics | Exact fixture input, cadence and any required exceptions to the simplified T20 design | Full cricket and simulator requirements where prescribed |
| Engagement | Official overrides to the proposed prediction and leaderboard policy, public and authenticated permissions, chat policy and AI output expectations | Full requirements and rubric |
| Reliability targets | Evaluator fixtures and wire protocol, production retention beyond evaluation, measured gateway density and deployment topology | Exact contract and later load measurements. The 50-client delivery and exact replay targets are fixed. |
| Extended features | Push triggers and permissions, offline retention depths, voice scope and supported devices | Feature specification and scoring categories |
| CI/CD | Eligible public repository, externally hosted deployment target, release workflow and evaluation-period operating budget | Authentic GitHub metadata and organizer time zone, qualified hosting plan, target credentials and authorized deployment scope |
| Submission | Final description, disclosures and candidate walkthrough | Verified release behavior and genuine project history, full rules for AI assistance and project ownership |

When a decision changes, update its rationale and affected requirements, tests and phase status. Preserve the authoritative wording that caused a contract or policy decision.
