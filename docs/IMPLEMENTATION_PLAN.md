# Implementation plan

Phase 0 establishes context. The user's next development-phase instruction starts implementation. Reorder later work if the official rubric makes a dependency or priority clearer.

| Phase | Scope | Exit evidence |
| --- | --- | --- |
| 0. Project context | Capture the supplied brief, contract and rubric gaps, design constraints, version baseline and provisional test coverage. | All nine context files exist, cross-references resolve, and open inputs and phase status are recorded. |
| 1. Workspace and contract | Bootstrap the pnpm workspace, TypeScript checks, Compose infrastructure, migrations and GitHub Actions verification. Transcribe the official contract and rubric when available. Establish server-side session and validation boundaries according to the contract. | Reproducible dependency resolution and builds, working infrastructure health checks, migration smoke test, and testable auth and contract fixtures for approved interfaces. |
| 2. Scoring and simulation | Implement the cricket reducer, fixtures, simulation scheduling, event persistence, scorecard projection and outbox. | Deterministic rule tests, verified scorecard parity, rollover and recovery across worker restart, and no duplicate committed deliveries under concurrent scheduling. |
| 3. Live match centre | Implement native WebSockets, Redis fan-out, coordinated replay and gap repair, plus the mobile match and scorecard experience. | Playwright verifies score and reconnect states. Multi-replica tests prove ordered recovery and convergence. Record WebSocket load and latency results under a documented workload. |
| 4. Predictions and leaderboards | Implement confirmed prediction windows, cutoff, settlement, rankings and live revisions. | Integration tests exercise deadline races, retry safety and rebuilding rankings. Browser tests verify submit, lock, settle and live rank changes. |
| 5. Grounded AI and fan chat | Add provider adapters, isolated workers, moderation, ball commentary, match Q&A and innings summaries. | Worker tests cover failures and grounded output. Authorized live provider smoke tests demonstrate actual model output using committed facts. Score updates continue through provider failure. |
| 6. Push, offline and voice | Deliver required mobile extensions in the order indicated by the rubric. Exercise browser support, consent, stale cache and degraded paths. | Offline reload and reconnection tests. End-to-end notification receipt and voice interaction verified on supported targets. Text and permission states exercised. |
| 7. Evaluation and release verification | Re-run the full [test matrix](TEST_MATRIX.md), validate deployment configuration and perform capacity and failure-recovery checks. Complete delivery evidence and any confirmed bonus items in priority order once the core is verified. | Traceability from rubric to evidence, reproducible Compose startup, regression and load reports, known limitations, and release verification for the authorized target. |

## Dependencies

- Exact public HTTP and WebSocket behavior needs the authoritative contract. Internal domain, reliability and infrastructure work can progress independently when its phase is authorized.
- Competition-specific scoring and prediction behavior need the applicable rules. Model adapters need test credentials for live-provider evidence. Push and voice need real supported environments for device verification.
- The rubric determines whether parts of phase 6 count as core or bonus. Confirmed core items take precedence across phases. The checklist records evidence for each implemented capability.

## Phase closeout

Review source requirements before a phase. Implement and test in small commits, rerun relevant existing checks, and record the commands, outcomes and remaining risks in [Progress](PROGRESS.md). Update [Decisions](DECISIONS.md) when assumptions change and [Test matrix](TEST_MATRIX.md) when evidence becomes available.
