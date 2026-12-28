# QA test report

Independent local audit on December 26, 2026. The review started from `e080997` and used fresh PostgreSQL databases for API, browser and performance work plus local Redis. Tests use the public path on an actual API listener wherever the wire shape is under review. AI and browser speech fixtures are explicitly marked below. [Requirements](REQUIREMENTS.md) · [Evaluation matrix](TEST_MATRIX.md).

## Public contract

The [external client test](../apps/api/test/contract.integration.test.ts) uses native `fetch` and `ws`, manually specified JSON and explicit Bearer headers. It inspects exact public envelopes, method behavior, the status and complete JSON text of health, and the WebSocket text opcode. It verifies the request shapes against the supplied contract and cross-checks ball history and the WebSocket frame against the same stored delivery.

| Operation | Verified wire behavior |
| --- | --- |
| `GET /api/health` | HTTP 200 and exact `{"status":"ok"}`. A PostgreSQL connection interruption leaves liveness up and readiness unavailable. |
| `POST /api/auth/signup` and `/api/auth/login` | Signup accepts `{email,password,name}` and returns 201. Login accepts `{email,password}` and returns 200. Both return exactly `{token,user}` with public user fields. Email normalization, duplicate email, error equivalence, validation, hashing and token verification have integration coverage. |
| `GET /api/matches` | Public `{matches:[...]}` includes `demo` and a separately seeded match. |
| `GET /api/matches/:id/balls?since=<seq>` | Public `{balls:[...]}` uses an exclusive ascending sequence. A current cursor returns an empty array, and repeated `since` is rejected. Multi-page history tests compare replay with durable scorecards across cycle rollover. |
| `POST /api/matches/:id/predictions` | The original external-client audit exercised body-only acceptance for an eligible first-cycle over, plus auth and validation errors. Prompt 13D added regression coverage for body-only acceptance after fixture rollover and stale explicit IDs. The optional `If-Match` behavior is described in the [prediction contract](API_CONTRACT.md#m4-predictions-and-leaderboard). |
| `GET /api/matches/:id/leaderboard` | Public `{cycle,leaderboard:[...]}`. Existing tests verify nonempty standings, ties, accuracy and live revisions on two replicas. |
| `POST /api/matches/:id/chat` | Requires a signed-in user and `{text}`. The external process rejects invalid input and returns 503 when moderation is unconfigured. Controlled-provider integration verifies approved 201 `{message}`, rejected 422, six attempts across replicas and absence of rejected data in history or WebSockets. |
| `POST /api/matches/:id/ask` | Guest `{question}` request returns HTTP 200 with exactly `{answer}`. Tests cover auth when supplied, prompt rejection, deterministic answers and snapshot-consistent stats. |
| `POST /api/matches/:id/simulate` | Guests receive 401, fans 403 and authorized administrators can commit a due ball. The test compares the resulting ball with the WebSocket and history payloads. |
| `/ws?matchId=<id>&since=<seq>` | Public JSON text frame uses `{type:"ball",seq,...}`. Replay, auxiliary state revisions, origin and cursor validation, heartbeat, and slow-reader policies have separate checks. |

The actual evaluator suite was unavailable. The [API contract](API_CONTRACT.md) records the supplied wire contract, how body-only predictions resolve a fixture and the optional protection for an explicitly selected window.

## Functional and fault verification

| Requirement | Locally exercised evidence |
| --- | --- |
| R01–R02, T03 | Legal deliveries, extras, boundaries, strike, dismissal, over completion, innings completion, chase and run rates through the reducer. Real PostgreSQL tests verify rollback, simultaneous simulator/admin calls, the three-second healthy cadence, restart and monotonic sequence across cycles. Stored deliveries reconstruct the resulting score. |
| R03–R04, T01–T02 | Replay while actively committing deliveries, isolated rooms, duplicate and out-of-order Redis notices and a final unpublished ball. One gateway restarts during a Redis connection cut. A separate PostgreSQL TCP interruption verifies 503 readiness, healthy liveness and replay `[2,3,4]` after reconnect. Browser network loss recovers from the visible cursor. The load harness records every client-ball pair. [Performance report](PERFORMANCE_REPORT.md). |
| R05–R06 | Concurrent same-user submissions, an over-start race with a wide, six legal balls, all extras, incomplete-over cancellation, retries, tied ranks and fixtures cycling. Concurrent settlement inserts one result per prediction and fans receive leaderboard revisions through either replica. |
| R07 | Duplicate chat requests, isolated room pagination and Redis admission, hostile prompt handling, invalid provider responses, request timeout and provider unavailable states. Browser checks render markup as plain text. |
| R08–R10, T07 | Durable commentary and summary jobs, double claims and stale lease fences, timeout fallback and later upgrade, malformed output, fabricated statistics and unsupported questions. Scoring and WebSockets keep delivering while a model request is held. Controlled providers verify strict selection, and summaries contain three rendered facts. |
| R11–R13 | Push preference and encrypted sender checks, synthetic notification dispatch to a real Chromium service worker, offline hard reload and exact cursor recovery, permission denial and editable transcript through Ask. Vendor delivery, native recognition and physical-device playback remain unverified. |
| R14 and M7 journeys | Production-built mobile and desktop browser suites cover fixture discovery, account/authentication, admin action, predictions, standings, scorecards, chat, and Ask. Accessibility checks exercise semantic labels, keyboard operation, readable score freshness and preserved commentary position. Full manual assistive-technology coverage remains open. |
| E02, E06 | Migrations and seeding succeeded from empty, isolated PostgreSQL databases. The BullMQ integration runs a real Redis-backed job. Duplicate processing is covered for chat requests, settlement, intelligence and push work identities. Hosted restart, backup restoration and persistent storage across deployment are release checks. |

## Execution and open checks

| Check | Executed result |
| --- | --- |
| Unit suite | 23 passed. New checks cover encoding error classification, proxy configuration and exhausted moderation budget. |
| PostgreSQL and Redis integration | 35 passed. A separate contract, real-time and simulation rerun passed all 10 cases after buffering changes. The prediction and contract rerun passed all six cases after narrowing and sequencing the prediction read projections. |
| Production Chromium Playwright | 18 passed on the final build across mobile emulation and desktop. |
| Build and hygiene | Frozen lockfile, Prisma generation, migrations, seed, lint, formatting, strict type checking, production builds, local documentation links and Compose config checks passed. Repository and static browser scans found no secret. The submission draft has three lines and 349 characters. |
| Credentialed AI smoke | Skipped with exit 2 because no live provider credentials were configured. Automated checks used controlled providers. |
| Public metadata | Anonymous GitHub API check confirmed the repository was public and created on December 25, 2026 at 16:53:59 UTC. The public revision was `8fd055f`. Hosted application behavior and longitudinal uptime remain unverified. |

Run `pnpm test:unit`, `pnpm test:integration`, `pnpm build` and `pnpm test:e2e` with the [documented local configuration](../README.md#automated-checks). The API and browser suites use separate migrated databases and Playwright uses the pinned full Chromium browser. See [known limitations](KNOWN_LIMITATIONS.md) for incomplete acceptance checks.

## Production image rehearsal

The final production images built from the lockfile and ran as non-root application users. The rehearsal used a new named PostgreSQL volume and authenticated Redis, a local Caddy certificate trusted by the native verifier, and two healthy API containers. PostgreSQL applied eight migrations and seeded `demo`. The sequence advanced from 9 to 12 without a visitor in six seconds. A later migration/seed retry preserved the existing fixture. Browser captures and navigation checks ran through the production proxy at desktop and mobile widths.

| Check | Local production result |
| --- | --- |
| TLS and routing | Validated Caddy configuration, HTTP 308 to the configured HTTPS origin, exact liveness and full readiness, native WSS, and replay from a prior cursor. PostgreSQL and Redis published no host ports. |
| Public API journeys | The release smoke exercised signup, login, feed, history, prediction, leaderboard, Ask, authenticated chat, guest and fan simulation denial, and authorized admin simulation. Credential-free chat correctly returned fail-closed 503. Real chat approval requires a provider key. |
| Isolated AI provider check | Rebuilt the production tools image, verified that the service receives only provider settings and joins only the application network, and ran it with no data services. It exited `2` as expected with no provider key. A credentialed run remains pending. |
| Deployment and recovery | Reapplying migrations and replacing both API containers preserved the demo fixture and advanced its head from 162 to 173. Killing the simulator Node process incremented Docker’s restart count and moved the sequence from 145 to 146. During a Redis stop, full readiness returned 503, score readiness returned 200, and a new WSS connection received sequence 95. The relay published that pending event after Redis returned. The worker persisted factual intelligence results with the provider unconfigured. |
| Database backup | `backup.sh` produced a checksum-verified custom dump. `pg_restore` restored the demo with head 109 and 109 stored deliveries into a separate database, and the validation query found the admin and prediction rows. |
| Load through Caddy | 50 clients received 30 balls each. All 1,500 client-ball pairs were present, ordered, and under one second. Conservative maximum was 247.1 ms. [Production topology timing](PERFORMANCE_REPORT.md#production-proxy-rehearsal). |

The public site, public-CA issuance, credentialed moderation and live AI generation, remote-device bonus flows and the **public** 50-client run remain pending until an approved host, DNS name and provider credentials are available. [Deployment runbook](DEPLOYMENT.md).

The release-preparation regression rerun passed 24 unit tests, 35 PostgreSQL/Redis integration tests and all 18 Playwright journeys. Local formatting, lint, strict types, production and host builds, Compose validation and Caddy validation passed. The production CI workflow includes a disposable TLS rehearsal. Its GitHub-hosted run awaits publication of this revision.

The provider tooling follow-up passed all 25 unit tests, lint, strict type checking and formatting. The rebuilt tools image compiled the workspace successfully.

## Unattended operation rehearsal

The local production topology booted with all nine PostgreSQL migrations and a continuous simulator. No traffic for 30 seconds saw `demo` advance from sequence 188 to 203. During a Redis stop it advanced to 207 with score readiness `200` and full readiness `503`, and full readiness recovered after Redis restarted. During a PostgreSQL stop score readiness returned `503`, then the head progressed from 211 to 215 after restart with API restart count unchanged at zero. A deliberately killed simulator process incremented its restart count from zero to one and the head advanced from 215 to 217. The real HTTPS history API returned all 217 deliveries in order. The health and resource sampler measured all three endpoints at `200`, 12 PostgreSQL connections and 1.53 MB Redis `used_memory` at sequence 297. The short local sample does not measure public capacity or month-long availability.

The follow-up suite passed 27 unit and 37 integration cases on a clean isolated PostgreSQL database and Redis. Batched AI tests exercised reordered, duplicate, fabricated and missing choices, independent retry, 429 handling, failover and cost metering. The credential-free provider check returned the expected exit code `2`. The host build, Docker builds, lint, type checking and formatting passed. Real provider keys, external monitors and a public host were unavailable. The provider compatibility and paid quota checks still require the hosted environment.

The follow-up ran the 50-client, 120-ball acceptance scenario through local TLS, with all 6,000 receipts and successful replay. Maximum latency was 318.7 ms including the clock margin. Over a healthy 4.51-minute database sample from sequences 218 to 353, all 136 deliveries were contiguous and the maximum stored delivery gap was 2,023 ms. [Performance results](PERFORMANCE_REPORT.md#unattended-operations-proxy-verification).

A new logical dump passed SHA-256 verification and restored successfully into an isolated database. The restored `demo` head was 410, with all 410 stored deliveries and the new `ai_usage_hours` table. This tested a local restore, including retention of the exact stream prefix. Hosted off-site backup transport and recovery remain pending.

## Prompt 13D verification

- A dedicated local Compose project used fresh PostgreSQL databases for integration, Chromium and load checks, with isolated Redis test namespaces. All nine migrations applied. The first setup used a Windows-excluded PostgreSQL port and was rerun on an available loopback port. Existing application databases were outside the test setup.
- `pnpm test:integration predictions` passed all five cases. The tests cover opening-over body-only requests, the opener between fixtures, repeated coordinates after rollover, stale explicit UUIDs, started and completed overs, duplicate prevention under concurrency, 10/3/0 scoring, idempotent settlement and live revisions. The mobile browser verified the exact request body and optional window header and received the live leaderboard result.
- The full local suites passed 27 unit, 37 integration and 18 Playwright tests. Formatting, strict type checks, the production workspace build, production Compose validation and three production image builds passed. The first lint overlapped Playwright and picked up generated trace JavaScript. Lint passed after the browser run completed.
- The local 50-client, 120-ball benchmark delivered all 6,000 pairs in both runs, with exact cross-gateway replay. The initial run failed the conservative one-second check on 50 pairs with a 1,232.5 ms maximum. The unchanged rerun passed every pair with an 88.6 ms maximum and zero ordering or delivery errors. [Measurements](PERFORMANCE_REPORT.md#prompt-13d-websocket-regression).
- Both pnpm dependency audits returned zero advisories. The redacted baseline-history and static browser asset scans reported zero secret findings. Hosted deployment, public load and uptime, live model calls and physical-device qualification were outside this run. [Security review](SECURITY_REVIEW.md#prompt-13d-follow-up) · [Known limitations](KNOWN_LIMITATIONS.md).

## Prompt 13F credentialed Groq verification

On December 27, 2026, the unchanged application code from `60ea682` passed a one-shot verification with Groq `openai/gpt-oss-20b` on a confirmed Free organization. The diagnostic and feature probe shared one transport counter capped at 12 dispatches. The feature probe used the existing routers, gateway, scoring transaction and job functions with a synthetic fixture in a disposable PostgreSQL database and a unique Redis namespace. The provider key was loaded from an ignored file only by the one-shot process. The continuously running worker stayed outside the test.

| Check | Observed result |
| --- | --- |
| Diagnostic | Three HTTP 200 responses. The script validated two commentary plans, three summary selections and a question intent. |
| Commentary | One request generated valid plans for stored delivery sequences 1–3, covering a six, a wide and a four. Each result matched the permitted facts for its own delivery, persisted with `source: generated` and reached the WebSocket. A fourth ball reached the socket in 328 ms from the simulator call while the real response was held at the transport boundary. |
| Moderation | Groq allowed one synthetic Hinglish cricket message, which returned HTTP 201, persisted and reached the socket. A threat returned HTTP 422 and was absent from PostgreSQL, chat history and WebSocket output. A separate controlled transport fault returned HTTP 503 with no recorded or broadcast message and made zero Groq calls. |
| Grounded Ask | Four valid Groq intents used one fixture. The exact `{"answer":"..."}` envelope returned 12/0 after 1.0 overs, a top scorer with 10 runs off 7 balls, and 12 runs in the completed over. A question proposing 999 still returned 12. Unavailable weather, future certainty and instruction override cases used zero Groq calls. The override returned HTTP 400. |
| Innings summary | The innings ended at 12/10 after 2.4 overs. The model selected three distinct facts covering the score, boundary counts and leading batter. All matched an independent calculation from delivery rows. Exactly one summary job completed and was no longer claimable. The outcome appeared in the existing HTTP endpoint and WebSocket. |
| Usage and quota | All 11 requests returned HTTP 200 and token counts, with zero retries and response times of 491–1,044 ms. The paced run took 67.8 seconds. It used 3,679 input and 623 completion tokens, equivalent to $0.000850 at uncached list prices. The last headers reported 89 of 100 daily requests and 7,596 of 8,000 per-minute tokens remaining. The two persisted editorial calls also reconciled with the PostgreSQL usage meter. |

Formatting, lint, strict type checking, all nine migrations, the seed, 27 unit tests and 37 integration tests passed. Controlled tests separately exercised a slow/unavailable provider, factual fallback and recovery, partial batches, a shared 429 cooldown, failover and fabricated model output. Prisma's PostgreSQL adapter emitted the existing concurrent-query deprecation warning. Credentialed Gemini, production quotas, broader moderation coverage and public load and uptime remain open. At the two-second cadence, full six-delivery commentary batches require 7,200 requests per day. With the documented traffic assumptions the total is about 8,632 requests per day and $39.10 per 30 days at Groq list prices before retries. [Known limitations](KNOWN_LIMITATIONS.md) · [Pricing and capacity assumptions](HOSTING_COSTS.md#ai-request-and-cost-projection) · [Groq model pricing](https://console.groq.com/docs/model/openai/gpt-oss-20b) · [Groq quota headers](https://console.groq.com/docs/rate-limits#rate-limit-headers).

### Repeat only the diagnostic on Windows

Confirm that the key's organization is on the Free plan with available quota before making the three diagnostic requests. From the repository root, verify that `.env.ai-smoke` is ignored with `git check-ignore -- .env.ai-smoke`. Edit that file privately and set `AI_PROVIDER=groq`, `GROQ_MODEL=openai/gpt-oss-20b` and `GROQ_API_KEY`. Use a PowerShell session with those settings absent from its inherited environment, since existing environment variables take precedence over the file. The diagnostic uses no application database.

```powershell
pnpm --filter @krikbuzz/shared build
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
pnpm --filter @krikbuzz/api exec tsx --env-file=../../.env.ai-smoke test-support/ai-smoke.ts
```

## Prompt 13G-A2 local CI recovery

The local fixes build on `6087726`. GitHub's failures remain recorded on published `e33cc99`. These checks ran locally with dedicated PostgreSQL and Redis and no provider keys.

| Check | Observed result |
| --- | --- |
| Concurrent commentary batches | A two-connection test held a claimed batch open. The previous query let a second connection claim another batch from the same match before the first transaction completed. With the per-match advisory lock the competing claim returned no work, a different match advanced, and the remaining jobs became claimable after commit. The original full-batch case also required exactly one successful claim. Both cases passed in all 10 focused runs. |
| Wicket notification | A controlled Chromium run reproduced the empty list with the previous selector by delivering to a competing same-origin registration. The revised test selects the page's scope and waits for native dispatch completion for each injected event. It checks the exact visible notification and one native display. Five mobile and five desktop repetitions passed. The historical GitHub log did not record which registration was chosen. |
| Shared provider quota and cadence | Two Redis clients shared the rolling minute budget, respected the paced editorial reserve, and kept room for chat and Ask. A controlled 429 propagated a shared cooldown. Chat rejected with a temporary 503, the editorial result kept its `fallback` label and both score deliveries committed without provider use. The scheduling test rejects an early attempt at 2,749 ms and accepts the next attempt at 2,750 ms. |
| Full verification | Nine migrations and fixture seeding passed. All 29 unit tests, 40 integration tests and 18 Chromium journeys passed. Formatting, lint, strict type checking and the production workspace build passed. The existing PostgreSQL driver deprecation warning appeared. |
| Compose qualification | Both Compose configurations and the one- and two-upstream Caddy templates passed offline validation. An additional localhost reduced-profile runtime rehearsal was blocked before startup by Docker Desktop's manual pause. Hosted cadence, latency and uptime still require measurement. |

The CPU-only model benchmark used the application's structured prompts, validators and factual renderers through an ignored loopback driver. On two CPU threads, Qwen2.5 1.5B Q4_K_M used about 1.00 GiB of reported model memory and zero VRAM. The cold commentary case returned fallback under a 10-second deadline. A warm call took 8,660 ms and returned six valid plans for six deliveries. The innings highlights fell back. Only four of eight moderation cases met expectations, and the model incorrectly allowed an instruction override. Grounded Q&A rendered the expected known facts even when the model chose the wrong over intent. These outcomes disqualify the tested model from public moderation. The benchmark carries no hosted throughput claim. [Capacity comparison](HOSTING_COSTS.md#zero-cost-ai-capacity).

## Prompt 13H-A local AI readiness

The local candidate builds on `989dc8e`. The tests used new loopback-only PostgreSQL 17 and Redis 8 containers, with AOF enabled. All nine migrations and the demo seed applied. The provider transport used controlled fixtures and sent zero live requests.

- All five focused AI integration tests passed. They exercised racing admissions from two clients, all 90 request allocations across four pools, minute token reservations, metered daily reconciliation, interactive headroom, 429 cooldown, fresh generated plans, expiration to terminal factual fallback and score progression after provider exhaustion.
- The first broad integration run delivered 600 of 600 client-ball pairs with a conservative maximum of 358.4 ms. It failed the existing relay assertion because none of the 12 outbox rows had been acknowledged. Vitest also reported a worker fork exit. The isolated real-time suite then passed all five tests, and the full rerun passed all 43 integration tests with the strict acknowledgment assertion intact. The cause of the first relay failure remains unconfirmed.
- All 31 unit tests, strict type checking, lint, formatting and the production workspace build passed. The two focused mobile Chromium journeys passed for chat and cricket intelligence.
- Base and zero-cost Compose validation passed using synthetic values. The overlay passed one lowered token limit to the API, optional replica and worker, disabled the fallback provider, withheld provider keys from the diagnostic and kept the 2,750 ms simulator target.

The [credentialed Groq evidence](#prompt-13f-credentialed-groq-verification) predates the new guard. Current organization limits and real provider activation through the updated public API and worker are release checks after approval.

## Prompt 13H-A pre-release reliability investigation

The investigation started at local commit `d97d094` and used a fresh loopback-only PostgreSQL 17 and Redis 8 pair. Four runs of the unmodified 50-client, 12-ball benchmark passed. They did not reproduce the original 13H-A failure, and the original log lacks the relay process and lease state needed to identify its cause.

- The benchmark previously treated a relay startup log as sufficient readiness. A controlled cold Redis connection reproduced complete WebSocket delivery with zero PostgreSQL acknowledgments while the relay could not claim work. Restoring the relay's Redis connection then cleared both measured leases and acknowledged the exact two rows. This establishes a timing gap that can produce the same symptom. The PostgreSQL replay path is independent of the relay.
- The relay claims a group in one PostgreSQL statement, publishes outside the claim transaction, then acknowledges only rows owned by that claim token. A controlled failed publish left the row leased and unacknowledged. A delayed acknowledgment from the previous token affected zero rows after a competing relay replaced the expired lease and acknowledged the row. The subscriber observed two advisory notices during that retry.
- The test harness now requires the relay's Redis handshake before measuring and records child state and pending lease times when acknowledgment falls short. The latency and all-row acknowledgment assertions remain strict. The tests used a dedicated database to exclude competing relays with other Redis prefixes.
- Each of three repeated focused runs passed all 14 relay and AI tests. The full integration suite passed all 47 cases. Tests rebuilt the quota client, cut and restored its real TCP connection and checked that it denied provider calls while offline. Moderation returned 503, scoring still committed, and the replacement client respected the existing commentary pace and the Ask allocation. The existing 90-attempt test also admitted all chat and Ask allocations after commentary and summary pools were exhausted.
- At normal cadence, 50 local clients across two gateways received all 1,500 client-ball pairs with zero misses, duplicates, late deliveries or ordering errors. All 30 measured outbox rows were acknowledged, and cross-gateway replay passed. Conservative p50, p95, p99 and maximum were 51.2, 91.3, 96.1 and 98.4 ms.
- Free-mode backlog tests processed 25 deliveries and four completed innings through a controlled 429 and a worker restart. All 29 jobs had one attempt, a terminal factual result and one update. Only the first job attempted the controlled provider. An early version of the fixture backdated its completion before its start and failed the cricket database constraint. The corrected fixture uses a forward test clock and still asserts the exact job and output counts.
- A separate disposable Redis instance used the production-style `appendfsync everysec` setting. After a Redis restart, a second Node process found both AOF-confirmed admissions, the 100-token reconciliation and the live shared cooldown. Its guarded request was denied before transport. The probe made zero outbound model requests.

The Pub/Sub relay and Free quota runtime stayed unchanged. The results qualify local recovery and the test harness. Hosted Groq activation, the public 50-client run and recovery from loss of the Azure Redis disk remain separate release checks.

Strict TypeScript, lint, formatting, and all 31 unit tests passed. The disposable test services were stopped after verification.

## Prompt 13H-B local production preflight

On December 28, 2026, application revision `8a76687` was built and run on Docker Desktop using both production Compose files, fresh volumes, synthetic configuration and loopback-only ports. The Caddy root was trusted by the local verifier process for both HTTPS and WSS. The merged profile exposed one gateway and applied the same 18-attempt limit to the guarded services.

| Check | Observed result |
| --- | --- |
| Source, build and publication preflight | Formatting, lint, strict types and 31 unit tests passed. The workspace build and production API, web and database-tool images built. Redacted Gitleaks scans found zero findings in 26 reachable commits and the two commits ahead of GitHub `main` at the time. |
| Autonomous scoring and engagement | The `demo` high-water sequence advanced from 7 to 9 during seven seconds without any verifier requests. The release smoke passed before and after API replacement. It covered exact public health, readiness, WSS replay, signup, login, fan access checks, prediction, leaderboard and deterministic grounded Ask. Chat returned the expected `503 CHAT_MODERATION_UNAVAILABLE` on both runs. The admin-success check was skipped because no admin credentials were supplied. |
| Backup and selective replacement | The production backup helper wrote a 75,725-byte PostgreSQL dump. The archive listing and SHA-256 checksum passed. After replacing only the API and worker, deliveries 1 through 13 matched the prior database contents, and the sequence reached 18. PostgreSQL, Redis, the simulator, relay, web and Caddy retained their container identities. |
| AI degradation | The database held 18 results marked `fallback`, zero `generated` results and zero metered provider requests. The local services were stopped after verification. |

Real Groq activation through the release candidate, exact-SHA GitHub Actions, the original VM's backup and rollout, deployment downtime and hosted connectivity checks remain gated on competition approval. Account quota and student credit balance require current account verification.

## Prompt 13H-B hosted Groq Free pilot

On December 28, 2026, [Krikbuzz Live checks](https://github.com/GururajVA/krikbuzz-live/actions/runs/52290981810) passed `verify` and `production-rehearsal` on `bd0264ce79d997732e05229e0aff76ed11f96971`. The existing Azure for Students subscription had its spending limit On. The operator reported ₹9,189 in remaining credit and ₹102.47 in December usage. The rollout reused the existing VM and static HTTPS/WSS hostname.

| Check | Observed result |
| --- | --- |
| Backup and cutover | A 7,438,040-byte custom-format PostgreSQL dump passed SHA-256 and a full archive read. The ordered delivery prefix through sequence 30645 retained its row count and first and last event fingerprints after API and worker replacement. PostgreSQL, Redis, Caddy, web, relay and simulator retained their container identities. The old images and owner-only environment were retained for rollback. |
| HTTPS and live engagement | The exact health payload, trusted WSS replay, signup, login, fan authorization denial, body-only prediction and leaderboard passed. The API cutover sampled seven failed ingress health checks, with 10.6 seconds from the first failed sample to the first successful sample. |
| Groq admission | A benign moderation probe used the same Redis AOF ledger and PostgreSQL usage meter as the production services. Its HTTP 200 headers showed 100 daily requests, 99 remaining at that sample, 8,000 tokens/minute and 7,474 remaining in the sampled minute. The organization confirmed the Free plan and a 200,000-token daily limit separately. |
| Moderation and Ask | Benign chat returned 201 and was stored and broadcast. The rejected chat returned 422 and was absent from HTTP history and WSS. The first Ask answered correctly from committed facts without a provider call. In a fresh minute window, the second Ask yielded a valid Groq intent and `River City Strikers 121/4 in 16.5 overs.` matched committed sequence 30849. |
| Commentary and fallback | One Groq batch yielded six `generated` frames for deliveries 30871 through 30876. The frames arrived over WSS, matched the stored entries and rendered only allowable facts from their corresponding deliveries. Later deliveries received labeled factual fallback while ordered scoring continued. |
| Innings summary and score isolation | At the natural end of innings one, Groq selected three distinct highlights at sequence 30996. WSS and the durable response agreed on 162/7 in 20.0 overs, 12 fours and 4 sixes, and 15 extras. Every highlight matched a fact allowed by the terminal delivery stored in PostgreSQL. The live spectator received the ordered score stream from 30798 through 30997 and observed 194 labeled fallback editorial frames. |
| Small hosted load | Five spectators each received eight expected balls through the Azure Caddy HTTPS/WSS path. All 40 pairs arrived with zero misses, duplicates, ordering errors, disconnects or late events. Same-host p50 was 65.1 ms, p95 was 88.9 ms, and maximum was 91.6 ms, including a 20 ms clock margin. The official hosted 50-client scenario is still open. |

At the final production checkpoint, the Redis rolling ledger held six reservations and PostgreSQL recorded six Groq dispatches with zero failures, provider rate limits or unmetered requests. The worker had five pending jobs with a maximum due age of 13 seconds. The simulator advanced to sequence 31007 with the original delivery prefix intact.

| Groq workload | Requests | Input tokens | Output tokens |
| --- | ---: | ---: | ---: |
| Moderation, including the quota probe | 3 | 1,156 | 144 |
| Ask intent | 1 | 414 | 41 |
| Commentary batch | 1 | 374 | 185 |
| Innings highlights | 1 | 306 | 57 |
| Total | 6 | 2,250 | 427 |

The production Free profile retains 18 attempts per rolling day. Twelve unspent places remained under the application cap at the final checkpoint, subject to task allocations and spacing. The latest measured organization-wide request balance is the first guarded response recorded above. The release check exercised factual degradation and pacing while leaving full-account exhaustion to the existing local fault tests.

## Prompt 13I production stability and recovery

On December 28, 2026, the documentation-only commit `fe91c60ccd2f5ecb5cd09cbe2ac625a86fe67d7b` was fast-forwarded to public GitHub main after Prettier, whitespace, and redacted scans of the commit and all 28 existing commits passed. The published SHA passed both `verify` and `production-rehearsal`. The API, worker, simulator and other production services retained their audited images. [Documentation CI](https://github.com/GururajVA/krikbuzz-live/actions/runs/52315078594) · [Application CI](https://github.com/GururajVA/krikbuzz-live/actions/runs/52290981810).

| Check | Observed result |
| --- | --- |
| External health, TLS and address protection | Trusted TLS 1.3 served the submitted hostname with a Let's Encrypt leaf valid until March 27, 2027 UTC. Exact liveness `200 {"status":"ok"}`, dependency readiness and score readiness passed. Public DNS matched the attached Standard static IPv4. The public IP had a `CanNotDelete` lock. The only published service ports were TCP 80 and 443. |
| PostgreSQL and simulator | Six of 100 PostgreSQL connection slots were in use at the audit snapshot. `fsync`, synchronous commits and full-page writes were on. A database-only sample advanced from 33278 to 33281 in seven seconds. The last 120 stored balls were contiguous with a 2,754 ms maximum gap, no gaps above three seconds, and all sampled outbox rows published. The previous verified prefix through 30645 still matched. The post-load head was 33487. |
| Resources and uptime | The VM had been running for about 26 hours at the audit. The API and worker had run for about two hours since their planned rollout. All running services had Docker restart counts of zero before and after the load tests. At the audit, there was 2.25 GiB of available RAM and 114.6 GB of free disk. PostgreSQL occupied 156.5 MB, PostgreSQL WAL about 33.6 MB, Redis used about 1.84 MB, and Docker JSON logs occupied 8.5 MB. |
| Redis and live quota | Redis replied `PONG`; AOF was enabled with `everysec`, `noeviction`, and successful writes. The API and worker used the same protected Free quota namespace with 8 requests/minute, 18 requests/rolling day, 7,200 tokens/minute and 180,000 tokens/day. At 14:46:27 UTC the ledger held 7 of 18 reservations and the UTC-day meter showed seven attempts, 2,629 input tokens and 581 output tokens, with zero failures or 429s. The normal worker added one commentary batch after the post-load snapshot at 14:41:54. No verification request was sent to Groq. |
| Factual fallback and external replay | A spectator at cursor 33425 returned after the head reached 33427. It received the complete ordered sequence through 33432. At 33427–33429, the stored delivery fact renderer exactly matched the Factual commentary WSS payloads and their `fallback` source. |
| Short hosted capacity | The staged same-host runs covered 10, 20, 35 and 50 spectators and all 920 pairs. The separate 50-spectator external run delivered all 400 pairs under one second, with a conservative 508.1 ms maximum. There were no misses, duplicates, ordering errors or disconnects in either measurement. [Methods and metrics](PERFORMANCE_REPORT.md#prompt-13i-controlled-hosted-verification). |
| Backups | Both existing custom-format archives passed checksum and full archive reads. The latest was 7,438,040 bytes on the VM disk. The matching `dpkg-db-backup` timer is for the OS package database. No Krikbuzz schedule or off-host recovery copy was evidenced. The restore procedure remains an isolated recovery exercise. |

The 13I keyless local regression used disposable PostgreSQL and Redis instances on loopback, with nine migrations and the seed applied. All 27 selected contract, chat, intelligence, Free quota and realtime tests passed. They exercised shared admission and reservations, cooldown after controlled rate limiting, Redis loss and restart, terminal editorial fallback without retry requeueing, grounded answers at the pinned PostgreSQL snapshot, rejection of failed moderation, and progressing scores and WSS delivery while a provider was stalled. Production was not deliberately exhausted or interrupted. [Operations and recovery notes](OPERATIONS.md#prompt-13i-production-operations-checkpoint).

## Prompt 14B operational verification

On December 28, 2026 UTC, the two unpublished documentation commits were reviewed and published by fast-forward with uptime monitoring at `783492d1fe621814d8599b1218d6cd99eb5ee7c1`. Both `verify` and `production-rehearsal` passed on that revision. No application container was replaced or restarted. The API and worker retained `bd0264c`; the web, simulator and relay retained `72818c3`. [Actions results](https://github.com/GururajVA/krikbuzz-live/actions/runs/52328571068).

| Check | Observed result |
| --- | --- |
| Private provisioning | The operator created a Windows-encrypted request and the existing one-shot provisioner created exactly one admin. The first handoff failed before account creation when the count check consumed standard input. The SSH rule closed on that failure. Closing standard input for the count check made an empty-input rehearsal reach and fail schema validation. The authorized retry succeeded. No account details were logged or published. |
| Public authorization | Admin login and `/api/auth/me` returned 200 with role `admin`. The admin's protected operation reached match lookup and returned 404 `MATCH_NOT_FOUND` for a deliberately nonexistent fixture. One synthetic fan signup returned 201 and `/api/auth/me` returned `fan`. The `demo` action returned 403 to that fan and 401 to a guest. No verification request generated a demo delivery. |
| Backup and retention | The production systemd invocation succeeded and the timer reported enabled and active, with the next run at December 29, 02:15 UTC. The job used the existing custom dump, verified SHA-256 and read the full archive. It advanced from public sequence 34882 to 34885 during the operation and retained the original backup files. The isolated regression fixture separately proved checksum validation, seven-copy rotation, no pruning on a failed validation and rejection of an overlapping job. [Regression](../tests/operations/nightly-backup.sh). |
| Encrypted transfer and restore | The 8,460,227-byte production dump was transferred only as 8,472,203 bytes of `age` ciphertext. The receive-side SHA-256 matched, with the identity held separately on Windows. After decryption, the inner checksum passed and PostgreSQL 17.12 restored it with `--single-transaction --exit-on-error`. The network-disabled, temporary instance contained 34,882 deliveries from sequence 1 through 34882, one administrator, 33 validated foreign keys and no unvalidated constraints. Restored event 34882 matched public history exactly. The temporary instance was removed. |
| Ingress and replay | The temporary one-address allow rule was absent after the run. External TCP 22 timed out and the existing Azure rule returned only web ports 80 and 443. The submitted HTTPS home, exact liveness JSON and dependency readiness passed. A socket connected at cursor 34931, received 34932–34937 in order, and every frame matched the durable HTTP history. The last ball was committed after the snapshot used to start replay. |
| Independent monitoring and alert | The standard GitHub runner passed a manually dispatched HTTPS, exact liveness and scoring probe. The separate manual failure drill ran before any production contact, failed as intended, and the operator confirmed receiving the native notification. GitHub's history contained no automatic run by 19:20 UTC on December 28. The refreshed schedule uses minutes 25 and 55 UTC. [Successful probe](https://github.com/GururajVA/krikbuzz-live/actions/runs/52328617053) · [Failure drill](https://github.com/GururajVA/krikbuzz-live/actions/runs/52328623706). |
| Spending limit and Groq | Azure for Students remained Enabled with the spending limit On. The API and worker still shared the same Free ledger, with 18 attempts per rolling day, 8 per minute, 180,000 tokens per day and 7,200 per minute. Redis AOF writes were healthy. The ledger held seven reservations when sampled. The phase sent no Groq verification requests and changed no provider limit. |

All 31 keyless local unit tests passed. The restore establishes recovery through the verified checkpoint only. It does not establish recurring off-host transfer, point-in-time recovery or continuous availability through January 31. [Runbook](OPERATIONS.md#prompt-14b-operational-checkpoint).
