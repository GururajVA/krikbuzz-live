# Capacity and hosted operation

The acceptance workload is **50 simultaneous clients**, with every connected client-ball pair receiving the complete WebSocket message carrying its ball in **less than 1,000 ms** after durable PostgreSQL commit. Verify the bound using the real commit observation and timing uncertainty. Reconnect must recover all missed balls in order. The **100,000-concurrent-client** model below is a sizing exercise. It requires staged validation before making a capacity claim. See [Real-time delivery and recovery](REALTIME.md#acceptance-verification).

## Sizing assumptions

| Input | Planning value | How to verify |
| --- | --- | --- |
| Connected clients | 100,000 for the sizing case, concentrated on one public match | Repeat with multiple active matches and a skewed audience distribution. Record actual concurrent connections per replica. |
| Delivery interval | One ball due every 2 seconds for the demo, about 30 per minute | Record actual fixture cadence, lifecycle transitions and transaction delays. Stress with overlapping fixture transitions. |
| Frame bytes | A future compact WebSocket payload estimated at 512 B, with 640 B modeled on the wire including 128 B for overhead | Capture actual wire traffic, TLS and compression settings. Repeat using a 1 KiB application payload. The current HTTP snapshot includes full scorecards and is larger than this estimate. |
| Connection density | 5,000 WebSockets per gateway as a hypothesis for a measured host and network | Test individual gateways for CPU, heap, resident memory, file descriptors, event-loop delay, write-buffer growth and network capacity. |
| Heartbeat interval | 30 seconds, distributed across connections | Verify against actual proxy idle and connection policies and exercise quiet application streams. |
| Replay page and writer queue | Initially test 128 events per page and a 64 KiB per-socket buffered-byte ceiling | Tune time to catch up against heap and network behavior. Cap per-gateway total queued bytes separately. |

### Fan-out and network budget

- One ball generates 100,000 frames, or approximately **64 MB** modeled wire traffic. At a 2-second cadence this is **50,000 frames/s**, **32 MB/s** or **256 Mbit/s** average. Sizing to push a whole ball burst in one second would need **64 MB/s** or **512 Mbit/s** aggregate. Sending within a 250 ms fan-out window would require **256 MB/s** or **2.05 Gbit/s**. These figures use decimal network units.
- At 5,000 sockets, one gateway sends a modeled **3.2 MB** burst per ball. A full 64 KiB queue per socket could total approximately **313 MiB** on that gateway before socket and process overhead. Use a shared serialized representation per match event where possible and impose an aggregate queue ceiling sized from measured memory headroom.
- Provisioning 26 gateway instances would offer 130,000 nominal slots if the density assumption holds. With one instance unavailable, 25 remain with 125,000 slots, leaving 20% of that capacity idle at 100,000 connections. Target balanced admission, verify the capacity of surviving instances during drains and account for in-progress handshakes and new socket memory when applying admission limits.
- This covers a gateway loss, with state held outside gateways. If the deployment must absorb an entire zone loss while retaining similar headroom, a provisional three-zone example is 13 gateways per zone. Losing one zone leaves 26 gateways and 130,000 nominal slots. The real network, ingress, data and quota limits still need failover measurement.
- The steady score-only scenario would send approximately **2.76 TB per day** if sustained all day. Allow for heartbeats, handshakes, HTTP, lifecycle and fan events, reconnect replay and uneven send rates. At 30 seconds, 100,000 sockets add approximately **3,333 pings/s** and the same number of pongs spread over time. At the two-second cadence PostgreSQL can accumulate about **43,200 deliveries per day** per continuously running match. Measure row and index sizes before budgeting retention. Estimate infrastructure and bandwidth cost using observed traffic before committing to the evaluation term.
- For many matches, sum each match's `connected audiences × events per second` to estimate aggregate rates, then model overlap on the hottest windows. Size ingress, TLS termination and network per instance for bursts and the recovery load on remaining replicas.

Use a provisional 50-client latency budget of 25 ms for the measured commit bracket and scheduling, 125 ms for outbox discovery and Redis publication, 150 ms for gateway ordering and writer enqueue, and 300 ms for ingress and client receipt, leaving 400 ms of margin to the 1-second limit. These are investigative budgets. The actual pass condition checks the maximum conservative end-to-end time across all client-ball pairs.

### Shared work and reconnect surges

- Publish one advisory Redis update per committed event for its stream. Each interested gateway consumes the advisory update once and fans out locally. Read and serialize a committed record once per gateway where safe. Keep connection writes responsive under a large match fan-out by processing bounded slices and measuring event-loop delay.
- Reconcile primary head positions by active match, coalescing reads across connections. At an illustrative 250 ms poll interval for the hot match, 26 gateways would perform about 104 primary head reads/s if no further coalescing were used. Batch multiple active matches per poll where useful. Reserve database capacity for the simulator and critical writes. Choose pool sizes from actual database connection and throughput limits before increasing replicas.
- A rolling restart or ingress disruption can produce a reconnect burst across thousands of sockets. Apply client jitter, a per-replica upgrade budget, replay concurrency and bytes-per-second budgets, and bounded pages. Share reads for overlapping ranges and retry admission cleanly when capacity is temporarily exhausted. Apply per-client stream ordering through backpressure so a connection can resume without skipping earlier score events. Prioritize live delivery for healthy connections while allocating fair replay capacity.
- Compare socket-resume traffic, queued events and replay age against headroom before scaling or rolling another replica. Preserve enough PostgreSQL replay history for evaluation without assuming Redis or any gateway cache is durable. Benchmark heavy replay and many idle sockets concurrently with live score load.
- As an illustrative database connection budget, 26 gateway pools capped at four connections account for 104 connections before HTTP, simulator, relay, workers and migrations. Track active queries separately from open connections. Start with a shared maximum per role and dedicated critical write capacity, then tune from query time, pool wait and measured peaks. Use shared query pages and revision caches to avoid work proportional to viewers at every ball.

## Actions and AI quotas

Enforce client- and service-wide budgets independently for sign-ins, prediction submissions, chat, Q&A and subscription changes. Size the shared database connection budget so a burst of authorized actions cannot delay committed scores or the replay safety path. Prevent automatic retries from bypassing validation, moderation or the prediction cutoff.

For a peak sizing run, model 5% of a 100,000-fan audience predicting over 10 seconds, or approximately 500 submissions/s, and 1% attempting chat over 10 seconds, or 100 attempts/s. These are workload hypotheses. Use short prediction transactions and per-user uniqueness to keep independent submissions parallel. Benchmark cutoff contention and set-based settlement against these peaks. Share the derived ranking by committed cycle revision. Admit chat and Q&A within verified moderation and provider quotas rather than generating a model request for every connected viewer. Return explicit rate or availability states when capacity is reached.

One continuously simulating match at the assumed pace can create **12 commentary jobs/minute** or **17,280/day** at one job per ball. Budget additional jobs for innings summaries, moderated chat messages and grounded questions. Forecast calls as the sum of admitted jobs by task plus bounded retry attempts. Estimate token spend using measured input and output distributions by task and verified provider pricing at deployment time. Use provider limits for requests and tokens per minute and the funded daily term to set per-task concurrency, request limits, retry policies and alerts. Plan real provider capacity for every mandatory task under expected evaluation use.

Use separate worker capacity from simulation and score relay. Handle provider throttling through bounded retries and backoff, and expose pending or unavailable status honestly during disruption. Keep pending chat private. Never bypass moderation or claim commentary or Q&A succeeds when the provider failed. Monitor provider error classes, attempts versus successful jobs, job backlog and age, quota utilization, and estimated and billed spend.

## Hosted evaluation window

Use external hosting for the public HTTPS app and WSS endpoint. Verify the host supports long-lived WSS and always-on API, simulator, worker and relay processes, with suitable idle behavior, restart policies and guaranteed resources through at least **January 31, 2027**. Confirm hosting and provider budgets through that window. The service must operate independently of the developer's computer and without a user visit or a health probe triggering simulation work.

```mermaid
flowchart TD
    Probe["Independent probes"] --> Edge["Public HTTPS/WSS ingress"]
    Fan["Fan browsers"] --> Edge
    Edge --> Web["Web replicas"]
    Edge --> API["API and gateway replicas"]
    API --> PG[("Persistent PostgreSQL primary and backups")]
    API <--> Redis[("Private Redis")]
    Sim["Supervised simulator"] --> PG
    Relay["Supervised relay"] --> PG
    Relay --> Redis
    Redis --> Jobs["Settlement, AI and push workers"]
    Jobs --> PG
    Jobs --> Providers["Approved providers"]
    CI["GitHub Actions and host rollout"] --> Release["Migrate once and roll compatible services"]
```

For initial evaluation use a modest always-on deployment with external TLS ingress and durable PostgreSQL separated from application releases. Set independent failover and scaling roles for gateway and workers. Keep readiness and health probes read-only. Infrastructure configuration belongs under `infrastructure/` during implementation and secrets remain in the hosting environment. Rehearse readiness, canary or sequential rollout and rollback on a persistent test database before public release.

Store PostgreSQL on storage with verified persistence across restarts and deployments. Exercise backup and recovery and measure recovery time and lost-data exposure against the planned durability contract. Recreate relay and background job state from durable records when Redis or workers restart. Perform a rolling gateway restart and verify exact replay from another replica through the public proxy. Keep migrations compatible during mixed-version operation.

Monitor from outside the deployment. Observe HTTP readiness, real WSS subscriptions, score progression and reconnect with a recent cursor. Keep the monitoring probe read-only and distinguish an available socket from a progressing match. Alert on persistent failures, missing commits, growing outbox and replay lag, approaching quotas, capacity exhaustion and unavailable funded hosting resources.

## Staged verification

| Stage | Evidence |
| --- | --- |
| Contract and acceptance | Run the 50-client all-pair delivery test and exact reconnect test using real PostgreSQL, Redis and WebSockets. Record delay maxima, missing pairs, corrupt or duplicate deliveries and recovery range comparisons. |
| Single-gateway ramp | Increase from the acceptance baseline to hundreds, then thousands of connected clients. Measure file descriptors, memory, network, queue depth, event-loop delay and delivery latency. Determine safe capacity under stable and idle conditions. |
| Multi-replica ramp | Exercise 25,000, 50,000 and 100,000-client scenarios as funded test capacity permits. Use load generators with adequate socket and network resources. Record workload, bottlenecks, limiting assumptions, independent checks on delivered counts, and results at each stage. |
| Failure and overlap | Simulate replica loss, rolling restart, Redis disconnection, missed last publication, backlog replay, simultaneous lifecycle transitions and AI quota errors. Prove the simulator continues or resumes automatically, old connections recover exactly, and live-path latency remains measurable. |
| Public-host validation | Repeat the 50-client check and reconnect fault cases through actual HTTPS/WSS ingress. Verify idle behavior, TLS, startup without site traffic, durable redeploy, external probes and confirmed hosting term. Record observed operation and incident recovery through the evaluation deadline. |

Report client count, accepted socket count, layout and region, sample size, missed and late counts, p50/p95/p99 and maximum conservative commit-to-receipt bound, backlog and replay latency, and usage costs. Record timing uncertainty and post-acknowledgement transport delay separately. Attribute delays along the commit bracket, outbox discovery, Redis fan-out, writer enqueue and full client receipt. Treat headroom and sustained operation as measured deployment properties.
