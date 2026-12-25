# Real-time delivery and recovery

M2 implements the committed delivery stream and its historical HTTP reader. Each sequence identifies exactly one ball, including wide and no-ball attempts. Innings and cycle transitions appear within ball snapshots. The Redis relay and WebSocket lifecycle below are planned. Use the [M2 API contract](API_CONTRACT.md#m2-matches-and-deliveries) for current HTTP behavior.

This document specifies planned internal behavior. The external upgrade path, public payloads, cursor encoding, authentication transport and error codes depend on the authoritative [API contract](API_CONTRACT.md). Terms such as subscription, replay boundary and caught up describe lifecycle states.

## Stream identity and committed order

- The public demo has a durable match namespace identified by a match UUID. Each simulated fixture cycle has its own durable cycle UUID. The first ball of a new cycle carries its new UUID within the stable public match namespace.
- The public score stream is identified by `(match_id, seq)`. Sequences start at 1, remain contiguous within the match and never reset at rollover. A ball's attempt position, legal-ball count, cycle UUID and innings or match result are payload facts. Keep private chat, prediction acknowledgements and other side streams out of this sequence so private or filtered records cannot create a phantom score gap.
- Serialize the simulation commit on the match coordination row. Atomically claim the due delivery, allocate the next sequence, append the event, update score projections and schedule state, and add outbox intent. The durable high-water mark is the last allocated sequence **in that committed transaction**. A rollback consumes no sequence. Preserve cursor precision throughout storage and comparison.
- After commit, the outbox relay publishes advisory notifications through Redis. Gateways may get no signal for an event, receive a later event first, or see a duplicate caused by publisher retry. Redis Pub/Sub itself does not redeliver a lost notice. Each gateway derives the recoverable stream from committed PostgreSQL rows. [Redis Pub/Sub delivery semantics](https://redis.io/docs/latest/develop/pubsub/#delivery-semantics).

## Redis topology

Use a dedicated subscriber connection per gateway process, with a reference-counted local route per active stream. Reserve separate connections and pools for publishing, BullMQ job traffic and shared admission rates. Namespace channels by environment, internal schema version, stream kind and aggregate UUID. The score stream uses the stable match UUID. Approved chat and auxiliary revisions use distinct cycle-scoped channels. Keep BullMQ queue names and rate-limit keys outside the pub/sub channels.

A notice carries a typed stream identity, committed sequence or revision, and schema version. Validate it at the subscriber boundary and use it to wake the relevant router. Load authoritative public records through the indexed PostgreSQL range, coalesced once for sessions that need the same range. Discard obsolete notices and reconcile against the primary for sequence jumps or reconnects. During a Redis outage keep the durable relay pending and use bounded active-stream high-water polling. A subscriber acknowledged by Redis is a readiness detail. It represents neither persistence nor delivery to clients.

## Connection and subscription

```mermaid
stateDiagram-v2
    [*] --> Upgrade
    Upgrade --> Unsubscribed: origin and auth policy
    Unsubscribed --> Registering: authorized subscription
    Registering --> Replaying: primary head captured
    Replaying --> Live: ordered replay and buffered suffix
    Live --> Replaying: gap or missed tail
    Live --> Draining: deployment drain
    Draining --> Closed
    Live --> Closed: disconnect or backpressure
    Replaying --> Closed: disconnect or backpressure
    Closed --> [*]
```

1. Accept the WebSocket upgrade over WSS through the configured ingress. Enforce allowed origins where applicable, contract credential and authorization requirements, bounded handshake and subscription time, and connection admission limits. Use schema validation and payload bounds on later messages. Public score access and protected stream permissions follow the contract. Treat all cursor input as untrusted.
2. Register the session with the gateway's per-match router and begin buffering live discoveries **before** sampling PostgreSQL. A router opening a new Redis subscription waits for its subscription acknowledgement. An existing ready subscription registers the new session before continuing. In degraded Redis mode the router explicitly enables database reconciliation and registers the session before sampling.
3. Capture the committed high-water mark `H` from the PostgreSQL primary **after** that registration barrier. Load a first-visit score snapshot and its sequence from a consistent primary read when the contract calls for a snapshot. Resume uses the last contiguous event the client applied as its cursor `C`; a snapshot at a newer position cannot satisfy a resume request.
4. Validate cursor identity and range against the authorized match and `H`. Missing or malformed input, wrong match, and a cursor beyond the committed head follow contract error semantics. Keep event rows queryable across the full evaluation and replay horizon. Surface a missing retained row or a regressing head as a recovery fault and alert on it.

Shared reads can capture `H` for sessions registered before the query starts. A session registered later waits for a primary sample taken after its own barrier. A follower may serve other reads where allowed by the contract. Only the primary establishes the authoritative replay boundary. [PostgreSQL transaction visibility](https://www.postgresql.org/docs/17/transaction-iso.html).

## Replay-to-live transition

1. Fetch bounded keyset pages from PostgreSQL for the fixed range `C < seq <= H`, ordered by ascending `seq`. Retain `H` across page reads. Verify that each page starts at the expected sequence, advance only after each contiguous record is queued in the session's ordered writer, and continue until reaching `H`. Rows are immutable, so a paged replay does not need to hold a database snapshot open across socket writes.
2. During replay, keep a bounded receive buffer of live discoveries keyed by sequence. Where memory is tight, retain only the highest discovered sequence and recover that range from PostgreSQL. Once replay reaches `H`, discard buffered duplicates at or below the writer's cursor. Deliver the contiguous buffered suffix, filling any gap from the primary. Sequence `n + 1` waits for `n` regardless of notification order.
3. Serialize replay and live work through the same session writer so an event racing the transition is handled once at its proper position. A session is caught up through watermark `W` when all records through a confirmed primary watermark `W` have been sent in sequence and the client has applied them contiguously. Newer records can commit while this happens. Use whatever control exchange the contract supplies to convey the boundary.
4. Route later discoveries to the same replay logic when a gap appears. Also reconcile the **tail** periodically with a primary high-water read for each active match per gateway. A lost final notification otherwise produces no visible sequence gap. Draw catch-up targets from the primary after Redis reconnects, process restarts and any period of degraded readiness. Share canonical pages and event encodings among clients that need the same range.

The client ignores deliveries at or below its last applied sequence, applies `lastApplied + 1`, and holds later deliveries in a bounded buffer while requesting repair or reconnecting. Update the checkpoint only once the score and lifecycle state reflect the new event. If a checkpoint is retained across page reloads, keep the matching state with it and recover from that known position. A lagging HTTP snapshot must not overwrite a newer applied score or skip events during reconnect. Unknown or failed recovery is a visible stale or error state.

## Lifecycle and backpressure

- Use protocol ping/pong to detect stale sessions. Stagger heartbeats, retire sessions that exceed the configured grace period, and clean up replay, timer and subscription references on close. Retry recoverable disconnections with bounded exponential backoff and jitter. Restart against the same match on any healthy replica using the last applied cursor. [WebSocket transport and control frames](https://www.rfc-editor.org/rfc/rfc6455).
- Apply limits to upgrade bursts and per-connection subscriptions, inbound messages, concurrent replays and database page work. Enforce a bounded ordered application queue and account for transport-buffered data. If a socket cannot keep up, stop adding work, close it using contract-compatible retry semantics and let it resume from its last applied cursor. A gateway send callback or Redis publication does not advance that client checkpoint. [ws transport API](https://github.com/websockets/ws/blob/master/doc/ws.md).
- During a rolling release, remove a draining replica from new-upgrade admission, keep ready replicas available, and drain or reconnect clients with jitter. Keep the database, event sequences and protocol compatible across mixed versions. Replica affinity is optional for performance. Loss of an API or Redis instance must not lose a replay position or a committed event.
- Run the scheduler independently of downstream consumers. On boot it reads persisted schedule and progress, continuing or rolling over using the same idempotent write path. Keep inbound users, external health checks and sockets independent of simulation startup.

## Acceptance verification

### Fifty-client live delivery

1. Start the real simulator, PostgreSQL, Redis, relay and WebSocket gateway. Connect 50 independent `ws` clients to the same active match and wait for all to reach the baseline watermark. Keep them connected through delivery at the end watermark. Use the primary's committed event interval between the two watermarks as the ball inventory. Count committed deliveries even when no client receives a notification or a timing sample is missing.
2. Bracket each durable commit using monotonic writer timestamps taken immediately before the real `COMMIT` is sent and when the PostgreSQL driver receives successful acknowledgement. If using an ORM callback, take the earlier marker at the end of the callback, before the ORM commits. Use a PostgreSQL durability setting that guarantees local durable commit on successful acknowledgement. An audited database commit trace can replace the bracket when its timing is available and bounded. [PostgreSQL synchronous commit behavior](https://www.postgresql.org/docs/17/runtime-config-wal.html#GUC-SYNCHRONOUS-COMMIT).
3. On each real client connection, timestamp complete receipt of the WebSocket message carrying the ball before application parsing and state updates. If the contract groups events, use the grouped message's complete-receipt timestamp for each included ball. Keep ingress, gateway and Redis on the real delivery path. Prefer observing the writer's commit bracket and all 50 receivers on the same monotonic clock. For cross-host measurements, bound the relative clock uncertainty and add it to the upper bound. [WebSocket frames and fragmentation](https://www.rfc-editor.org/rfc/rfc6455#section-5.4).
4. Match receipts to committed `(match_id, seq)`. Require the conservative bound **receipt time minus the pre-COMMIT marker plus timing uncertainty** to be **strictly below 1,000 ms** for all **50 × committed ball count** client-ball pairs. With an audited database commit trace, apply the same bound using its commit timestamp and timing uncertainty. Report receipt minus post-COMMIT acknowledgement separately for diagnosis, including negative differences where a message arrived while acknowledgement was in flight. Mark any missing or late pair, unexpected duplicate in the stream, disconnection during the measured window, or insufficient timing evidence as a failure. Compare each client's applied event sequence against the committed order. Report maximum delay alongside p50, p95 and p99, plus sample size and failures. Percentiles supplement the individual-pair requirement.

Record commit and receipt observation points, hosted or local topology, fixture cadence, frame bytes, sampling window, and artifact or log reference. Keep repository-wide latency goals and client UI monitoring separate from this transport measurement.

### Exact reconnect

Capture the client's last contiguous applied sequence, end its connection, commit several balls while it is absent, restart or switch its gateway, and reconnect with the captured cursor. Compare the resumed score and lifecycle records from the WebSocket messages with the primary's authoritative range in strict ascending sequence. Require both the received and applied streams to contain every missed ball exactly once during the successful resumed subscription, with no gaps between replay and continued live delivery. Exercise lifecycle rollover within the missed range and a delivery committed during replay. Verify each ball's identity and payload against the committed record. Repeat with two gateway replicas, a dropped tail or out-of-order notice, duplicate publication, and a slow client that is required to reconnect.

See [Capacity](CAPACITY.md) for sizing assumptions, test stages and hosted operation.
