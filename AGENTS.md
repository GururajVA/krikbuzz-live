# Krikbuzz Live agent instructions

Krikbuzz Live is a mobile-first, simulated cricket match centre. Follow the user's current phase instruction and inspect the workspace and relevant code before editing. Phase status and blockers live in [Progress](docs/PROGRESS.md).

## Project context

| File | Use |
| --- | --- |
| [Requirements](docs/REQUIREMENTS.md) | Original brief, confirmed scope, evaluation gaps and provisional assumptions |
| [API contract](docs/API_CONTRACT.md) | Status of the authoritative HTTP and WebSocket interface and the fields needed to finish it |
| [Architecture](docs/ARCHITECTURE.md) | Proposed service boundaries, data flows, reliability controls and version baseline |
| [Implementation plan](docs/IMPLEMENTATION_PLAN.md) | Phase order, dependencies and evidence to collect |
| [Decisions](docs/DECISIONS.md) | Decision rationale and trade-offs |
| [Test matrix](docs/TEST_MATRIX.md) | Requirement coverage and verification evidence |

The original problem statement and supplied contract and rubric govern the project. Preserve them when new source material arrives. Record decisions as provisional where the source is silent. Keep missing endpoints, payloads, scoring rules and point allocations open until the authoritative material settles them. Follow the mandated stack.

## Implementation rules

- Preserve exact public API behavior. Run authentication, authorization, Zod validation and prediction locking on the server. Keep provider keys, database credentials and server secrets out of client payloads, bundles and logs.
- Store match events and authoritative state in PostgreSQL. Derive scorecards, prediction results and rankings from persisted facts. Design ordered replay, duplicate handling, worker retries and concurrent writes as part of the normal flow.
- Keep model calls off match simulation and scoreboard delivery. Ground AI output in committed match facts and render statistics from verified data. Use working services for mandatory features and show accurate degraded states on failure.
- Build mobile-first, accessible flows with loading, empty, error and success states. Keep code modular, typed and reusable. Prefer existing code and dependencies where they meet the requirement.
- Add meaningful tests with each feature. Preserve existing behavior and assertions. Verify through real entry points before claiming a feature works. Prioritize mandatory scope before bonus work.
- End each authorized phase with the relevant verification evidence and updated progress and decisions. Use focused Git commits with meaningful messages when repository access is available.
