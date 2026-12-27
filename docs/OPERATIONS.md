# Operations through January 31, 2027

The release topology runs Caddy, Next.js, two API/WebSocket processes, the simulator, outbox relay, AI/push worker, PostgreSQL and Redis on a Linux VPS. Only HTTPS and certificate bootstrap HTTP are exposed. The API nodes share PostgreSQL and Redis and require no browser to start the simulator. Use the [deployment commands](DEPLOYMENT.md) and the [cost comparison](HOSTING_COSTS.md) to select and provision an approved host. The code and local rehearsals are available. A hosted instance, operational period and public load result are pending.

## Startup, releases and supervision

1. Use the exact public hostname and release SHA. Enable `docker.service` on boot, provision persistent PostgreSQL, Redis and Caddy volumes, and keep them across redeployments. Set non-expiring account access and renewal coverage beyond February 1 in the evaluation timezone. Make time synchronization and the public certificate expiry observable.
2. Apply migrations using the one-shot `db-init` service. Confirm its exit code, readiness, and the durable `demo` head. PostgreSQL participates in the active delivery transaction, taking the match lock, enforcing the sequence uniqueness constraint and appending the job/outbox events. Additional simulators share that lock. They cannot allocate conflicting events and there is no client-trigger requirement for the coordinator.
3. Record the current head, take an off-host backup, check migration compatibility with the previous runtime, and build the tagged images before replacing services. Use the seeded `demo` fixture without resetting its identity. Roll API replicas one at a time for compatible changes so at least one accepts WebSockets. During planned rolling releases, close old sockets gracefully and observe replay from the last applied sequence. Run corrective migrations forward if rolling back the image would conflict with persisted schema.
4. Docker uses `unless-stopped` for persistent services. On ordinary crashes and host reboots it restarts them, while the additive migrator stays exited after success. Readiness does not itself restart an unhealthy but running container. An endpoint failure, restart loop, disk problem or guest OS hang needs an external alert and a human response. Avoid broad restart loops during data-store interruptions.
5. Keep the gateway's direct PostgreSQL reconciliation enabled. Redis Pub/Sub is advisory. When Redis reconnects, the outbox relay catches up and completed jobs remain fenced by PostgreSQL leases. When PostgreSQL disconnects, full and score readiness degrade, score commits pause, and the connection pool and simulator pollers recover on database return. Graceful shutdown gives sockets, leases and worker queues up to the Compose stop grace period. A killed AI worker leaves jobs eligible again after lease expiration.

The supplied single VM tolerates process loss and ordinary restarts. It has a single host, writable disk and public ingress. For host-level failover, budget a fault-domain-separated PostgreSQL standby or managed HA with PITR, a second gateway host, private authenticated Redis, and a shared public load balancer. Test failover against an uninterrupted public sequence before using it for evaluation.

## Health, resources and alerts

On the production host, run the bounded sampler against the public hostname. It checks the three health URLs, lists service states, samples container CPU/RAM/network, measures Redis memory and reports database size, connections, demo head and simulator freshness. It exits nonzero on failed checks. It reads existing configuration and health state without mutating application data.

```sh
KRIKBUZZ_ENV_FILE=/srv/krikbuzz-live/.env.production \
  sh infrastructure/production/observe.sh https://YOUR_PUBLIC_HOST
```

Schedule it every minute under the deployment user's systemd timer or host scheduler, with output captured in a rotating log and nonzero exits sent to the approved monitoring destination. Use a separate external probe from outside the VPS network for DNS, public HTTPS and TLS expiry, plus periodic WSS upgrades and observed sequence movement. A host-local probe cannot detect its own host disappearing. Keep the public URL accessible without adding private credentials or IP ACLs to public scoring.

