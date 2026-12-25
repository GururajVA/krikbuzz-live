# Engineering decisions

The table records proposed architecture choices under the original brief and official submission addendum. Decisions that depend on missing source material appear below.

| ID | Decision | Rationale and trade-off |
| --- | --- | --- |
| D01 | Use a pnpm monorepo with independently runnable web, API and worker entry points. | Share types and verification commands while keeping responsibilities clear. Split deployment only where isolation or measured scale warrants it. |
| D02 | Commit the match event, scorecard projection and outbox intent together in PostgreSQL. | A crash cannot acknowledge a score update without durable state. The publisher and consumers handle duplicates, and the event log supports recovery and projection audits. Outbox retries and lag require operational visibility. |
| D03 | Use Redis pub/sub for low-latency updates and PostgreSQL for replay and reconciliation. | All gateway replicas see normal updates, and any replica can restore a client after loss. Reconciliation costs database reads, so batch by active match and bound replay and socket buffers. |
| D04 | Serialize prediction acceptance at the authoritative over boundary and settle idempotently from committed outcomes. | Asynchronous clients and retries cannot accept a late prediction or double count a settlement. Per-match contention must be measured at cutoff, and scoring rules require source confirmation. |
| D05 | Isolate AI in bounded worker queues and render statistics from validated source facts. | Provider delays and failure do not affect the score stream. Evidence binding and restricted fact rendering add validation work and limit what free-form text can claim. |
| D06 | Use stable version lines with exact patches and container tags resolved during bootstrap. | The selected lines fit the required stack. Installation, peer dependency resolution, native bcrypt, Prisma generation, browser dependencies and Docker builds require verification together. See [Architecture](ARCHITECTURE.md#proposed-version-baseline). |
| D07 | Run the deployed services on always-running external infrastructure with supervised workers, durable PostgreSQL outside the application release lifecycle, and simulator startup independent of incoming traffic. | Meets the unattended evaluation requirement and supports recovery after process or infrastructure restart. Continuous compute and durable backups have recurring costs. Hosting selection depends on validated idle WebSocket behavior and coverage through the evaluation period. See [root architecture](../ARCHITECTURE.md). |
| D08 | Bound AI request rates, job retries and provider usage budgets without limiting score processing. | Protects ongoing operation from variable model costs and quotas. Optional work may be deferred according to the agreed requirements, and the UI reflects delays or unavailable outputs accurately. Provider capacity and pricing need verification for the selected environment. |

## Decisions awaiting source or measurements

| Area | Open decision | Dependency |
| --- | --- | --- |
| Public protocol | Exact HTTP operations, WebSocket handshake, ordering and replay behavior, and evaluator examples | Authoritative API contract |
| Cricket semantics | Match formats, roster source, cadence, special delivery rules, tie or no-result policy and retention | Full cricket and simulator requirements |
| Engagement | Prediction rules and leaderboard scope, public and authenticated permissions, chat policy and AI output expectations | Full requirements and rubric |
| Reliability targets | Evaluator workload, percentile and latency bounds, recovery window, storage retention and deployment topology | Official criteria and later load measurements |
| Extended features | Push triggers and permissions, offline retention depths, voice scope and supported devices | Feature specification and scoring categories |
| CI/CD | Eligible public repository, externally hosted deployment target, release workflow and evaluation-period operating budget | Authentic GitHub metadata and organizer time zone, qualified hosting plan, target credentials and authorized deployment scope |
| Submission | Final description, disclosures and candidate walkthrough | Verified release behavior and genuine project history, full rules for AI assistance and project ownership |

When a decision changes, update its rationale and affected requirements, tests and phase status. Preserve the authoritative wording that caused a contract or policy decision.
