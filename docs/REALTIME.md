# Real-time delivery and recovery

M3 exposes the committed sequence through `/ws?matchId=<id>&since=<seq>`. Each sequence identifies one ball, including wide and no-ball attempts. Innings and cycle transitions appear in ball snapshots. The HTTP reader and the WebSocket gateway use the same ordered PostgreSQL delivery query. [Public contract](API_CONTRACT.md#m3-websocket-score-stream).

## Stream identity and committed order

- The public demo has a durable match namespace identified by a match UUID. Each simulated fixture cycle has its own durable cycle UUID. The first ball of a new cycle carries its new UUID within the stable public match namespace.
- The public score stream is identified by `(match_id, seq)`. Sequences start at 1, remain contiguous within the match and never reset at rollover. A ball's attempt position, legal-ball count, cycle UUID and innings or match result are payload facts. Keep private chat, prediction acknowledgements and other side streams out of this sequence so private or filtered records cannot create a phantom score gap.
- Serialize the simulation commit on the match coordination row. Atomically claim the due delivery, allocate the next sequence, append the event, update score projections and schedule state, and add outbox intent. The durable high-water mark is the last allocated sequence **in that committed transaction**. A rollback consumes no sequence. Preserve cursor precision throughout storage and comparison.
- After commit, the outbox relay publishes advisory notifications through Redis. Gateways may get no signal for an event, receive a later event first, or see a duplicate caused by publisher retry. Redis Pub/Sub itself does not redeliver a lost notice. Each gateway derives the recoverable stream from committed PostgreSQL rows. [Redis Pub/Sub delivery semantics](https://redis.io/docs/latest/develop/pubsub/#delivery-semantics).

## Redis topology

A gateway uses one dedicated Redis subscriber and subscribes to `<REALTIME_CHANNEL_PREFIX>:v1:score:<match-uuid>` while its local room is active. The last disconnect releases that room's subscription. Redis reconnect re-subscribes all current rooms. Authentication counters and BullMQ use separate connections and namespaces.

The standalone relay polls every 50 ms while healthy. It atomically claims up to 64 unpublished rows with `FOR UPDATE SKIP LOCKED`, a UUID token and a five-second lease. It publishes `{version:1,seq}` after the claim releases its locks. Successful publication marks the rows using the same lease token. A crash before acknowledgement can cause duplicate publication when the lease expires. Redis acknowledgements can occur with zero subscribers because subscribers can recover from PostgreSQL. A notice supplies a wake-up hint. The gateway confirms the high-water position from the primary before using it. Old notices, reordered notices and notices ahead of the primary cannot change the committed sequence. [Relay](../apps/api/src/realtime/publication.ts), [gateway](../apps/api/src/realtime/gateway.ts).

## Connection and subscription

```mermaid
stateDiagram-v2
    [*] --> Upgrade
    Upgrade --> Registering: public match and cursor accepted
    Upgrade --> Closed: invalid input or origin
    Registering --> Replaying: room registered and primary head sampled
    Replaying --> Live: ordered replay through captured head and suffix
    Live --> Live: Redis wake-up or primary tail check
    Live --> Closed: deployment restart or timed-out heartbeat
    Live --> Closed: disconnect or backpressure
    Replaying --> Closed: disconnect or backpressure
    Closed --> [*]
```

1. Validate the exact path, a single match ID and `since`, applicable browser origin, and match existence. The public score stream is unauthenticated and read-only. The gateway allows up to 64 in-flight upgrades and 5,000 sockets including pending upgrades. A pending match lookup has a five-second socket deadline.
2. Attach the session to the local match room before sampling a head. Subscribe the room or reuse its pending Redis subscription acknowledgement. In degraded mode the room remains registered with periodic database reconciliation.
3. Capture the committed high-water mark `H` from the primary after registration. The writer validates the cursor `C` against `H`. The browser fetches a consistent HTTP snapshot only at initial entry and reconnects using the last score it applied.
4. A cursor ahead of the primary closes with 1008. A missing committed row or regressed primary head closes with 1011 and is logged. [PostgreSQL transaction visibility](https://www.postgresql.org/docs/17/transaction-iso.html).

Active rooms share the primary head read on reconciliation. Each session also captures its initial replay boundary after its own registration barrier.

## Replay-to-live transition

1. Read immutable pages of up to 32 deliveries for `C < seq <= H`, verifying count and consecutive sequence on every page. Share overlapping identical requests and encoded pages between sockets on the same gateway. A gateway retains up to 32 encoded pages and allows up to 16 concurrent distinct page reads.
2. While replay runs, retain the highest confirmed newer head as a single integer. After reaching `H`, the same writer delivers the contiguous suffix from PostgreSQL. It always reads from `lastSent + 1`, which deduplicates even when a later notice arrives first.
3. Keep the session registered throughout. The writer checks its goal again after each page and on every room notification. The handoff requires no public control message.
4. Reconcile active match heads in a batched primary query every 350 ms, including if Redis remains unavailable. This finds a missing final notice when no later ball can reveal a gap. Redis re-subscription also triggers a new reconciliation pass.

The client ignores a sequence at or below its checkpoint and applies `lastApplied + 1`. It closes on a gap and reconnects from the last applied sequence. A single Zustand update stores the score and its cursor together. The browser shows reconnecting or offline while keeping the latest known score visible. The cursor lasts for the mounted match view. A full reload bootstraps again over HTTP. [Browser connection](../apps/web/app/use-match-stream.ts).

## Prediction and leaderboard notifications

M4 adds `prediction_settlement` and `leaderboard_update` on the same match socket. These use an independent per-match `revision`. They leave ball `seq` and the `since` replay contract intact. The gateway reads both committed heads in its periodic reconciliation, so a missing notification still reaches active sockets. The ordered socket writer gives pending balls priority and then reads auxiliary revisions from PostgreSQL. It sends the latest auxiliary revision on join when one exists. The browser refreshes public standings and the fan's private reads on reconnect and when a newer revision arrives. Prediction messages carry no individual picks. [M4 API contract](API_CONTRACT.md#m4-predictions-and-leaderboard).

M5 adds a third durable head for approved match chat. The gateway also subscribes to `<prefix>:v1:chat:<match-uuid>`; the notice carries only a version and chat sequence. Initial admission captures the current chat head for live-only readers. Registration and the next primary read cover everything committed after that baseline. An explicit `chatSince` replays the suffix after the client's last applied chat sequence. A single bounded socket writer prioritizes ball pages, then prediction updates, then chat pages. The browser tracks chat separately, discards duplicate frames and reconnects from its last applied chat cursor when it detects a gap. The 350 ms primary reconciliation covers outages or a lost final chat notice. [M5 contract](API_CONTRACT.md#m5-fan-chat).

## Intelligence updates

M6 sends commentary and innings summaries as independent frames on the public match socket. A result carries its source ball `seq` and its event-stream `revision`. Ball frames retain their own `since` cursor. During replay and live delivery, the bounded writer sends score, predictions and chat ahead of intelligence. Redis notices carry the committed intelligence head, and the existing primary reconciliation covers missed notices. The browser merges by source identity and higher revision, so a delayed fallback or summary cannot replace a newer generated result. [M6 wire contract](API_CONTRACT.md#m6-and-g2-match-intelligence).

## Lifecycle and backpressure

- Use WebSocket ping/pong with a 25-second interval and staggered first ping. Terminate stale sessions and release subscriptions when their last socket closes. Browser reconnect delays use exponential backoff with jitter and cap at ten seconds. [WebSocket control frames](https://www.rfc-editor.org/rfc/rfc6455).
- Allow one outstanding write and at most 64 KiB per socket including buffered transport bytes. Close a stalled writer or capacity-limited session with 1013. Bound inbound frames to 1 KiB and reject application writes on this public endpoint. A gateway's send callback advances only its local writer cursor. [ws transport API](https://github.com/websockets/ws/blob/master/doc/ws.md).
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
