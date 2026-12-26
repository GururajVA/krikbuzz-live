# API contract

## Status

The evaluator can use the following required operations with the request and response shapes in this document.

- `GET /api/health`, `POST /api/auth/signup` and `POST /api/auth/login`
- `GET /api/matches`, `GET /api/matches/:id/balls?since=<seq>` and `POST /api/matches/:id/simulate`
- `POST /api/matches/:id/predictions`, `GET /api/matches/:id/leaderboard`, `POST /api/matches/:id/chat` and `POST /api/matches/:id/ask`
- `/ws?matchId=<id>&since=<seq>` and its ordered JSON ball messages

The other routes, optional headers and auxiliary frames support the application. The external evaluator's fixtures and any additional canonical examples remain unavailable. [Original brief and scope](REQUIREMENTS.md).

## Foundation health operations

| Operation | Response |
| --- | --- |
| `GET /api/health` | HTTP 200 with exactly `{"status":"ok"}`. It checks HTTP process liveness and makes no dependency calls. |
| `GET /api/readiness` | Separate operational check. HTTP 200 with `status: "ready"` when both PostgreSQL and Redis respond. HTTP 503 with `status: "not_ready"` if either is unavailable or during shutdown. Dependency check results are limited to `ok` or `unavailable`. |
| `GET /api/score-readiness` | HTTP 200 `{"status":"ready"}` when PostgreSQL is available and the API is accepting connections. HTTP 503 `{"status":"not_ready"}` if PostgreSQL is unavailable or the process is draining. The production proxy uses this check to keep public scores routable during Redis recovery. |

The Next.js shell uses a same-origin health bridge. It validates the upstream liveness response against the shared Zod schema and returns HTTP 503 if that upstream is unavailable or invalid. Its API origin is configured only on the server.

## M1 authentication

| Operation | JSON request | Success |
| --- | --- | --- |
| `POST /api/auth/signup` | `{"email":"...","password":"...","name":"..."}` | HTTP 201 with `{"token":"...","user":{"id":"...","email":"...","name":"...","role":"fan"}}` |
| `POST /api/auth/login` | `{"email":"...","password":"..."}` | HTTP 200 with `{"token":"...","user":{"id":"...","email":"...","name":"...","role":"fan"}}`. The role can also be `admin`. |
| `GET /api/auth/me` | Bearer authorization | HTTP 200 with `{"user":{"id":"...","email":"...","name":"...","role":"admin"}}`. The role is read from PostgreSQL and may also be `fan`. Missing or invalid credentials return HTTP 401. |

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

History captures a finite boundary and streams it using keyset pagination. If the API process has exhausted its 32 active history slots, it returns HTTP 503 `HISTORY_BUSY` and `Retry-After: 1`. If a connection is interrupted mid-stream, retry the full request using the last successfully applied cursor.

The browser obtains a committed starting score through its same-origin `GET /api/matches` bridge. It then uses that score's sequence to open the WebSocket and advances the score from contiguous ball messages.

## M3 WebSocket score stream

Connect to `/ws?matchId=<id>&since=<seq>`. Both query values are required once. `since` is the last ball the client has applied, or `0` to read the entire stream. Each complete text message contains `{"type":"ball","seq":123,...}`, with the same top-level fields as the HTTP ball snapshot. The server replays every ball above `since` in order, then continues with new balls on the same connection. The public socket accepts no application messages from clients. WebSocket control frames handle heartbeat.

Public score viewing needs no token. Browser `Origin` values must appear in `CORS_ORIGINS`. Native clients can omit `Origin`. Invalid query values receive HTTP 400, unknown matches HTTP 404 and disallowed origins HTTP 403 before upgrade. Following upgrade, a cursor ahead of the committed head or an application message from the client closes with 1008. A restart can close with 1012 and a slow or capacity-limited connection with 1013. On failure reconnect with the most recent applied sequence. Protected HTTP actions continue to require their authorized credentials.

