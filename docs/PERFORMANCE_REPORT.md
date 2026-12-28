# Performance report

## Method

The local audit used Node 24.15.0 on Windows, an Intel Core i5-8265U with four cores and eight logical processors, PostgreSQL 17.12 and Redis 8.12.2 in Docker. Each run used a fresh match in a dedicated database and a separate Node relay process. Native clients connected directly to one gateway or were divided evenly across two Redis-connected gateways. With one client on the two-gateway topology, the second gateway served the recovery connection. No production ingress or external network participated.

The [load harness](../apps/api/test-support/realtime-load.ts) runs the production scoring transaction at its normal two-second cadence. With PostgreSQL `synchronous_commit` and `fsync` both enabled, the writer timestamps just before returning from the transaction callback and again after the transaction resolves. The same Node process timestamps each complete native WebSocket message from the same monotonic `performance.now()` clock. Receipt minus the pre-commit timestamp is the conservative upper bound reported here. Receipt minus acknowledgement is a lower bound. Each connected client's received sequence is compared with the committed range and all published outbox rows are counted. A miss, late or repeated message, ordering error or unexpected disconnect fails the run. Local builds and other audits overlapped parts of the measurement. The results describe this environment and workload.

For each run a separate recovery check drops one client, commits one missed ball, opens a replacement connection at the last applied sequence and commits one more while it joins. It verifies exactly the missed and live sequences and reports elapsed time from opening the replacement connection through receipt of both. An API and relay sample collects per-process CPU usage, peak sampled RSS, and Node event-loop delay at 10 ms resolution. PostgreSQL transaction and buffer counters are database-level deltas. The scoring transaction timings include the application and adapter work, database lock time, and commit acknowledgement.

## Acceptance result

The final two-gateway acceptance run from 08:39:46 to 08:43:47 UTC on December 26, 2026 delivered **all 6,000 client-ball pairs** across 50 clients and 120 balls. Missed, duplicate, late, out-of-order and disconnected counts were all zero. Conservative p50 was **68.1 ms**, p95 **128.7 ms**, p99 **337.0 ms**, and maximum **713.1 ms**. Maximum acknowledgement-to-receipt was **400.0 ms**. The cross-gateway recovery sample received both events in **141.6 ms**.

The two gateway processes used 6.16 and 5.59 CPU seconds, averaging 2.56% and 2.33% of one core. Their peak sampled RSS was 178.9 and 178.7 MiB. Event-loop p99 was 12.9 and 13.1 ms, with a worst gateway sample of 64.5 ms. The relay used 11.98 CPU seconds, peaked at 161.1 MiB RSS and recorded a 119.4 ms maximum event-loop delay. PostgreSQL recorded 12,795 committed transactions, 83,974 shared-block hits, one block read and zero deadlocks in the database interval. Scoring transaction p50/p95/p99/max were 70.4/253.9/504.5/804.8 ms. The largest ball frame was 6,487 bytes before transport headers.

## Final client and topology matrix

Every scenario passed, with zero missed, duplicate, late, out-of-order, unexpected or disconnected events. All ten recovery samples returned exactly the expected suffix. Latency and recovery are in milliseconds.

| Gateways | Clients | Balls | Pairs | p50 | p95 | p99 | Max | Recovery |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 1 | 8 | 8 | 49.3 | 109.9 | 109.9 | 109.9 | 134.3 |
| 1 | 10 | 8 | 80 | 57.7 | 120.3 | 121.4 | 121.4 | 166.0 |
| 1 | 50 | 24 | 1,200 | 63.2 | 94.8 | 137.8 | 140.5 | 127.7 |
| 1 | 100 | 8 | 800 | 78.6 | 125.9 | 131.7 | 133.3 | 227.2 |
| 1 | 200 | 8 | 1,600 | 86.6 | 145.6 | 155.9 | 158.9 | 379.2 |
| 2 | 1 | 8 | 8 | 61.4 | 192.3 | 192.3 | 192.3 | 630.4 |
| 2 | 10 | 8 | 80 | 72.3 | 155.5 | 158.1 | 158.1 | 126.0 |
| 2 | 50 | 120 | 6,000 | 68.1 | 128.7 | 337.0 | 713.1 | 141.6 |
| 2 | 100 | 8 | 800 | 63.4 | 97.8 | 100.5 | 101.3 | 186.7 |
| 2 | 200 | 8 | 1,600 | 107.2 | 163.7 | 179.3 | 182.8 | 167.7 |

