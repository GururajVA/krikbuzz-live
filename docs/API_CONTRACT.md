# API contract

## Status

The health, authentication, match operations and public M3 WebSocket below are implemented. Remaining contract details are pending. The [original brief](REQUIREMENTS.md#original-problem-statement) names the product capabilities and transports and requires exact contract preservation.

## Foundation health operations

| Operation | Response |
| --- | --- |
| `GET /api/health` | HTTP 200 with exactly `{"status":"ok"}`. It checks HTTP process liveness and makes no dependency calls. |
| `GET /api/readiness` | Separate operational check. HTTP 200 with `status: "ready"` when both PostgreSQL and Redis respond. HTTP 503 with `status: "not_ready"` if either is unavailable or during shutdown. Dependency check results are limited to `ok` or `unavailable`. |

The Next.js shell uses a same-origin health bridge. It validates the upstream liveness response against the shared Zod schema and returns HTTP 503 if that upstream is unavailable or invalid. Its API origin is configured only on the server.

## M1 authentication

| Operation | JSON request | Success |
| --- | --- | --- |
| `POST /api/auth/signup` | `{"email":"...","password":"...","name":"..."}` | HTTP 201 with `{"token":"...","user":{"id":"...","email":"...","name":"...","role":"fan"}}` |
| `POST /api/auth/login` | `{"email":"...","password":"..."}` | HTTP 200 with `{"token":"...","user":{"id":"...","email":"...","name":"...","role":"fan"}}`. The role can also be `admin`. |

Emails are trimmed and lowercased. New passwords need at least 12 characters and at most 72 UTF-8 bytes. Signup rejects extra fields and assigns `fan` on the server. Password hashes are excluded from both responses.

Failures use `{"error":{"code":"...","message":"..."}}`. Malformed input returns 400, duplicate signup returns 409 and incorrect login credentials return the same 401 for unknown and known accounts. Redis admission limits each normalized email to 10 attempts and each source address to 100 attempts per operation in a 15-minute window. HTTP 429 carries `Retry-After`. An unavailable rate-limit store returns HTTP 503.

Send the one-hour JWT as `Authorization: Bearer <token>`. `POST /api/matches/:id/simulate` returns HTTP 401 for missing or invalid tokens and HTTP 403 for a current fan.

## M2 matches and deliveries

| Operation | Behavior |
| --- | --- |
| `GET /api/matches` | HTTP 200 `{"matches":[...]}`. Each entry has the stable public `id`, a `cycleId`, `teams`, a `latestBall` snapshot, and `nextDeliveryAt`. `cycleId`, `latestBall` and `nextDeliveryAt` can be `null` before initialization. Team entries contain `id`, `name` and `side` (`HOME` or `AWAY`). |
| `GET /api/matches/:id/balls?since=<seq>` | HTTP 200 `{"balls":[...]}`. `since` is an exclusive nonnegative integer cursor, defaulting to `0` when omitted. The response includes every committed ball through the head observed at request time, in strictly ascending `seq` order, across all innings and cycles. An up-to-date cursor returns `{"balls":[]}`. Unknown matches return 404. Invalid IDs or cursors, including repeated `since`, return 400. |
| `POST /api/matches/:id/simulate` | Admin Bearer token required. No request body. Attempts one due delivery through the automatic simulator's transaction. Returns HTTP 200 `{"ball":{...},"nextDeliveryAt":"..."}` when it commits, or `{"ball":null,"nextDeliveryAt":"..."}` when another attempt has already claimed the current time slot. An unseeded match with no active cycle has `nextDeliveryAt:null`. Unknown matches return 404 to an authenticated admin. |

Each ball includes `matchId`, exact integer `seq`, `cycleId`, `inningsId`, UTC `occurredAt`, the adjudicated `delivery`, a current `innings` summary, `firstInnings` during a chase, `scorecard` and `result`. The delivery records attempt ordinal, over and six-ball position, striker, non-striker, bowler, runs and extras, boundary, dismissal and free-hit status. The scorecard includes batter and bowler figures, partnerships, recent deliveries, target, and nullable current and required rates. The full payload is defined by the [shared schemas](../packages/shared/src/match.ts). On the wire, `seq` is a JSON number constrained to JavaScript's exact integer range. PostgreSQL and the query range use `bigint` internally. The outbox keeps the same sequence as the historical record.

The browser obtains a committed starting score through its same-origin `GET /api/matches` bridge. It then uses that score's sequence to open the WebSocket and advances the score from contiguous ball messages.

## M3 WebSocket score stream

Connect to `/ws?matchId=<id>&since=<seq>`. Both query values are required once. `since` is the last ball the client has applied, or `0` to read the entire stream. Each complete text message contains `{"type":"ball","seq":123,...}`, with the same top-level fields as the HTTP ball snapshot. The server replays every ball above `since` in order, then continues with new balls on the same connection. The public socket accepts no application messages from clients. WebSocket control frames handle heartbeat.

Public score viewing needs no token. Browser `Origin` values must appear in `CORS_ORIGINS`. Native clients can omit `Origin`. Invalid query values receive HTTP 400, unknown matches HTTP 404 and disallowed origins HTTP 403 before upgrade. Following upgrade, a cursor ahead of the committed head or an application message from the client closes with 1008. A restart can close with 1012 and a slow or capacity-limited connection with 1013. On failure reconnect with the most recent applied sequence. Protected HTTP actions continue to require their authorized credentials.

Redis notifications wake the gateway. PostgreSQL determines which committed records belong in each replay and live sequence. Reconnecting to a different API replica uses the same durable cursor. [Replay design](REALTIME.md).

This inventory defines what to locate in the source specification. Capability names are descriptions of user operations. The source will determine which operations are exposed and how they are transported.

| Area | Capabilities named or implied by the brief | Exact details needed |
| --- | --- | --- |
| Account and authentication | M1 signup, login and Bearer roles | Later account actions and WebSocket credential transport |
| Matches and scorecards | M2 listing, historical deliveries and manual due-ball command | Additional filters, archive views or contract fields where prescribed |
| WebSocket updates and recovery | M3 public `/ws` ball stream, ordered replay from `since` and heartbeat | Contract for future protected socket operations and ancillary event streams |
| Predictions | See over windows, submit a prediction and observe the outcome | Methods and paths, payload and response schemas, cutoff semantics, duplicate or edit behavior, validation errors, outcomes and points |
| Leaderboards | Read standings and receive live changes | Required scope, fields, tie-breaking, pagination, revision handling and live event format |
| Fan chat | Submit, moderate and display messages | Input and output schemas, moderation states, permitted visibility, history, limits and notification events |
| AI commentary and summaries | Receive generated output associated with a delivery or innings | Transport or endpoint, identifiers, pending and failure semantics, output shape, language and freshness |
| Grounded Q&A | Ask a match question and receive a grounded answer | Request and response schemas, evidence format, insufficient-data behavior, job status or streaming behavior and limits |
| Push, offline and voice | Subscribe to push and use cached scorecards or voice features where required | Any prescribed subscription and preference endpoints, trigger payloads, cache scope and voice interaction protocol |

## Confirmed behavior and internal adapters

- The public demo match identifier is exactly `demo`. Resolve it to one stable match aggregate before reading current or archived cycle data. Internal innings and prediction window identifiers are unique across cycles.
- Every connected client in the 50-client evaluation must receive each committed ball within 1 second. Resume replays every missed ball in durable ascending order. Internally the public match stream uses an exact integer sequence that survives rollover. Keep precision through the transport mapper and adapt the external cursor spelling and encoding once supplied. See [Real-time design](REALTIME.md).
- Parse and validate wire input in the HTTP or WebSocket adapter. Resolve an authorized principal, validate request and resource scope, invoke a typed use case, and map the resulting read projection or committed decision to the prescribed wire response. [HTTP request lifecycle](ARCHITECTURE.md#http-request-lifecycle).
- Internally a prediction command always binds to one immutable cycle and over window, and the server enforces the deadline. If a supplied contract names only the stable `demo` alias and a repeating over number, clarify how its target window is identified before wiring public writes across rollover. Preserve every prescribed input and behavior.
- Paths, error mappings and WebSocket fields outside the confirmed operations remain source-dependent. Keep internal outcomes, DB keys, Redis channels and proposed client component names independent of the evaluator interface.

## Transcription checklist

For each HTTP operation, record the exact method and case-sensitive path, authorization and headers, path and query constraints, request body, response body and status for each outcome, and any pagination, idempotency or rate-limit semantics. Preserve required and optional fields, field casing, nullability, enum values and units.

For the WebSocket protocol, record the exact upgrade path, authentication, subscription and acknowledgment behavior, client and server message shapes, event types, heartbeat and expiry behavior, ordering and cursor rules, replay and resync exchanges, and close and error semantics. Copy canonical examples when supplied.

Trace each operation and message to the source section and fixed contract tests. Keep internal persistence and worker formats behind the API boundary. When the source leaves behavior undefined, document any approved extension or choice before relying on it in the client or evaluator.