G1 uses Redis notifications to wake the gateways across replicas. PostgreSQL determines which committed records belong in each replay and live sequence. Reconnecting to a different API replica uses the same durable cursor. [Replay design](REALTIME.md).

## M4 predictions and leaderboard

| Operation | Request and response |
| --- | --- |
| `POST /api/matches/:id/predictions` | Fan Bearer token and exact JSON `{"innings":1,"over":5,"bucket":"6-10"}`. Innings is 1 or 2, over is 1–20, and bucket is `0-5`, `6-10` or `11+`. HTTP 201 returns `{prediction:{id,window,bucket,points:null}}`. |
| `GET /api/matches/:id/predictions` | HTTP 200 `{cycle,windows:[...],picks:[...]}`. A window has `id`, `cycle`, `innings`, `over` and `status`. Lists open windows including eligible first-over previews. A valid Bearer token adds up to ten of the caller's most recently accepted picks for this match, starting with the previous fixture and including any accepted next-fixture preview. Guest reads return `picks:[]`. |
| `GET /api/matches/:id/leaderboard` | Public HTTP 200 `{cycle,leaderboard:[...]}` for the current fixture. Entries have `userId`, `name`, `points`, `rank`, `correctPredictions`, `settledPredictions`, and `accuracy` as a percentage. |

The three-field body is sufficient for an eligible over, including when its coordinates repeat after rollover. The server resolves the window in the current fixture. After the current fixture finishes, `(innings: 1, over: 1)` resolves to the upcoming opener until its first attempted delivery. The web app can send optional `If-Match: "<window-id>"` using the ID from `GET /predictions`. This binds a selection to a specific advertised window, including an early opener preview. Numeric coordinates alone carry no fixture identity, so an old body-only request with matching coordinates is subject to the eligibility and duplicate rules of the resolved window.