For two gateways, each gateway column gives the higher of the two per-process measurements. CPU percentages express use of one logical core. Transaction latency is milliseconds. All runs recorded zero database deadlocks.

| Gateways × clients | Gateway CPU % | Peak gateway RSS MiB | Gateway loop p99 / max ms | Relay CPU % | Peak relay RSS MiB | PostgreSQL commits | Scoring transaction p95 / max ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 × 1 | 6.1 | 163.1 | 11.9 / 32.4 | 9.7 | 126.4 | 604 | 134.3 / 134.3 |
| 1 × 10 | 6.7 | 172.6 | 12.6 / 43.0 | 8.8 | 113.7 | 645 | 165.5 / 165.5 |
| 1 × 50 | 3.7 | 142.7 | 12.2 / 41.6 | 5.9 | 117.7 | 2,151 | 105.7 / 172.1 |
| 1 × 100 | 5.6 | 154.0 | 11.9 / 56.3 | 6.9 | 121.2 | 593 | 148.0 / 148.0 |
| 1 × 200 | 5.6 | 165.5 | 13.7 / 59.6 | 6.7 | 111.5 | 719 | 765.9 / 765.9 |
| 2 × 1 | 8.1 | 168.9 | 29.6 / 65.2 | 10.2 | 133.8 | 565 | 282.5 / 282.5 |
| 2 × 10 | 7.3 | 195.1 | 13.0 / 47.9 | 7.5 | 121.4 | 814 | 223.0 / 223.0 |
| 2 × 50 | 2.6 | 178.9 | 13.1 / 64.5 | 5.0 | 161.1 | 12,795 | 253.9 / 804.8 |
| 2 × 100 | 5.8 | 149.8 | 12.6 / 47.3 | 9.3 | 134.4 | 1,481 | 115.3 / 115.3 |
| 2 × 200 | 5.9 | 151.6 | 12.5 / 66.2 | 7.5 | 126.9 | 1,092 | 183.5 / 183.5 |

The initial ten-scenario matrix also passed. Its 50-client runs measured 24 balls per topology. Maximum conservative receipt latency was 130.2 ms on one gateway and 162.9 ms on two. The final two-gateway acceptance run is longer and overlaps other local checks, so the maxima do not isolate the effect of UTF-8 buffer reuse.

## Reproduce

```sh
pnpm load:ws --clients 50 --balls 120 --gateways 2 --observe --reconnect --max-latency-ms 1000
pnpm load:ws --clients 200 --balls 8 --gateways 1 --observe --reconnect --max-latency-ms 1000
```

Set `TEST_DATABASE_URL` and `TEST_REDIS_URL` to isolated services. The available range for the local harness is 1–256 clients. Handshakes occur in short waves, and every client is connected before the measured window.

## Database and data path

- Durable history uses an ordered keyset range indexed by the `(match_id, seq)` primary key. Latest-delivery lookup has a `(cycle_id, seq)` index. The relay uses a partial index for unpublished events. Chat and auxiliary streams have match-scoped order keys, and leaderboards use one set-based query over settlement rows.
- `EXPLAIN (ANALYZE, BUFFERS)` on a disposable 256-delivery fixture returned 32 replay rows in 0.239 ms using a sequential scan and sort on the small table. Latest-cycle delivery used `deliveries_cycle_id_seq_idx` at 0.074 ms, and scanning 64 due outbox candidates used `match_event_outbox_pending` at 0.087 ms. These are warm local plans, with 7, 4 and 5 shared-block hits respectively. A large-production replay plan and server-wide query profiling remain unverified.
- A gateway coalesces identical in-flight reads and shares serialized pages among subscribers. It now encodes a cached frame to UTF-8 once and sends the same buffer using WebSocket text opcode. Each session has a 64 KiB outgoing budget, one in-progress write and a stale write deadline. Replay pages, concurrent page reads and HTTP history slots are bounded. Prediction window reads project only the output fields and share one repeatable-read snapshot.
- The predictions view skips commentary history and ball archive requests while retaining the live connection. A cold mobile Chromium check observed zero archive requests there and two when moving to Scorecard. Ball history and commentary merge results are memoized. Splitting the detailed scorecard and wicket alert UI into on-demand chunks lowered the measured cold predictions-page script payload from 211,196 to 209,269 encoded bytes and from 694,807 to 687,252 decoded bytes. The browser fetched 13 scripts in both runs. This is a route-level comparison on the built local site.

