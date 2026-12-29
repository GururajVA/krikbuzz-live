# Krikbuzz Live final handover

This is the operator's starting point for maintenance through **January 31, 2027**. The public endpoints stay at the addresses already submitted. [GitHub repository](https://github.com/GururajVA/krikbuzz-live) · [Live application](https://krikbuzz-live-va.malaysiawest.cloudapp.azure.com).

## What is running

Krikbuzz Live is a mobile-first simulated T20 match centre. The `demo` match continues without a browser. Spectators see scores and recover missed deliveries from an exclusive sequence cursor. Fans can register, predict overs, view standings, chat with moderation, and ask questions answered from committed match evidence.

Next.js 16 and React 19 render the web app, using TypeScript, Zod, TanStack Query and Zustand. Node.js 24 runs Express 5 and `ws` for HTTP and WebSockets. The simulator commits each ball, score changes and an outbox row together in PostgreSQL 17 through Prisma. The relay uses Redis 8 Pub/Sub to wake gateways. Gateways reconcile and replay from PostgreSQL when a hint is missed. Redis also handles shared admission and the append-only AI quota ledger. BullMQ runs the separate foundation queue probe. The production worker leases durable PostgreSQL jobs for editorial work and wicket notifications. The hosted provider is Groq, with deterministic factual fallback and fail-closed chat moderation. The scorer runs independently of provider work. pnpm manages the workspace. [Architecture](../ARCHITECTURE.md) · [Data model](DATA_MODEL.md) · [Cricket rules](CRICKET_RULES.md) · [API contract](API_CONTRACT.md).

Docker Compose runs the web process, one public API gateway, simulator, relay, worker, PostgreSQL, Redis and Caddy on the existing Malaysia West Azure Student VM. Caddy terminates HTTPS/WSS at the submitted hostname. Retain the Standard static IPv4 address, its `CanNotDelete` lock, the DNS name and the persistent PostgreSQL, Redis and Caddy volumes. The local two-gateway profile has separate verification. Production has a single gateway and VM. [Deployment runbook](DEPLOYMENT.md) · [Operations](OPERATIONS.md).

## Final requirements summary

The evaluation below keeps historical testing separate from what was observed on the submitted deployment. Prompt 14B provisioned one authorized administrator, superseding the earlier audit's missing administrator finding. No new evaluator scores are assigned. [Full requirement-by-requirement evaluation](FINAL_EVALUATION.md) · [Test matrix](TEST_MATRIX.md).

