# Krikbuzz Live agent instructions

Krikbuzz Live is a mobile-first, simulated cricket match centre. Follow the user's current phase instruction and inspect the workspace and relevant code before editing. Phase status and blockers live in [Progress](docs/PROGRESS.md).

## Project context

| File | Use |
| --- | --- |
| [README](README.md) | Project overview, status and submission information |
| [Requirements](docs/REQUIREMENTS.md) | Original brief, official submission addendum, evaluation gaps and provisional assumptions |
| [API contract](docs/API_CONTRACT.md) | Status of the authoritative HTTP and WebSocket interface and the fields needed to finish it |
| [Architecture](ARCHITECTURE.md) | Proposed system design and unattended deployment architecture |
| [Architecture detail](docs/ARCHITECTURE.md) | Detailed service boundaries, data flows, reliability controls and version baseline |
| [Data model](docs/DATA_MODEL.md) | ER diagram, relational constraints, replay identity and transaction boundaries |
| [Cricket rules](docs/CRICKET_RULES.md) | Simplified T20 and provisional prediction and settlement policies |
| [Real-time design](docs/REALTIME.md) | WebSocket lifecycle, no-gap replay and the all-pair 50-client acceptance test |
| [Capacity and deployment](docs/CAPACITY.md) | Scaling assumptions, host topology and unattended operation |
| [Deployment runbook](docs/DEPLOYMENT.md) | Hosting decision, production rollout, public acceptance, backups and recovery |
| [Operations](docs/OPERATIONS.md) | Unattended supervision, monitoring, sequence-safe recovery and release evidence |
| [Hosting costs](docs/HOSTING_COSTS.md) | Current vendor terms, capacity model and AI spend estimates |
| [Engagement pipelines](docs/ENGAGEMENT.md) | Grounded AI, commentary and chat workflows |
| [Security](docs/SECURITY.md) | Trust boundaries, threat controls and security verification |
| [Implementation plan](docs/IMPLEMENTATION_PLAN.md) | Phase order, dependencies and evidence to collect |
| [Decisions](docs/DECISIONS.md) | Decision rationale and trade-offs |
| [Test matrix](docs/TEST_MATRIX.md) | Requirement coverage and verification evidence |
| [Developer guide](docs/DEVELOPER_GUIDE.md) | Implementation walkthrough, source references, debugging and interview preparation |

The original problem statement, official submission addendum, and supplied contract and rubric govern the project together. Preserve prior requirements and implementation as new material arrives. Record decisions as provisional where the source is silent. Keep missing endpoints, payloads, scoring rules and point allocations open until the authoritative material settles them. Document the stack the project uses.

## Implementation rules

- Preserve exact public API behavior. Run authentication, authorization, Zod validation and prediction locking on the server. Keep provider keys, database credentials and server secrets out of client payloads, bundles and logs.
- Store match events and authoritative state in PostgreSQL. Derive scorecards, prediction results and rankings from persisted facts. Design ordered replay, duplicate handling, worker retries and concurrent writes as part of the normal flow.
- Preserve the stable public ID `demo` and never restart its score-stream sequence at rollover. Bind writes to immutable fixture, innings and window identities. Verify ascending replay and every connected client-ball pair under the 50-client threshold.
- Keep model calls off match simulation and scoreboard delivery. Ground AI output in committed match facts and render statistics from verified data. Use working services for mandatory features and show accurate degraded states on failure.
- Build mobile-first, accessible flows with loading, empty, error and success states. Keep code modular, typed and reusable. Prefer existing code and dependencies where they meet the requirement.
- Add meaningful tests with each feature. Preserve existing behavior and assertions. Verify through real entry points before claiming a feature works. Prioritize mandatory scope before bonus work.
- End each authorized phase with the relevant verification evidence and updated progress and decisions. Use focused Git commits with meaningful messages when repository access is available.

## Submission and developer understanding

- Maintain `README.md`, substantive `ARCHITECTURE.md`, `AGENTS.md`, `GEMINI.md`, `.env.example` and `.gitignore` at the repository root. Keep the example environment file safe to publish and credentials out of the public tree, history, logs and generated artifacts.
- Evaluate hosting for unattended operation through at least January 31, 2027. Require always-running server processes, supported persistent WebSockets, boot-time simulator recovery, automatic restart and persistent PostgreSQL data across releases. Keep production independent of the developer's computer and visitor traffic.
- Isolate AI quotas and costs from scoring. Verify rate-limit and exhaustion behavior, recover within budget, and expose honest AI feature availability.
- Verify the public GitHub repository's genuine creation timestamp against the official cutoff after December 21, 2026, at 12 AM. Preserve actual Git history and document only truthful ownership and test evidence.
- Verify the public live URL and the final three-line project description of at most 600 characters. Describe what the verified application does, how it was built and what would be improved next.
- Explain significant implementation decisions, algorithms, database transactions, concurrency and security mechanisms as they are introduced. Update the developer guide with actual modules, routines, source references, failure modes, debugging and trade-offs before closing each implementation phase.
- Use the guide to support the candidate's own understanding for the AI technical interview. Follow the competition's AI-assistance and project-ownership rules and keep any required disclosure accurate.