## Capacity boundary

One-room loopback runs verify correctness and show the measured performance envelope. They do not establish hosted capacity or long-term memory behavior. With the measured 6,487-byte maximum and one ball every two seconds, broadcasting the same match to 100,000 fans would require about 2.6 Gbit/s of payload egress before framing, TLS and auxiliary streams. Gateway density, reconnection storms, multi-match load, ingress idle behavior and provider traffic need the staged external qualification. [Capacity plan](CAPACITY.md#staged-verification) · [Known limitations](KNOWN_LIMITATIONS.md).

## Production proxy rehearsal

The production Compose stack was separately tested through Caddy using TLS and a locally trusted CA. The relay, simulator, database, API replicas and measurement process ran on the same Docker host. The verifier timestamps the complete client frame, subtracts the ball’s intratransaction `occurredAt` PostgreSQL timestamp, and adds 20 ms of clock margin. This is a conservative estimate of commit-to-receipt because PostgreSQL assigns `occurredAt` before commit. Observed wall-clock drift against a monotonic clock was 7.4 ms.

| Clients | Balls | Pairs | p50 | p95 | p99 | Max |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 50 | 30 | 1,500 | 93.3 ms | 161.7 ms | 244.4 ms | 247.1 ms |

All counts for missing, duplicate, out-of-order, invalid, disconnected and late were zero. This run measures the local production configuration. Run the 120-ball acceptance against the actual public HTTPS/WSS route after deployment and retain the JSON output. [Release verification steps](DEPLOYMENT.md#boot-and-qualify-the-release).

## Unattended operations proxy verification

The same-host release verifier measured all frames arriving through the two local API replicas and Caddy with a trusted rehearsal CA. The autonomous simulator generated all 120 measured balls. We retained the 20 ms margin, and measured 0.77 ms wall-clock drift against monotonic time.

| Clients | Balls | Pairs | p50 | p95 | p99 | Max |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 50 | 120 | 6,000 | 85.4 ms | 133.6 ms | 162.6 ms | 318.7 ms |

Missed, duplicate, out-of-order, invalid, disconnected and late counts were all zero. The post-load replay check passed. The independent healthy PostgreSQL interval contained sequences 218 through 353 over 4.51 minutes, with a maximum adjacent gap of 2,023 ms. Local monitoring measured 12 open database connections and approximately 1.53 MB of Redis used memory at sequence 297. The measured topology used local TLS and unconfigured AI; hosted latency, vendor demand and long-run disk growth remain pending. [Operations and release gates](OPERATIONS.md#acceptance-and-evidence).

## Prompt 13D WebSocket regression

The local harness used two gateways, PostgreSQL and Redis in the isolated test project, and the production delivery transaction at its normal two-second cadence. The one-second check uses the conservative timestamp taken just before the transaction callback returns. It also records receipt since acknowledgement and runs a separate cross-gateway replay check.

| Run | Clients × balls | Receipts | p50 | p95 | p99 | Maximum | Late pairs |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Initial | 50 × 120 | 6,000 | 48.0 ms | 106.3 ms | 489.1 ms | 1,232.5 ms | 50 |
| Same-threshold rerun | 50 × 120 | 6,000 | 45.0 ms | 72.3 ms | 76.7 ms | 88.6 ms | 0 |

The first run failed the conservative threshold. All 120 outbox entries were acknowledged, with zero misses, duplicates or reordering. Cross-gateway replay passed in 84.4 ms. The maximum transaction duration was 1,117.6 ms and the maximum receipt latency from commit acknowledgement was 208.2 ms. The two timestamps bracket actual commit-to-receipt time.

The unchanged rerun passed every pair under one second. All 120 outbox rows were acknowledged, and all miss, duplicate, late, invalid, out-of-order and disconnect counts were zero. Cross-gateway replay passed in 66.1 ms. The maximum transaction duration was 59.8 ms. Both runs used local infrastructure. Their difference is retained as evidence of timing variability under the tested setup.

## Prompt 13H-B bounded Azure smoke

On December 28, 2026, the production verifier used the submitted hostname and trusted TLS through Caddy on the same Azure VM as the simulator. A disposable verifier container mapped the hostname to Caddy on the application network, so latency excludes internet round-trip time. The measured duration begins with the delivery event timestamp, includes a conservative 20 ms clock margin, and ends at complete WebSocket receipt. Measured clock drift was 0.68 ms.

| Clients | Balls | Pairs | p50 | p95 | p99 | Max |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 5 | 8 | 40 | 65.1 ms | 88.9 ms | 91.6 ms | 91.6 ms |

Misses, duplicates, out-of-order frames, invalid frames, disconnects and late pairs were all zero. A separate external spectator verified ordered WSS replay and real-time engagement through the public URL. The official hosted 50-client evaluation remains pending. [Hosted pilot evidence](TEST_REPORT.md#prompt-13h-b-hosted-groq-free-pilot).

## Prompt 13I controlled hosted verification

On December 28, 2026, the existing Azure `bd0264c` API handled each eight-ball stage through Caddy using trusted HTTPS and WSS. The verifier ran in a disposable container on the same VM for the first four stages. It used the pre-commit event timestamp, complete WebSocket receipt, and a 20 ms clock margin. The health and host-resource gates passed before escalation. The VPS was running its normal simulator and editorial worker. The verifiers only read public score and health endpoints.

| Concurrent spectators | Balls | Pairs | p50 | p95 | p99 | Max | Host CPU mean / peak | Minimum available RAM |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 10 | 8 | 80 | 52.6 ms | 86.0 ms | 87.4 ms | 87.4 ms | 20.1% / 63.5% | 2,025.7 MiB |
| 20 | 8 | 160 | 64.7 ms | 83.9 ms | 85.5 ms | 85.8 ms | 20.5% / 93.3% | 2,042.2 MiB |
| 35 | 8 | 280 | 61.5 ms | 94.1 ms | 97.6 ms | 97.8 ms | 22.2% / 89.7% | 2,009.8 MiB |
| 50 | 8 | 400 | 77.4 ms | 91.1 ms | 93.2 ms | 94.1 ms | 20.9% / 75.5% | 2,007.8 MiB |

The same-host stages delivered all 920 expected pairs with zero misses, duplicates, reordering, invalid frames, disconnects or late pairs. All 38 stage health probes passed. Short CPU peaks at 20 and 35 clients cleared below the sustained stop threshold of 85% over three consecutive samples. The 50-client stage used a maximum of 48.6% of host memory by the available-memory measure, with a 124.1 MiB peak in the API's cgroup. The simulator advanced from sequence 33334 before the first stage to 33381 after the last stage. A post-stage check found zero restarts for the running service containers.

A separate stage opened 50 sockets from one external network location to the submitted Azure hostname. It measured all 400 expected deliveries at sequences 33466–33473 with zero misses, duplicates, reordering, invalid frames, disconnects, connection failures or late pairs. All seven in-stage health probes passed. The p50 was 274.4 ms, p95 was 432.3 ms, p99 was 500.7 ms and the maximum was **508.1 ms**.

The external measurement brackets the VM clock using fresh HTTPS `Date` headers before and after the run. For a request sent at local time `a` and received at `b` with whole-second server date `D`, the offset lies between `D - b` and `D + 1,000 ms - a`. Intersecting the individual bounds gave intervals of 137.1 ms before and 135.3 ms after the run. The verifier used the larger upper bound of the two calibrations and added 20 ms to each receipt, with 0.8 ms of observed client wall-clock drift. The external figures are conservative end-to-end bounds for that network path and length of run. The hosted one-second target passed for all 50 clients in this bounded sample. Longer endurance, traffic from other networks and whole-host recovery remain open. [Operational evidence](TEST_REPORT.md#prompt-13i-production-stability-and-recovery).