| Requirement | Implementation and verification | Remaining boundary |
| --- | --- | --- |
| **M1 Authentication and roles** | **Working, publicly verified.** Hosted fan signup and login, one private admin login and role lookup, and guest 401 and fan 403 on the protected action were verified. Expired token, duplicate account, role escalation and admission cases have isolated test coverage. | The admin smoke used an intentionally absent fixture to verify the protected lookup without advancing `demo`. |
| **M2 Autonomous cricket and scorecards** | **Working, publicly verified.** The simulator uses the 2.75-second target, PostgreSQL keeps the stable `demo` stream and unique internal fixture and innings keys, and stored score snapshots and historical order have been checked. An authorized manual due-slot update and rarer scoring branches have automated coverage. | The hosted admin was verified through match lookup. A due-slot manual mutation on live `demo` was outside the smoke scope. |
| **M3 Native WebSockets and replay** | **Pass in the measured public scope.** The required `/ws?matchId=demo&since=<seq>` path, increasing sequence, ordered catch-up and external 50-spectator test have direct evidence. | Longer, multi-region, and sustained tests remain separate. |
| **M4 Predictions and leaderboard** | **Working, with partial hosted evidence.** Body-only fan submission, three persisted settlements and the two auxiliary update types were verified in production. Isolated tests cover locking races, deduplication, rollover, cancellation, 10/3/0 points, ranks and ties. | The sampled live leaderboard had no ranked entries. Full boundary, tie and cutoff coverage remains isolated. |
| **M5 Moderated fan chat** | **Working within quota, with partial hosted evidence.** Genuine Groq approval and rejection were verified. Fail-closed behavior, atomic Redis rate limits and replay have isolated tests. | The current pool allows up to 13 moderation attempts per rolling day. Broader languages and live distributed throttling remain unverified. |
| **M6 Commentary and grounded Ask** | **Partial.** A genuine public six-delivery commentary batch and grounded Ask classification were verified. The score remains independent of model calls, and server-rendered factual fallback is labeled. | Two commentary attempts can cover up to 12 of around 31,418 deliveries per day. Continuous generated coverage and credentialed Gemini verification remain open. |
| **M7 Mobile-first frontend** | **Working, with partial hosted evidence.** Responsive mobile and desktop views, scoreboard updates, cached offline scorecard and resume were verified. Local Playwright covers additional flows and admin interaction. | Positive hosted admin interaction through the full UI, exhaustive feature-state coverage and physical screen-reader testing remain open. |
| **G1 Redis horizontal scaling** | **Locally and in CI verified, production partial.** Test gateways shared replay, admission and fan-out across replicas. | The Azure site runs one gateway with no separate failure domain. |
| **G2 Grounded innings summaries** | **Partial.** A genuine hosted three-highlight summary was verified. Job idempotency and factual fallback have isolated coverage. | One model-assisted summary attempt per rolling day limits coverage. |
| **Bonus A Wicket Web Push** | **Implemented and tested in isolation.** Subscription handling and browser notification display have controlled evidence. | VAPID is unconfigured on the public site. Hosted delivery is disabled. |
| **Bonus B Offline PWA** | **Pass in the tested public Chromium scope.** Installability diagnostics, timestamped offline scorecard and ordered cursor recovery passed against the submitted origin. | Physical home-screen installation and the broader device matrix remain unverified. |
| **Bonus C Voice Ask** | **Partial.** The voice interface is deployed and its permission and editable-text path have controlled browser evidence. | Actual spoken capture and audible playback on a supported physical device remain unverified. |

## Revisions and evidence

The repository was verified public on `main`, with GitHub's creation timestamp of **December 25, 2026, 16:53:59 UTC**. The submission still points to the same repository and public app. Long-term availability through January 31 remains time-dependent.

