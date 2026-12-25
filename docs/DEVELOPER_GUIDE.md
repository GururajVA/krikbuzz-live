# Krikbuzz Live developer guide

## Current status

The repository contains planning documentation. The modules and operations below describe the intended design. Module names are responsibilities, and operation labels describe behavior. Implementation paths, function names, commands and test results will be added as they exist.

The planned entry points live under `apps/web` and `apps/api`, pure types and rules under `packages/shared`, and tooling defaults under `packages/config`. Integration, browser and load evidence live under `tests`. [Workspace and dependency boundaries](ARCHITECTURE.md#workspace-and-dependency-boundaries).

## Modules and important operations

| Module | Responsibility | Planned operations |
| --- | --- | --- |
| Web match centre | Render mobile scorecard and engagement flows with TanStack Query server state and Zustand connection and UI state. | Load the initial scorecard, apply ordered live updates, resume from the last applied cursor, and surface pending, stale or failed views. |
| Express API and WebSocket gateway | Enforce transport contracts, validate inputs and authorize each protected action or subscription. | Resolve the authenticated identity, read a consistent snapshot, register a subscription, replay missed events and hand off to live updates. |
| Cricket rules and simulator | Advance persisted fixtures independently of visitors and calculate match outcomes. | Select the next due delivery, reduce it into score and innings state, commit the delivery and roll over to the next fixture. |
| Persistence and outbox relay | Store authoritative match events and domain writes in PostgreSQL and publish or schedule work after commit. | Append and project atomically, claim pending work, retry each destination independently and reconcile incomplete work after restart. |
| Predictions and rankings | Enforce over windows and calculate results from committed match facts. | Validate and record an eligible prediction, close its window, settle it once and publish a committed leaderboard revision. |
| AI and moderation workers | Run bounded Gemini or Groq tasks for moderation, commentary, answers and innings summaries. | Load the source facts, call the provider under task limits, validate evidence and persist the result or failure state. Publish only approved chat. |
| Client extensions | Offer required push, offline scorecard and voice flows within browser capabilities. | Manage opt-in push subscriptions, display timestamped public cached scorecards and pass voice input through the supported match Q&A flow. |

## Request and event flows

### Fixture to scorecard

1. The scheduler reads due fixtures from persisted state at startup and during operation. It advances independently of page requests and socket connections.
2. A worker coordinates writes per match, checks the expected simulation position and applies the scoring reducer. One PostgreSQL transaction inserts the delivery event, updates the scorecard and lifecycle state, and records the outbox intent. A unique logical delivery key makes an already committed delivery identifiable on retry.
3. The relay wakes WebSocket gateways through Redis and dispatches asynchronous work independently. It records destination progress and resumes incomplete dispatch from PostgreSQL after disruption. Consumers deduplicate by stable identity because a send can succeed before its progress record is saved.
4. The client updates scorecards from ordered events. Operational telemetry distinguishes database commit latency, relay lag and client application latency.

The scoring reducer tracks the event cursor, delivery attempt and legal ball count separately. This keeps replay ordering independent of how an over counts deliveries. Verify edge cases against the applicable competition rules and compare a rebuilt scorecard with the transactional projection.

For a demo rollover, trace the stable match aggregate and `demo` public ID to the new `match_cycles` record and distinct innings records. The score cursor continues even when inning and over ordinals restart. Walk through a wide, no-ball, end-of-over strike swap and chase-ending extra using the [worked cricket examples](CRICKET_RULES.md#worked-examples). Match each transition to transaction and uniqueness constraints in the [data model](DATA_MODEL.md).

### Scorecard read and WebSocket recovery

A snapshot pairs the scorecard with the cursor from the same database view. On subscription, the gateway starts buffering live notices before it captures the replay boundary from the primary. It reads committed events after the client's cursor through that boundary, drains buffered events in order and deduplicates overlaps. The same writer owns both paths. On an open connection, periodic reconciliation and subscriber recovery address missing notices even if a later event never arrives. Buffer limits prevent slow subscribers from exhausting memory, and cursor resync behavior follows the supplied contract. Public and private data visibility must be consistent across snapshots, replay and live delivery. For the 50-client run, trace a specific committed ball to all 50 complete-message receipts, independently of UI rendering. [Real-time acceptance](REALTIME.md#acceptance-verification).

### Prediction submission and settlement

The API validates identity, authorization and the payload. In the write transaction it takes a shared lock on the same over row that simulation locks exclusively at its first attempt and end. Read the database wall clock after acquisition and reject a new prediction at or after cutoff. Unique `(over_id, user_id)` makes the choice immutable and an identical retry a no-write read. Settlement uses committed over facts and a unique settlement identity, so concurrent workers and retries cannot count a prediction twice. Publish the ranking revision only when the whole over is finalized.

### Grounded AI and private moderation

Background jobs bind to a committed delivery, innings or match snapshot. They retrieve the necessary structured facts, apply provider deadlines and cost controls, and validate proposed evidence before presenting output. Statistics and cricket outcomes are rendered from verified facts. Commentary and Q&A communicate unavailable or insufficient evidence accurately. Moderation keeps pending and rejected messages private across history, replay and live delivery. AI delays, quota exhaustion and provider outages leave simulation and scoring operational.

## Significant decisions and trade-offs

| Decision | What to understand |
| --- | --- |
| Durable event log and transactional projection | A single commit supports fast reads and ordered recovery. Projection reconciliation tests provide evidence that the two representations agree. |
| Redis fan-out with PostgreSQL replay | Redis reduces live delivery latency. Durable replay and reconciliation add database work and keep clients recoverable after notification loss. |
| Server-side prediction coordination | Serializing eligibility at the over boundary makes acceptance consistent and can increase lock contention near the cutoff. |
| Separate provider work | Queue limits, deadlines, retry controls and spend monitoring protect scoring and keep downstream failure visible. Evidence validation limits which generated claims can be published. |
| Always-on remote hosting | An unattended simulator and stable WebSocket service require externally hosted processes with automatic restart and durable database storage across releases. This introduces hosting, monitoring, and provider costs to track through the evaluation period. |
| Server trust boundaries | Validate and authorize on every protected HTTP or WebSocket path. Keep provider credentials and session secrets server-side, redact logs and use safe examples for public configuration. Session transport and cross-origin policy follow the confirmed contract. |

See the [architecture](../ARCHITECTURE.md), [design decisions](DECISIONS.md) and [API contract](API_CONTRACT.md).

For interview preparation, explain why the application uses a primary replay head instead of Redis delivery order, how one over can accept independent users under shared locks, how the relay survives a crash between publication and acknowledgment, and why a slow or failing provider cannot affect simulation. Use the implementation's eventual source locations and measured results to support these explanations.

## Failure scenarios and debugging

Use fixture, event cursor, prediction window or job identifiers to correlate evidence without recording secrets or private content. The steps below describe what to inspect once the corresponding diagnostics exist.

| Symptom | Diagnostic sequence |
| --- | --- |
| Simulation stalls without viewers or after a restart | Check scheduler health, the next due fixture, the last committed delivery and database connectivity. Verify that the worker starts with the service and reuses the persisted position. Confirm autonomous progress from an external observer. |
| Scorecard skips, repeats or appears stale | Compare the client's last applied cursor with the gateway replay boundary and database high-water mark. Inspect relay progress, Redis subscriber reconnects and buffer limits. Confirm that scorecard state converges after replay. |
| A boundary prediction is rejected or a leaderboard entry repeats | Compare the persisted cutoff and window-close event with the server decision under the database lock. Check uniqueness, worker retries and the committed settlement. Use the browser countdown as a display diagnostic. |
| Commentary stalls or chat stays pending | Inspect durable job state, queue depth, evidence validation and provider errors. Check quotas, configured cost limits and bounded retries. Verify that the score continues and pending chat remains private. |
| A release breaks live connections or appears to lose data | Check external HTTPS and WebSocket access, restarts and migration status. Compare database identity and pre-release records against the deployed service. Use the documented recovery or rollback path after it exists. |
| A private value appears in output | Isolate the affected path. Review secret injection, response and log redaction, and public repository checks. Rotate any credential that was exposed and verify the corrected path before release. |

## Source and verification references

Use the [implementation plan](IMPLEMENTATION_PLAN.md) to identify when each module lands and the [test matrix](TEST_MATRIX.md) to find its required evidence. The [progress log](PROGRESS.md) records completed work and verified outcomes.

After each phase, add a repository-relative link to the real entry point or module, the important function or symbol, its relevant test and any applicable diagnostic command. Explain the transaction or invariant it enforces, how failures are handled and the trade-off behind significant changes. Update references when the code moves.

For technical interview preparation, walk through the actual code for a match delivery, a reconnect, a prediction at cutoff, and a provider outage. Practice explaining how to reproduce and diagnose each case using recorded evidence. Base the three-line submission description on verified work, keep proposed improvements separate from completed scope, and follow the competition's rules on AI assistance and project ownership.
