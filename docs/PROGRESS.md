# Project progress

## Phase 0 complete — documentation only

- Inspected the generated workspace and its ancestor project instructions. The starting workspace contained empty `work/` and `outputs/` directories and had no Git repository.
- Preserved the supplied brief and documented all named features, stack requirements, engineering constraints and evaluation totals.
- Recorded missing source material in the contract and requirements documents. Added a provisional architecture, version baseline, phase plan, risk register and requirement-to-test map.
- Wrote the shared instructions for future coding-agent sessions. Application work awaits the user's next phase instruction.
- Verified the nine-file inventory, internal links and anchors, all 20 original engineering rules, and test-matrix coverage for all 20 project requirement IDs.

## Pending

- Incorporate the authoritative API contract and rubric when provided.
- Begin Phase 1 after the next development-phase instruction. Dependency installation, application behavior and end-to-end compatibility have yet to be verified.

## Source-dependent blockers

| Blocked deliverable | Needed input |
| --- | --- |
| Exact HTTP and WebSocket operation and payload definitions | Authoritative API specification and canonical examples |
| Per-criterion test and point mapping, mandatory/good-to-have/bonus split | Official rubric and feature classification |
| Definitive simulator, prediction and engagement policy | Additional competition, prediction, chat and extended-feature rules where prescribed |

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