| Signal | Suggested alert and first check |
| --- | --- |
| HTTP/WSS and head | Probe every minute. Page on two consecutive failed public probes or a 15-second stale head. If `/api/health` passes and `/api/score-readiness` fails, inspect PostgreSQL and simulator logs. If only `/api/readiness` fails, inspect Redis and confirm public score recovery. |
| Process restarts | Alert on repeated exits or a restart count increase coupled with health failures. Inspect the stopped service first. Keep structured logs for the incident window and preserve data volumes. |
| CPU, memory and disk | Warn on >70% sustained CPU or RAM for 15 minutes, then verify event delivery under measured demand. Alert at 70% disk utilization or projected exhaustion within 14 days. Track PostgreSQL bytes, index/WAL growth, CPU steal, I/O wait, backup file sizes and Docker log/image growth. Enlarge disk ahead of capacity pressure. |
| PostgreSQL and Redis | Watch `pg_stat_activity`, database sessions, slow queries and outbox lag. Warn at 70% of usable PostgreSQL slots. Track Redis RSS, AOF rewrites, connections and evictions. Evictions or a sustained outbox delay require investigation of disk, capacity and credentials. |
| AI backlog and errors | Subscribe to the worker's 30-second structured backlog log. Warn if ready work is older than one minute for five minutes, if provisional fallback count keeps growing, or if rate limits/timeouts recur. Check the health of chat separately, since moderation fails closed. |
| Backup and vendor | Alert on no successful off-host backup in 26 hours, on spending thresholds, on TLS expiry within 14 days, and on quota or paid-plan expiration before evaluation closes. Review vendor account notices daily and test alert delivery at launch. |

No external monitor, paging service, vendor quota alert or hosted dashboard has been configured. Keep monitoring independent of visitor traffic and the developer's computer.

## AI quotas and recovery