Validation returns 400, a missing or invalid token returns 401, and an admin role attempting to submit returns 403. Unknown matches return 404. An open-window repeat returns 409 `DUPLICATE_PREDICTION`. Started and completed overs reject submissions, with `PREDICTION_LOCKED` for a resolved locked, ready or settled window. An unavailable over returns 409 `PREDICTION_NOT_OPEN`. A cancelled window, mismatched window ID or explicit window from an earlier fixture returns 409 `STALE_PREDICTION_WINDOW`. [Wire schemas](../packages/shared/src/predictions.ts) · [Scoring and tie rules](CRICKET_RULES.md#over-predictions-and-ranking).

`/ws` interleaves independent prediction messages without changing ball `seq`. `prediction_settlement` carries `{type,matchId,revision,cycle,innings,over,status,runs,actualBucket}` for scored or cancelled picks. A scored window also emits `leaderboard_update` with `{type,matchId,revision,cycle}`. Both share the same auxiliary revision and expose aggregate facts only. Consumers refresh the public leaderboard and any authenticated personal picks. On join, the gateway can send the latest auxiliary revision. The `since` cursor remains exclusively for balls.

## M5 fan chat

| Operation | Request and response |
| --- | --- |
| `POST /api/matches/:id/chat` | Fan or admin Bearer token and exact JSON `{"text":"..."}`. Text is trimmed and must contain 1–280 Unicode code points. HTTP 201 returns `{"message":{...}}` after the approved row commits. |
| `GET /api/matches/:id/chat?before=<seq>&limit=<n>` | Public HTTP 200 `{"messages":[...],"nextBefore":null}`, with a numeric `nextBefore` when older entries exist. Both inputs are optional. Defaults to the newest 30 messages and supports 1–100 per page. Each page is in ascending sequence order. Pass the returned cursor as the next exclusive `before` to load older entries. |

A message contains `matchId`, `seq`, `authorName`, `text` and UTC `createdAt`. `seq` identifies one approved message within the stable public match room across fixture cycles. The response excludes email, user ID and moderation internals. Render text and author names as plain text.

An optional UUID `Idempotency-Key` lets a client retry a send safely. An approved retry with the same normalized text returns HTTP 200 and the original message. Reusing the key with different text returns 409 `CHAT_IDEMPOTENCY_CONFLICT`. A duplicate still under review returns 409 `CHAT_REQUEST_IN_PROGRESS` with `Retry-After: 1`. Keys are scoped to the sender and match. Two requests without a key are separate attempts even when their text matches.

Invalid input returns 400, missing or invalid tokens return 401 and unknown rooms return 404. Five authenticated attempts per room are admitted per user in each rolling ten seconds, including rejected text and retries. HTTP 429 `CHAT_RATE_LIMITED` carries `Retry-After` in whole seconds. A known moderation rejection returns HTTP 422 `CHAT_REJECTED`. HTTP 503 `CHAT_MODERATION_UNAVAILABLE` with `Retry-After: 2` covers a missing, timed-out, overloaded or invalid provider, provider failures and exhaustion of the shared request budget. Failure to enforce per-user admission in Redis returns 503 `CHAT_ADMISSION_UNAVAILABLE`. Neither kind of failure publishes the submitted text.

The existing match socket also sends `{"type":"chat","matchId":"demo","seq":1,"authorName":"Fan","text":"Great shot","createdAt":"2026-12-25T12:00:00.000Z"}`. Without a chat cursor the socket streams new approved messages from the committed chat head at admission. Append `&chatSince=<last-applied-chat-seq>` to recover older missed chat messages in ascending order. Use `0` to request full chat replay. `since` continues to refer to balls. Clients can combine HTTP history and live chat by message sequence. [Shared chat schemas](../packages/shared/src/chat.ts).

## M6 and G2 match intelligence

M6 covers ball commentary and grounded Ask the Match. G2 covers asynchronous innings summaries with three factual highlights.

| Operation | Request and response |
| --- | --- |
| `POST /api/matches/:id/ask` | Exact JSON `{"question":"Who is the top scorer?"}`. HTTP 200 returns exactly `{"answer":"..."}`. Guest access is public. If supplied, a Bearer token must verify. Input is trimmed and limited to 300 characters. |
| `GET /api/matches/:id/intelligence?seq=<seq>` | Public HTTP 200 `{"updates":[...]}`. Without a sequence it returns up to 40 latest available commentary lines from the current fixture and up to four recent innings summaries across fixtures. A positive `seq` returns the persisted latest results attached to that delivery, including historical deliveries. An empty result is `{"updates":[]}`. |

Invalid inputs, attempts to override instructions and requests for private information return 400. Invalid Bearer credentials return 401, an unknown match returns 404, and the ninth guest or thirteenth signed-in request within its one-minute window returns 429 with `Retry-After`. Redis admission failure returns 503. A model failure uses the deterministic answer or a clear statement that evidence is unavailable. The score stream remains available.

`commentary` frames contain `{type,matchId,cycleId,inningsId,seq,revision,source,text}`. `innings_summary` frames contain `{type,matchId,cycleId,inningsId,seq,revision,source,innings,highlights}`. Highlights always contain three entries. `seq` points to the source ball, while `revision` orders committed intelligence updates and can advance even when the same ball upgrades from `fallback` to `generated`. Clients may append `&intelligenceSince=<last-applied-revision>` to the match WebSocket URL for ordered auxiliary replay. Without that parameter the socket streams future intelligence updates. Use the history endpoint to bootstrap. [Wire schemas](../packages/shared/src/intelligence.ts).

## A. Wicket alert preferences

These additive routes require a Bearer token and return `Cache-Control: no-store`. Preferences apply to one match per browser device. `deviceId` is a client-created UUID. The registered endpoint is unique across accounts.

| Operation | Behavior |
| --- | --- |
| `GET /api/matches/:id/push?deviceId=<uuid>` | HTTP 200 `{publicKey,subscribed,enabled,selectedMatch}`. The key is nullable if VAPID is disabled. `selectedMatch` is a public match ID or null. |
| `PUT /api/matches/:id/push` | `{deviceId,subscription:{endpoint,expirationTime,keys:{p256dh,auth}}}`. Opts the device in to wickets for that match and returns HTTP 204. Expiration is a timestamp in milliseconds or null. |
| `PATCH /api/matches/:id/push` | `{deviceId,enabled}`. Pauses or resumes the existing match subscription and returns HTTP 204. |
| `DELETE /api/matches/:id/push?deviceId=<uuid>` | Idempotent HTTP 204. Removes the current account's matching device subscription. |

Malformed data and disallowed push endpoints return 400. Unknown matches or a missing subscription on `PATCH` return 404. Expired subscriptions, endpoint ownership conflicts and the eight-device cap return 409. Enabling alerts while VAPID is unavailable returns 503. The service worker receives a private Web Push data message `{type:"wicket",matchId,seq,text}` and opens the public match on click. Offline scorecards resume via the existing `since` cursor. Dictated questions use `POST /api/matches/:id/ask`.

## Remaining contract details

This inventory identifies details that may follow from the source specification.

| Area | Capabilities named or implied by the brief | Exact details needed |
| --- | --- | --- |
| Account and authentication | M1 signup, login and Bearer roles | Later account actions and WebSocket credential transport |
| Matches and scorecards | M2 listing, historical deliveries and manual due-ball command | Additional filters, archive views or contract fields where prescribed |
| WebSocket updates and recovery | M3 public `/ws` ball stream, ordered replay from `since` and heartbeat | Contract for future protected socket operations and ancillary event streams |
| Predictions | M4 eligible windows, fan-only submissions and settlement | Additional historical views or tournament policy where prescribed |
| Leaderboards | M4 current fixture rankings and WebSocket updates | Other scopes or pagination where prescribed |
| Fan chat | M5 submission, moderation, history and live events | Any official extensions to chat policy or presentation |
| AI commentary and grounded Q&A | M6 per-delivery commentary and Ask the Match with deterministic fact rendering | Any official extensions to language, supported intents or evidence formats |
| Innings summaries | G2 three grounded highlights per completed innings | Any official formatting extensions |
| Bonuses A–C | Wicket Web Push, installable PWA with offline scorecards, and voice Ask through the existing endpoint | Any organizer-prescribed variations to the implemented contract |

## Confirmed behavior and internal adapters

- The public demo match identifier is exactly `demo`. Resolve it to one stable match aggregate before reading current or archived cycle data. Internal innings and prediction window identifiers are unique across cycles.
- Every connected client in the 50-client evaluation must receive each committed ball within 1 second. Resume uses `since` to replay every missed ball in durable ascending order. The stream keeps the same sequence across fixture rollover and represents each `seq` as an exact JSON integer. [Real-time design](REALTIME.md).
- Parse and validate wire input in the HTTP or WebSocket adapter. Resolve an authorized principal, validate request and resource scope, invoke a typed use case, and map the resulting read projection or committed decision to the prescribed wire response. [HTTP request lifecycle](ARCHITECTURE.md#http-request-lifecycle).
- Prediction submissions resolve an immutable window and use the same row lock as its first attempted delivery. The optional explicit ID preserves the caller's fixture choice across rollover.
- Paths, error mappings and WebSocket fields outside the confirmed operations remain source-dependent. Keep internal outcomes, DB keys, Redis channels and proposed client component names independent of the evaluator interface.

## Transcription checklist

For each HTTP operation, record the exact method and case-sensitive path, authorization and headers, path and query constraints, request body, response body and status for each outcome, and any pagination, idempotency or rate-limit semantics. Preserve required and optional fields, field casing, nullability, enum values and units.

For the WebSocket protocol, record the exact upgrade path, authentication, subscription and acknowledgment behavior, client and server message shapes, event types, heartbeat and expiry behavior, ordering and cursor rules, replay and resync exchanges, and close and error semantics. Copy canonical examples when supplied.

Trace each operation and message to the source section and fixed contract tests. Keep internal persistence and worker formats behind the API boundary. When the source leaves behavior undefined, document any approved extension or choice before relying on it in the client or evaluator.
