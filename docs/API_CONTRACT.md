# API contract

## Status

Awaiting the authoritative contract. The [original brief](REQUIREMENTS.md#original-problem-statement) names the product capabilities and the transports and requires exact contract preservation. It supplies no route definitions, request or response payloads, WebSocket envelope, authentication transport, status codes or sample exchanges.

This inventory defines what to locate in the source specification. Capability names are descriptions of user operations. The source will determine which operations are exposed and how they are transported.

| Area | Capabilities named or implied by the brief | Exact details needed |
| --- | --- | --- |
| Account and authentication | Establish identity and authorize protected actions | Methods and paths, supported account actions, JWT delivery and lifetime rules, HTTP and WebSocket credentials, error codes |
| Matches and scorecards | Discover simulated matches and read current or historical scorecards and deliveries | Methods and paths, filters, match identifiers, paging or cursors, scorecard and delivery schemas, status values |
| WebSocket updates and recovery | Receive live events, reconnect and recover missed data | Upgrade URL, origin and auth rules, subscription messages, event names and payloads, cursor scope and encoding, ordering, heartbeats, close codes, replay limits and resync behavior |
| Predictions | See over windows, submit a prediction and observe the outcome | Methods and paths, payload and response schemas, cutoff semantics, duplicate or edit behavior, validation errors, outcomes and points |
| Leaderboards | Read standings and receive live changes | Required scope, fields, tie-breaking, pagination, revision handling and live event format |
| Fan chat | Submit, moderate and display messages | Input and output schemas, moderation states, permitted visibility, history, limits and notification events |
| AI commentary and summaries | Receive generated output associated with a delivery or innings | Transport or endpoint, identifiers, pending and failure semantics, output shape, language and freshness |
| Grounded Q&A | Ask a match question and receive a grounded answer | Request and response schemas, evidence format, insufficient-data behavior, job status or streaming behavior and limits |
| Push, offline and voice | Subscribe to push and use cached scorecards or voice features where required | Any prescribed subscription and preference endpoints, trigger payloads, cache scope and voice interaction protocol |

## Transcription checklist

For each HTTP operation, record the exact method and case-sensitive path, authorization and headers, path and query constraints, request body, response body and status for each outcome, and any pagination, idempotency or rate-limit semantics. Preserve required and optional fields, field casing, nullability, enum values and units.

For the WebSocket protocol, record the exact upgrade path, authentication, subscription and acknowledgment behavior, client and server message shapes, event types, heartbeat and expiry behavior, ordering and cursor rules, replay and resync exchanges, and close and error semantics. Copy canonical examples when supplied.

Trace each operation and message to the source section and fixed contract tests. Keep internal persistence and worker formats behind the API boundary. When the source leaves behavior undefined, document any approved extension or choice before relying on it in the client or evaluator.