Set server-side provider/key/model through the private production environment file. Confirm that the selected account can sustain the [modeled request and token load](HOSTING_COSTS.md#ai-request-and-cost-projection). For a new Gemini project, explicitly select an available model such as `gemini-3.1-flash-lite` and set rates for that model. The old default can be unavailable to new projects. Run `compose run --rm --no-deps provider-check` with the intended configuration before public acceptance. If configuring a secondary, probe it as the selected vendor separately.

`AI_COMMENTARY_BATCH_SIZE` defaults to 6 (range 1–12) and `AI_COMMENTARY_BATCH_WAIT_MS` defaults to 12,000 (range 0–30,000). Waiting is based on the oldest eligible PostgreSQL job. Fenced leases protect individual writes. One response may include valid and invalid rows. A duplicate or missing sequence only affects that delivery. Batches provide a shared policy and a compact ball-only record. The model selects an emphasis per exact sequence and the server renders the associated verified facts, with no model-written numbers or applied perspective from another row.

`AI_JOB_REQUESTS_PER_MINUTE` and `AI_JOB_REQUESTS_PER_DAY` bound primary background requests across replicas. Set `AI_FALLBACK_PROVIDER` and the secondary model/key plus `AI_FALLBACK_REQUESTS_PER_MINUTE`/`AI_FALLBACK_REQUESTS_PER_DAY` for failover. Use the latest account quota. Keep headroom for chat and Ask, which retain independent request budgets and moderation policy. The worker respects an HTTP 429 `Retry-After` on that provider's shared Redis gate. Availability, quota and invalid-envelope failures can fail over once. A safety-blocked plan is not retried through another provider in the same attempt. Absent or invalid rows stay in PostgreSQL under jittered exponential or rate-limit-aware retry. A successful generated revision replaces the provisional fallback; already completed jobs stay complete.

Set the four `AI_*_INPUT_USD_PER_MILLION` and `AI_*_OUTPUT_USD_PER_MILLION` values as applicable to the selected models. Obtain per-provider hourly metering locally with the following query through the deployment runbook's Compose helper. Use the provider's dashboard to reconcile invoice totals and all across-project traffic. Compare trends across two or more hours before lowering budgets.

```sh
compose exec -T postgres psql -X -U postgres -d krikbuzz <<'SQL'
SELECT provider, model, task, sum(requests) AS requests,
       sum(failed_requests) AS failed, sum(rate_limited_requests) AS rate_limited,
       sum(unmetered_requests) AS unmetered, sum(unpriced_requests) AS unpriced,
       sum(input_tokens) AS input_tokens, sum(output_tokens) AS output_tokens,
       round(sum(estimated_nano_usd) / 1000000000, 4) AS estimated_usd
FROM ai_usage_hours
WHERE hour >= now() - interval '24 hours'
GROUP BY provider, model, task ORDER BY provider, model, task;
SQL
```

Requests billed without a response, usage lost while metrics write fails, interactive chat and Ask, and discounted token rates can differ from these worker figures. Never treat an empty metric or zero estimate as proof of free usage. Restore vendor access and allow the worker to clear its due backlog rather than dropping pending deliveries.

## Backups and sequence-safe recovery

Run the daily checksum-verified logical backup and copy it to encrypted off-host storage. Keep a pre-deploy copy, at least seven daily copies and a weekly copy through evaluation. Test restore in an isolated database and compare the stable match ID, message sequence, counts and last event hash. Keep the latest observed public head and timestamp independently of the VPS. For disk loss, a nightly dump alone has up to a 24-hour durability gap. For a smaller loss window, use verified off-host PostgreSQL WAL archiving or a durable PostgreSQL service with PITR in addition to logical backups. The shipped topology does not configure WAL archiving.

If data loss is suspected, keep the affected stream closed while restoring. A restored `demo` head below the last published sequence must not be reopened on the same ID. Replaying from a stale restore and starting the simulator would reuse published sequence numbers or hide committed history. Recover the missing WAL or rows from a durable copy and compare the restored prefix before public cutover. If data cannot be recovered, record the incident and resolve the evaluator impact before resuming. Normal process restarts use the same volume and retain all committed deliveries. [Backup and restore commands](DEPLOYMENT.md#backup-and-recovery).

## Acceptance and evidence

- On a provisioned host, first record unattended boot and 24 hours of monotonic progress before testing failure-injection. Sample disk, CPU, memory, egress and AI backlog over at least 24 hours, then check growth again after 72 hours. Measure actual gaps between committed deliveries. Verify the maximum is at most three seconds during healthy operation.
- During a planned low-traffic window, verify a crashed simulator automatically restarts and the next delivery advances the stream. Restart PostgreSQL and Redis individually. Verify new and reconnecting clients recover the ordered stored prefix. Restart the host separately and verify a fresh TLS connection, unchanged fixture history and automatic simulator start. Exercise a worker with an in-flight job against the configured provider and confirm fallback recovery. Use the release smoke to exercise all required HTTP paths, including chat approval and the private admin path.
- From the PostgreSQL host, run `compose run --rm --no-deps verify pnpm verify:release --same-host-load --clients 50 --balls 120` through the real public HTTPS origin. Require all 6,000 client-ball pairs under one second including the clock margin, zero misses/duplicates/reordering and successful replay. Confirm outside-network reachability independently. Record the version, host/date, ingress, latency distribution and fault drill results. [Acceptance verifier](DEPLOYMENT.md#provision-an-administrator-and-run-public-checks).

The local production rehearsal passed 50 simultaneous clients through the trusted Caddy proxy for 120 autonomous deliveries. All 6,000 client-ball pairs arrived in order under one second, with a conservative maximum of 318.7 ms, and the verification replay passed. Over a 4.51-minute healthy post-restart database sample, 136 sequences were contiguous and the maximum gap was 2,023 ms. These samples include no public network hop or real AI traffic. Public TLS/WSS, credentialed vendor throughput, sustained availability, alert delivery and host restart remain release gates. [Test report](TEST_REPORT.md#unattended-operation-rehearsal), [performance report](PERFORMANCE_REPORT.md#unattended-operations-proxy-verification).

## Prompt 13H-A Free AI rollout after approval

This procedure applies to the local 13H-A candidate after competition updates are allowed. The submitted public instance still runs application release `72818c3` with no model provider key.

1. In the existing Groq organization's [Limits dashboard](https://console.groq.com/settings/limits), confirm that the organization is still Free and check its current `openai/gpt-oss-20b` limits and remaining usage. The isolated Prompt 13F responses confirmed 100 requests/day and 8,000 tokens/minute at the time of that test. Groq's public table lists 10 requests/minute and 200,000 tokens/day for this Free model. Groq applies these limits to the organization, which can include other API keys. Reserve capacity for any other usage or keep this the only application using that allowance. When the account lists separate input and output minute limits, set the local combined token/minute cap no higher than either. Lower caps round workload budgets down. [Groq limits and headers](https://console.groq.com/docs/rate-limits) · [Credentialed evidence](TEST_REPORT.md#prompt-13f-credentialed-groq-verification).
2. Provision a separate production key in the same confirmed Free organization. Enter it directly into the existing owner-only `.env.production` file on the VM, using a private editor. Retain mode `0600`. Keep the Prompt 13F diagnostic key confined to its isolated procedure. Set `AI_PROVIDER=groq`, `GROQ_MODEL=openai/gpt-oss-20b`, and `GROQ_API_KEY` privately. Set the four ceilings below to those values or lower according to the account and remaining capacity. Keep the zero-cost overlay applied and run Compose validation with `config --quiet`. The overlay withholds credentials from the standalone `provider-check` service.
3. Use the approved revision and prebuilt images, preferably built off the small Azure VM. Record the previous image tag and take a verified PostgreSQL backup. Preserve the Compose project name, Azure static IP and DNS label, `PUBLIC_HOST`, and the PostgreSQL, Redis AOF and Caddy volumes. Once a rollout window is approved, recreate the API using `up -d --no-deps --no-build --wait api` with both production Compose files and the private env file. The sole gateway may briefly disconnect clients. They resume through PostgreSQL; the separate simulator keeps running. Verify health, trusted WSS, scoring and replay before recreating only `worker` with the same flags. If uninterrupted gateway service is required for the rollout, stage a tested second gateway and ingress cutover after checking VM headroom.
4. Within the confirmed quota, use the ordinary public app to check approved chat, rejected chat excluded from history, and a grounded Ask response. Inspect sanitized dispatch records and `ai_usage_hours` for real provider usage. Wait for fresh commentary and an innings end and check `source: generated` and three grounded highlights. Preserve ordinary pacing and the shared quota; failures and missing usage count against it. Compare scoring progress and provider usage before and after. If verification fails, clear the provider selection and key privately or restore the previous image and config, then recreate only the affected API and worker. Keep the Redis volume. If it is lost, check actual organization usage before re-enabling or allow a full 24-hour admission window to pass.

```dotenv
AI_PROVIDER=groq
GROQ_MODEL=openai/gpt-oss-20b
AI_GROQ_FREE_REQUESTS_PER_MINUTE=8
AI_GROQ_FREE_REQUESTS_PER_DAY=90
AI_GROQ_FREE_TOKENS_PER_MINUTE=7200
AI_GROQ_FREE_TOKENS_PER_DAY=180000
```

| Workload | Attempts per rolling day | Reserved share of daily tokens | Minimum spacing |
| --- | ---: | ---: | --- |
| Chat moderation | 65 | 108,000 (60%) | Per-user chat limits apply |
| Ask classification | 10 | 36,000 (20%) | Per-caller Ask limits apply |
| Commentary | 10 | 23,400 (13%) | Two hours |
| Innings summaries | 5 | 12,600 (7%) | Four hours |

Every admitted dispatch is charged to the shared rolling minute and day limits before generation. Redis confirms the reservation in its local append-only file on a dedicated quota connection. The minute uses a conservative UTF-8 prompt and schema reservation plus capped completion and provider framing. The day reconciles to reported usage, keeping the reservation if usage is missing. Groq remains the authority for server-side tokenization and organization usage. Background calls leave interactive minute headroom. A provider 429 cools all pools for its effective retry window. The hourly PostgreSQL meter records dispatched Free attempts by task and returned tokens. Response schema validation still determines whether results can be accepted.

Free-mode commentary and summary jobs write a single terminal fallback when quota, freshness or provider validity prevents generation. Commentary batches containing a ball older than two minutes and summaries older than 15 minutes use factual rendering. Expiring leases recover faults before persistence. Completed results and ball history remain available, and old provisional fallbacks stay outside the Free worker's runnable backlog. A failed moderation decision never publishes chat. Known Ask questions continue on deterministic facts. [Local AI capacity review](HOSTING_COSTS.md#prompt-13h-a-production-ai-capacity).

## Prompt 13G-A public acceptance plan

The ₹0 budget in Prompt 13G-A2 governs these gates. Account setup and provisioning require separate approval. [Zero-cost candidates and prerequisites](HOSTING_COSTS.md#zero-cost-deployment-qualification).

1. **Preflight after approval.** Record account type, exact region, credit balance and expiry, quota, backup allowance, and the Groq Free organization settings without recording secrets. Confirm ordinary usage, restores and expected egress fit the allowed balance through January 31. Leave the no-charge and spending protections in place. Configure independent public HTTPS and WSS monitoring, operator-independent boot and a free hostname valid through the evaluation window. Run the bounded provider diagnostic within the verified account allowance before enabling provider requests.
2. **Unattended operation.** Before the first visitor or verifier, record a quiet no-client interval from PostgreSQL. Verify autonomous `demo` progress under the three-second healthy maximum, durable volumes and automatic start after host reboot. Monitor for 24 hours and review growth again at 72 hours. Record gaps and replay across innings and fixture boundaries, restarts, readiness, certificate expiry, CPU steal, disk space and WAL, database pool, relay lag and Redis pressure. Keep an independent external heartbeat and expected next sequence, and keep dated evidence through January 31.
3. **Live AI capacity.** With the verified provider, spot-check genuine generated commentary, innings highlights, chat approval and rejection, and grounded Ask outputs within the approved limits. Measure generated coverage, fallback labels, due jobs, request usage and 429 counts. The reduced profile admits limited editorial work and skips retrying previously published fallback. Confirm scoring continues through quota exhaustion and chat still fails closed. Full genuine commentary coverage remains unqualified at ₹0.
4. **Public 50-client qualification.** Before measuring, record release SHA, region, ingress, clock bound and planned run windows. With the real worker active, run the [committed 50-client verifier](DEPLOYMENT.md#provision-an-administrator-and-run-public-checks) against the public HTTPS origin from the database host. It compares each of the 6,000 client-ball receipts with durable history over WSS and requires every conservative latency below 1,000 ms, zero misses, duplicates, ordering errors, invalid frames and disconnects, plus exact replay. Independently verify reachability and reconnect from outside the VPS. For a remote quantitative load run, record synchronized clock error and include that error in the per-pair bound. Record drift, percentiles and worst pair, and retain every attempted run. A failed run blocks acceptance until the cause has been addressed and requalified. Prompt 13D's first local run delivered all 6,000 pairs but 50 exceeded the threshold, with a 1,232.5 ms maximum. Its unchanged rerun passed with an 88.6 ms maximum. [Prompt 13D measurements](PERFORMANCE_REPORT.md#prompt-13d-websocket-regression).
5. **Recovery and durability.** Verify checksum-checked off-host backup and isolated restore, compare replay through the last externally recorded public cursor, and verify the existing full prefix before any cutover. Exercise individual API, simulator, Redis and database restarts, plus host reboot, outside the steady-state latency measurement. A single host cannot provide automatic cross-host failover. A nightly logical backup alone leaves a potential gap after disk loss. Qualify WAL/PITR or equivalent recovery if required for that fault, and keep `demo` closed if its published prefix cannot be recovered. [Sequence-safe recovery](#backups-and-sequence-safe-recovery).

### Reproducing the credentialed probe

The committed `apps/api/test-support/ai-smoke.ts` and `provider-check` Compose profile can repeat the synthetic commentary, summary and intent diagnostic with at most three calls. Use a privately configured ignored file and an isolated process, after confirming the account's permitted spend or Free quota. The [Windows commands](TEST_REPORT.md#repeat-only-the-diagnostic-on-windows) avoid passing a key on the command line or starting a continuously running worker.

The exact 11-call Prompt 13F feature probe, dispatch guard and ledger were local ignored artifacts. A fresh checkout contains the controlled integration tests and public smoke tool. It lacks the full live feature probe with a shared cap. Before using a future reproducible probe as evidence, review a versioned one-shot harness with a common pre-dispatch cap, redacted usage, a model and endpoint allowlist, stops on quota or authentication errors, synthetic data, disposable services and secrets confined to the probe process. Keep the existing three-call and controlled-suite outcomes separate from that check.