| Surface | Verified reference |
| --- | --- |
| Public `main` before handover | `6a3d39d2da24629779524c2b87e99339505e9776`. Its exact GitHub Actions run passed both jobs. [Baseline CI](https://github.com/GururajVA/krikbuzz-live/actions/runs/52367747173). |
| Reviewed study-material commit | `25b11f0e694f7790e1e337c580af44aaa3f8a80f`, with the handover's small follow-up corrections to chat admission and latency wording. |
| Initial handover publication | `c569002d227a04004d69863fccf6360ff3f48eb3`. Both jobs passed on that exact commit. The overnight checks below were performed after publication. [Handover CI](https://github.com/GururajVA/krikbuzz-live/actions/runs/52373989264). |
| VM checkout and deployed API/worker | `bd0264ce79d997732e05229e0aff76ed11f96971`. |
| Deployed simulator, relay and web | `72818c39c950ce26cb707c3d27c80a8ffd50744c`. |

Repository documentation and live images have separate revisions. Use the GitHub commit's action result for the exact public `main` you are reviewing. The two CI jobs are `verify` and `production-rehearsal`. They cover formatting, lint, TypeScript, Vitest, integration and Playwright checks, and a disposable production Compose rehearsal with the backup regression. All 31 keyless unit tests also passed locally during the handover. The public smoke check supplies separate deployment evidence. [Public main](https://github.com/GururajVA/krikbuzz-live/tree/main) · [CI history](https://github.com/GururajVA/krikbuzz-live/actions/workflows/ci.yml) · [Workflow](../.github/workflows/ci.yml).

| Evidence | Observed outcome and scope |
| --- | --- |
| Handover public smoke on December 28 and 29, 2026 UTC | The homepage and readiness returned 200. Liveness returned exactly `{"status":"ok"}`. On December 29, WSS resumed from `53564` and delivered `53565` through `53570` in order, including a new ball. All six matched committed HTTP history. PostgreSQL advanced `53573 → 53576` in a separate seven-second observation without submitting a delivery. |
| Bounded production load | Fifty external spectators observed eight deliveries, giving **400/400** received pairs with no misses, duplicates, reordering or disconnects. **508.1 ms** was the conservative maximum. One earlier local 50×120 run received all 6,000 pairs with 50 late and a 1,232.5 ms maximum. The successful rerun leaves that prior result intact. [Performance measurements](PERFORMANCE_REPORT.md). |
| Credentialed AI | Isolated and hosted Groq tests verified moderation, classified Ask, commentary and a three-highlight summary. The handover sent zero requests to Groq. [Hosted AI record](TEST_REPORT.md#prompt-13h-b-hosted-groq-free-pilot) · [Free-plan coverage](FINAL_EVALUATION.md#real-ai-and-free-plan-coverage). |
| Recovery and access | One production administrator and fan denial were verified in 14B. An encrypted archive restored in disposable PostgreSQL with 34,882 contiguous deliveries and 33 validated foreign keys. Event 34882 matched public history. [14B verification](TEST_REPORT.md#prompt-14b-operational-verification). |
| VM snapshot | All eight application and supporting containers were running with zero recorded restarts on the inspected containers. TLS 1.3 validated, with the observed leaf expiring **March 27, 2027 at 12:07 UTC**. The latest inspected data filesystem was 14% used with about 106.6 GiB available. These are point-in-time observations. |

## Approved operating limits

- **₹0 out of pocket.** Azure for Students was Enabled with spending protection **On** in this audit. The latest owner-reported balance in the record was **₹9,182 on December 28 IST**. The earlier 35-day projection to January 31 was approximately **₹6,900** in Student credits including margin. Treat these figures as a dated balance and a scenario forecast. Check the Student dashboard for actual draw and expiry. Traffic, egress and disk transactions influence the cost. [Credit model](HOSTING_COSTS.md#prompt-13i-azure-credit-forecast) · [Azure spending limits](https://learn.microsoft.com/en-us/azure/cost-management-billing/manage/spending-limit).
- **Groq Free.** The current app guards 18 attempts per rolling day, eight per minute, 180,000 tokens per day and 7,200 per minute. The day allocation is 13 moderation, two Ask, two commentary and one summary. The read-only VM sample showed seven app reservations and healthy Redis AOF writes. Separate organization limits also apply. Deterministic known Ask answers can work with provider exhaustion when admission is available. Chat fails closed and editorial output is labeled fallback when no model result can safely be used. [Quota runbook](OPERATIONS.md#ai-quotas-and-recovery).
- **Single VM and single gateway.** Credit exhaustion, loss of the VM or volume, and traffic beyond the measured scenario can affect availability. An encrypted local checkpoint does not contain deliveries that committed after it. Keep the existing spend protection and preserve the submitted URL while escalating any risk to the project owner. [Known limitations](KNOWN_LIMITATIONS.md).

## Daily checklist through January 31

1. **Review the Student balance and forecast.** Record the current balance, recent cost and expiry. Compare the remaining credit to the remaining runway with a margin. If the forecast approaches the balance, review disk transactions and public egress first. Keep spending protection On and seek approval before any resource change.
2. **Read public health and scoring.** From another network or workstation with Node 24, run the read-only probe below. It compares a public snapshot to a new WSS ball. After a network incident, reconnect from the last applied `seq` and compare the contiguous suffix with `GET /api/matches/demo/balls?since=<seq>`. If liveness passes but scores stall, check `/api/score-readiness` and simulator logs. If only full `/api/readiness` fails, inspect Redis and public replay separately. [Operations checks](OPERATIONS.md#health-resources-and-alerts).
3. **Check the latest backup.** On the existing authorized host, use the timer and service commands below. Expect a completed archive after the daily **02:15 UTC** run, with the manifest and SHA-256 check intact. Retain the seven latest successful nightly archives and the separately kept manual archives. Investigate a failed service or a newest verified archive older than 26 hours. The first observed automatic trigger was December 29 at **02:15:49 UTC**. The service exited successfully, and the new on-VM archive passed SHA-256 with a minimum included sequence of **48614**. That archive is separate from the previously restored off-host checkpoint at **34882**. [Backup checkpoint](OPERATIONS.md#daily-backups-and-retention).
4. **Inspect AI usage without an AI test call.** Review the existing rolling-day ledger, sanitized hourly usage and worker backlog, Redis AOF write status and provider cooldown. Treat repeated chat 503 or extra factual fallback as an engagement alert. Confirm scores still advance and leave the caps unchanged. [Quota and fault evidence](TEST_REPORT.md#prompt-13i-production-stability-and-recovery).
5. **Check the uptime run history.** Look for recent successful runs with event `schedule`, distinct from the green CI workflow and manually dispatched probes. If scheduled checks go missing, use the read-only public probe. Record incidents, the latest known public `demo` sequence and timestamp outside the VM in a private operator log. [Monitoring workflow](https://github.com/GururajVA/krikbuzz-live/actions/workflows/public-uptime.yml).

```text
node infrastructure/production/public-uptime.mjs https://krikbuzz-live-va.malaysiawest.cloudapp.azure.com
systemctl list-timers --all krikbuzz-backup.timer
systemctl show krikbuzz-backup.service -p Result -p ExecMainStatus
```

The Node command runs from a checkout. The systemd commands only read status on the VM. Use the existing checksum manifest from the accessible archive directory to recheck with `sha256sum -c` and avoid copying archive contents into logs or GitHub.

## Weekly checklist through January 31

- **Refresh the off-host checkpoint.** Arrange a manually approved transfer to an existing private destination using the encrypted procedure. Encrypt before transfer and verify both the ciphertext and the underlying archive. Store the decryption identity separately. Before relying on the copy, restore it to a separate disposable database and check constraints, contiguous sequences and at least one public event. Retain the checkpoint sequence separately from the live head. [Encrypted copy and drill](OPERATIONS.md#encrypted-windows-checkpoint).
- **Check disk growth, networking and TLS.** Review `df -h`, archive rotation, PostgreSQL and WAL growth, Redis memory, logs and egress. Investigate disk usage above 70% or less than two weeks of forecast runway. Review trusted certificate validity and renewal warnings while retaining Caddy's TLS volumes and the static-IP lock. Investigate expiry within 14 days. [Resource thresholds](OPERATIONS.md#health-resources-and-alerts).
- **Review actual availability, alerts and credit trend.** Look for holes in scheduled workflows and liveness records, compare the latest Student balance with the forecast, and check whether dependency outages or read replays affected users. Keep a private recovery log, including which verified archive could be restored and its last matched sequence. [Known limitations](KNOWN_LIMITATIONS.md).

### Monitoring fallback

The GitHub workflow is configured for minutes 25 and 55 UTC. The December 28 check found no scheduled runs. The December 29 check verified two real `schedule` runs at **02:32:59 UTC** and **02:37:53 UTC**. Both passed the public probe. The first run's log confirmed trusted HTTPS, exact liveness and a WSS score advance. The earlier controlled failure notification reached the owner. This verifies automatic execution and the separate notification test. Actual start times can vary, and these runs do not establish sustained cadence or uptime. [First scheduled run](https://github.com/GururajVA/krikbuzz-live/actions/runs/52433928228) · [Second scheduled run](https://github.com/GururajVA/krikbuzz-live/actions/runs/52434557315) · [Alert receipt evidence](TEST_REPORT.md#prompt-14b-operational-verification) · [GitHub scheduling limits](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule).

If the owner approves an independent alternative, UptimeRobot documents a Free plan with five-minute keyword checks and email alerts without a payment card. Use one keyword monitor targeting the existing public `/api/health` with `{"status":"ok"}` as the expected text. A match checks availability and presence of that text. The existing Node probe checks exact-body equality and scoring progress over WSS. Keep it and the ordered replay check separate. Setup and failure-notification testing require the owner's approved account and destination. This handover activated nothing. [UptimeRobot Free plan](https://uptimerobot.com/free-uptime-monitoring/).

## Recovery and rollback

1. **Scope the failure.** Record the last known public sequence, symptoms and current image tags. Read exact health, score readiness, dependency readiness, sequence progression and service logs. A lagging relay is different from a stopped scorer. Redis notices are advisory, so PostgreSQL replay can recover a missed notice.
2. **Preserve the original state.** Keep the existing VM, static address, DNS label, TLS state, snapshots and named volumes. Verify a backup before any approved migration. Preserve both the failed data and the last working images. Keep secrets and recovery artifacts in private storage.
3. **Separate an application rollback from data recovery.** For an approved app rollback, use the retained prior image only if it is compatible with the current schema. Replace only the needed service and preserve the Compose project and volumes. Check trusted HTTPS, exact health, continuing sequences, replay and affected writes after the intervention. Documentation-only releases require no deployment. [Update and rollback procedure](DEPLOYMENT.md#updates-and-rollback).
4. **Restore only to an isolated target first.** Verify checksum and archive readability, restore transactionally to disposable PostgreSQL and compare the restored `demo` prefix with the last known public sequence. Keep `demo` closed if the restored head is lower. Reusing a public sequence for new balls would invalidate client replay. Recover the missing committed events before any separately approved cutover. The manual copy is verified through **34882**, and recurring off-host export and point-in-time recovery remain open. [Sequence-safe recovery](OPERATIONS.md#backups-and-sequence-safe-recovery).

## Learning material and publication decision

Publish the four reviewed learning files together. They explain the public code, use hypothetical or already verified examples, and cross-link to each other. Keep personal rehearsal answers and recordings, administrator values, environment files, backup archives and decryption identities in private storage. The project disclosure describes development assistance and does not claim sole manual authorship. [AI-assisted development disclosure](../README.md#ai-assisted-development).

- [Developer guide](DEVELOPER_GUIDE.md) for implementation, alternatives and diagnostics.
- [Code walkthrough](CODE_WALKTHROUGH.md) for ten execution flows and a 20-minute technical walkthrough.
- [Interview preparation](INTERVIEW_PREPARATION.md) for source-backed explanations and follow-ups.
- [Learning roadmap](LEARNING_ROADMAP.md) for the two-hour introduction and practical checks.

## Future improvements by priority

1. **Track scheduled checks over time and refresh encrypted recovery copies.** The first automatic runs passed. A fresher independently restorable copy reduces the immediate data-loss window. Qualify any new monitor or storage destination before activation, and use only covered credits or a verified no-cost plan.
2. **Qualify sustained operation within the existing budget.** Collect dated backup, disk, credit, egress and public-score evidence to January 31. A longer, bounded WebSocket run from multiple networks can measure capacity beyond the current sample. Keep the original one-host test scope visible.
3. **Increase genuine AI coverage only after validating capacity, moderation quality and cost.** Retain the current Free caps until a safe replacement is verified. Sampled model output and explicit fallback keep expectations accurate.
4. **Expand redundancy and real-device testing if justified.** A second public gateway could address one process failure. Host and disk failover need separate planning. Test phone installation, voice and push separately before making broader hosted claims.
