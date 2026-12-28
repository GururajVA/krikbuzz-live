# Krikbuzz Live learning roadmap

Start with one delivery and follow it across the system. You should be able to point to the line that changes the score, the boundary that makes it official, the row that makes it replayable and the browser code that displays it. Explain why each boundary exists before studying the next feature. [Original brief](REQUIREMENTS.md#original-problem-statement) · [Developer guide](DEVELOPER_GUIDE.md).

## Two-hour crash course

The blocks total exactly 120 minutes. The reading and paper exercises fit without a running stack. Start an optional local lab before the session if you want to try requests during the timed blocks.

| Time | Priority | Work | What to demonstrate before moving on |
| --- | --- | --- | --- |
| 00:00–00:10 · 10 min | Problem and system map | Read the original objective and evaluator walkthrough. Draw the browser, Caddy, web, API, simulator, worker, relay, PostgreSQL and Redis. Mark the links used by a spectator and those used by a signed-in fan. [Brief](REQUIREMENTS.md#original-problem-statement) · [Walkthrough](../README.md#evaluator-walkthrough) · [Architecture](../ARCHITECTURE.md). | Explain why the simulated match keeps advancing with no browser open. Point to the separate simulator process. |
| 00:10–00:25 · 15 min | Contracts and roles | Read the shared auth schemas, Express auth routes and middleware. Predict the status for anonymous, fan and admin requests. [API contract](API_CONTRACT.md#m1-authentication) · [Shared schemas](../packages/shared/src/index.ts) · [Role middleware](../apps/api/src/auth/middleware.ts). | Explain how runtime schema validation, password verification and authorization solve different problems. |
| 00:25–00:50 · 25 min | Scoring and commit | Work through a wide and a legal ball by hand. Locate `generateDelivery`, `applyDelivery` and the `advanceMatch` transaction. Find where the delivery identity and outbox row are stored. [Generator](../apps/api/src/matches/generator.ts) · [Reducer](../apps/api/src/matches/scoring.ts) · [Transaction](../apps/api/src/matches/simulation.ts) · [Schema](../apps/api/prisma/schema.prisma). | Draw the transaction boundary and explain what the second simulator sees when both processes attempt the same due slot. |
| 00:50–01:10 · 20 min | Redis, WebSockets and replay | Sketch a laptop that last displayed ball 100. PostgreSQL has 103, and ball 104 arrives during recovery. Trace the relay, gateway, session and client hook. [Outbox](../apps/api/src/realtime/publication.ts) · [Gateway](../apps/api/src/realtime/gateway.ts) · [Socket session](../apps/api/src/realtime/session.ts) · [Browser hook](../apps/web/app/use-match-stream.ts). | Show where a missing Redis notification is recovered and where the browser preserves its last applied ball. |
| 01:10–01:25 · 15 min | Predictions and chat | Draw a race between a fan submission and the first wide of an over. Then compare a rejected chat submission with an unavailable moderator. [Prediction rules](CRICKET_RULES.md#over-predictions-and-ranking) · [Prediction service](../apps/api/src/predictions/service.ts) · [Chat contract](API_CONTRACT.md#m5-fan-chat). | Explain why the fan's clock cannot decide the prediction race and why rejected or unreviewed text never enters public history. |
| 01:25–01:45 · 20 min | Grounded AI and budget | Follow one Ask request and a commentary job. Work out how many daily deliveries two full batches can cover. Find how the quota guard reserves capacity before dispatch. [Ask](../apps/api/src/ai/answer.ts) · [Editorial jobs](../apps/api/src/ai/jobs.ts) · [Free admission](../apps/api/src/ai/free-groq.ts) · [Measured AI limits](FINAL_EVALUATION.md#real-ai-and-free-plan-coverage). | Explain what a real model selects, what code computes and what each feature does when admission fails. |
| 01:45–02:00 · 15 min | Evidence and teach-back | Read the hosted 50-client result and operational limitation notes. Use the structure in the walkthrough to give a two-minute explanation from your own diagram. [Performance](PERFORMANCE_REPORT.md#prompt-13i-controlled-hosted-verification) · [Recovery evidence](TEST_REPORT.md#prompt-14b-operational-verification) · [Code walkthrough](CODE_WALKTHROUGH.md). | Give one measured result, one current operational limit and one reason for the single deployed gateway. Distinguish a verified restore from complete host-loss recovery. |

Use a blank sheet for the final retelling. For each topic, name the action, the state it changes, the failure you would test and the file you would open to check your explanation. Review the interview questions after trying from memory. [Interview preparation](INTERVIEW_PREPARATION.md).

## Detailed learning plan

Work through these sessions in order. Use the exit exercise to decide whether to move on. If you need to reread a file, first state the exact uncertainty, such as whether a delivery or only a new cursor reaches Redis.

| Session | Time | Focus and reading order | Exit exercise |
| --- | --- | --- | --- |
| 1 · HTTP, TypeScript and the frontend | 45 min | Compare an HTTP request, response and WebSocket frame. Find the pnpm workspace scripts. Follow the Next.js match layout to the scoreboard, `requestApi` and a shared Zod schema. Work out which validation happens at runtime even if TypeScript already compiled. [Workspace](../pnpm-workspace.yaml) · [Match layout](../apps/web/app/matches/%5Bid%5D/layout.tsx) · [API client](../apps/web/app/api-client.ts) · [Match schemas](../packages/shared/src/match.ts). | Make a three-column note showing what TypeScript, Zod and PostgreSQL each catch. Give one example each from the score feed, fan signup or delivery identity. |
| 2 · PostgreSQL, Prisma and cricket | 75 min | Locate `Match`, `MatchCycle`, `Innings`, `OverState`, `Delivery` and `MatchEventOutbox`. Compare Prisma names with `@@map` and `@map` used by SQL. Read the weighted generator, reducer and row-locked transaction in that order. [Schema](../apps/api/prisma/schema.prisma) · [Simulation](../apps/api/src/matches/simulation.ts) · [Scoring tests](../apps/api/test/scoring.unit.test.ts) · [Database model](DATA_MODEL.md). | Calculate a score and a legal-ball count by hand. Explain which database constraints and lock protect the same logical attempt on retry. |
| 3 · Realtime and recoverable failures | 70 min | Follow the outbox claim, post-commit notice, database reconciliation and ordered page pump. Read the code that registers a session before capturing its committed watermark. Compare ball, chat and editorial cursors. [Relay](../apps/api/src/relay.ts) · [Publication](../apps/api/src/realtime/publication.ts) · [Gateway](../apps/api/src/realtime/gateway.ts) · [Browser hook](../apps/web/app/use-match-stream.ts) · [Integration tests](../apps/api/test/realtime.integration.test.ts). | Draw the route from a lost Redis notice to a recovered ball. Describe what a slow client does after its socket closes. |
| 4 · Identity, prediction races and moderation | 70 min | Trace signup, login, current-role lookup and protected simulation. Compare the prediction service's `FOR SHARE` with the simulator's update of the same prediction-window row. Trace chat admission, moderation and durable insertion. [Auth integration tests](../apps/api/test/auth.integration.test.ts) · [Prediction service](../apps/api/src/predictions/service.ts) · [Window lifecycle](../apps/api/src/predictions/windows.ts) · [Settlement](../apps/api/src/predictions/settlement.ts) · [Chat routes](../apps/api/src/chat/router.ts). | Explain two valid outcomes of the same simultaneous race. Predict the HTTP result of a duplicate pick and the different outcomes of 422, 429 and 503 for chat. |
| 5 · Model grounding, job leases and quotas | 75 min | Follow `readAnswerSnapshot` and `answerMatch`. Then compare `planCommentaryBatch` with `processCommentaryBatch`, and trace admission to `guardFreeGroqProvider`. Find the checked JSON output, trusted facts and fallback labels. [Answers](../apps/api/src/ai/answer.ts) · [Editorial rendering](../apps/api/src/ai/editorial.ts) · [Jobs](../apps/api/src/ai/jobs.ts) · [Free quota tests](../apps/api/test/free-ai.integration.test.ts). | Sketch what remains available across scoring, commentary, Ask and chat during an exhausted quota. Defend the pre-dispatch reservation and why aging editorial work is allowed to become terminal fallback in Free mode. |
| 6 · UX behavior and bounded verification | 55 min | Inspect offline storage and the service worker's cached shell. Inspect voice controls and browser push preferences. Compare Vitest unit and integration projects with Playwright's mobile and desktop coverage and the external WSS benchmark. [Offline cache](../apps/web/app/public-score-cache.ts) · [Service worker](../apps/web/public/sw.js) · [Voice controls](../apps/web/app/voice-question.tsx) · [Wicket alerts](../apps/web/app/wicket-alerts.tsx) · [Test matrix](TEST_MATRIX.md). | State which outcomes were observed live, which were exercised with isolated tests, and which depend on browser or hosted configuration. |
| 7 · Host operations and interview rehearsal | 70 min | Compare the default and reduced Compose diagrams. Follow the Caddy routes and health probes, GitHub CI checks and nightly backup verification. Compare the current Git revision with the image revisions. Read the final evaluation and the published 14B evidence. [Reduced profile](../infrastructure/compose.zero-cost.yaml) · [Caddy routing](../infrastructure/production/Caddyfile) · [CI](../.github/workflows/ci.yml) · [Operations](OPERATIONS.md#prompt-14b-operational-checkpoint) · [Final evaluation](FINAL_EVALUATION.md). | Explain three hazards from memory: scoring is stale despite HTTP 200, the app is reachable but Groq is unavailable, and only an older off-host backup survives disk loss. Rehearse the full 20-minute walkthrough once. |

## Optional keyless local lab

Use a disposable checkout or a dedicated local test configuration. Start with a clean shell with no AI or push secrets. Use the [local Compose instructions](../README.md#start-locally) with a separate Compose project and a disposable env file that leaves `AI_PROVIDER`, `GROQ_API_KEY`, `GEMINI_API_KEY`, `AI_FALLBACK_PROVIDER` and the `VAPID_*` settings unset. Keep the web and API on loopback. If you run integration tests, use a dedicated migrated and seeded PostgreSQL database and Redis service reachable only from the test environment. The [test setup](../README.md#automated-checks) explains `TEST_DATABASE_URL`, `TEST_REDIS_URL` and why the Free quota suite uses a disposable Redis 8 with AOF and `appendfsync always`.

With Node 24 and the repository's pnpm version installed, these commands run the unit suite or select the reducer tests. They use fixtures and require no provider credentials. [Package scripts](../package.json) · [Vitest configuration](../vitest.config.ts).

```powershell
pnpm install --frozen-lockfile
pnpm test:unit
pnpm exec vitest run --project unit apps/api/test/scoring.unit.test.ts
```

During a local Compose lab, try these read-only requests. The examples use the default loopback ports. Fetch the current head before reading history to keep the sample short. [Response shapes](API_CONTRACT.md#m2-matches-and-deliveries).

```powershell
$origin = 'http://127.0.0.1:4000'
(Invoke-WebRequest "$origin/api/health").Content
$demo = (Invoke-RestMethod "$origin/api/matches").matches | Where-Object id -eq 'demo'
$demo.latestBall | Select-Object seq,cycleId,inningsId
if ($null -ne $demo.latestBall) {
    $since = [Math]::Max(0, $demo.latestBall.seq - 2)
    (Invoke-RestMethod "$origin/api/matches/demo/balls?since=$since").balls | Select-Object seq,cycleId,inningsId
}
```

Use the isolated test suites for role changes, provider failures, restarts, restore drills and load. Do practice write requests only against your disposable local stack. The [release verifier](../apps/api/test-support/release-smoke.ts) and [AI diagnostic](../apps/api/test-support/ai-smoke.ts) are reading material for this phase. The release verifier can perform writes and the diagnostic can call a configured provider.

## Practical understanding checks

Try each question before reading its check. A useful answer predicts an observable result and connects it to a function, constraint or test.

### 1. Score an over and trace the function

**Try.** Start a fresh over with A facing. The first attempt is a wide with no running. A then hits a legal four. A faces a no-ball and completes one run off the bat. Write down attempts, legal balls, total, extras, strikers and next free-hit state. Which value becomes the public `seq` if the match head was 80 before those attempts?

**Check.** The over has three attempts, one legal ball, seven runs and two extras. A scored five off the bat, and the run on the no-ball swaps the batters. The next free hit is pending. The committed public sequences are 81, 82 and 83. `applyDelivery` updates cricket state, while `advanceMatch` owns the durable cursor allocation. Find `inningsCard` and explain how the innings run rate uses legal balls as its denominator. [Reducer and scorecard](../apps/api/src/matches/scoring.ts) · [Sequence assignment](../apps/api/src/matches/simulation.ts) · [Worked cricket rules](CRICKET_RULES.md#worked-examples).

### 2. Follow a browser request and interpret its response

**Try.** On paper or against the local lab, compare the exact body `{"status":"ok"}`, `{"balls":[]}` for a cursor already caught up, and a 503 from dependency readiness. Which of these can coexist, and what additional evidence distinguishes liveness from an advancing score?

**Check.** HTTP liveness does not touch dependencies. A recent cursor stays empty until a delivery commits, while full readiness can fail during a Redis outage. If PostgreSQL remains available, `score-readiness` can still be healthy. Compare the latest sequence at two times or use an authorized short, read-only socket check. [HTTP wiring](../apps/api/src/app.ts) · [Readiness logic](../apps/api/src/platform/readiness.ts) · [Health contract](API_CONTRACT.md#foundation-health-operations).

### 3. Predict a rollback and prove it at the database boundary

**Try.** Two simulator processes attempt a due delivery at the same time. The one holding the match lock later encounters an error writing the delivery. Sketch what the other process can see after rollback. Identify two persistent identities that would detect a duplicate even if a caller made a mistake.

**Check.** `FOR UPDATE` serializes the contenders. A failed transaction leaves the match head, score, scheduled slot and delivery changes uncommitted. When the other process obtains the lock, it can recheck the still-due slot and commit once. The `Delivery` primary key is `(matchId, seq)` and `(inningsId, attempt)` is unique. Read the assertions around the induced failure in the integration test. [Transaction](../apps/api/src/matches/simulation.ts) · [Constraints](../apps/api/prisma/schema.prisma) · [Simulation integration](../apps/api/test/simulation.integration.test.ts).

### 4. Recover from a lost Redis notice

**Try.** The browser last applied 100. It reconnects while the database head is 103. Delivery 104 commits while replay is in progress, and its Redis notice is lost. A commentary message for ball 101 also arrives. Write the sequence of score updates you expect. Explain how a slow reader's retry fits the same model.

**Check.** Ordered score replay starts with 101–103. The database reconciliation advances the target to 104 even without that notice. A commentary frame has its own revision and does not move the last applied ball cursor. A bounded-buffer close lets a slow reader reconnect from what the browser actually applied. Read `join`, `reconcile`, `pump` and the client message handling in order. [Gateway](../apps/api/src/realtime/gateway.ts) · [Session](../apps/api/src/realtime/session.ts) · [Client](../apps/web/app/use-match-stream.ts) · [Lost-notice tests](../apps/api/test/realtime.integration.test.ts).

### 5. Explain role and prediction races

**Try.** A fan submits `{"innings":1,"over":5,"bucket":"6-10"}` as the simulator commits the first wide of over 5. Compare that race to a retry with the same accepted pick and to an expired token. Then suppose the completed over scored eight runs. Rank three fans with point totals 13, 13 and 10, and say what an unfinished over does to accuracy.

**Check.** The fan's `FOR SHARE` and the first-delivery update serialize on the window row. The order determines acceptance or `PREDICTION_LOCKED`. A repeat while open can return 409 `DUPLICATE_PREDICTION`. An invalid or expired token produces 401 before the domain action. Eight runs means the middle bucket is exact for 10 points and either adjacent bucket earns 3. The rank is 1, 1, 3. A cancelled incomplete over contributes neither points nor a settled attempt to accuracy. [Auth middleware](../apps/api/src/auth/middleware.ts) · [Submission](../apps/api/src/predictions/service.ts) · [Settlement](../apps/api/src/predictions/settlement.ts) · [Prediction contract](API_CONTRACT.md#m4-predictions-and-leaderboard).

### 6. Reason from SQL before looking at the UI

**Try.** On your disposable database, explain what each field measures, then run the query inside a read-only transaction. Why is an explicit unique key still useful if `count` equals the head? Where would you add a fixture filter if the exercise instead asked for only one cycle?

```sql
BEGIN READ ONLY;

SELECT m.public_id,
       m.current_event_seq AS committed_head,
       count(d.seq) AS stored_deliveries,
       min(d.seq) AS first_sequence,
       max(d.seq) AS last_sequence
FROM matches AS m
LEFT JOIN deliveries AS d ON d.match_id = m.id
WHERE m.public_id = 'demo'
GROUP BY m.public_id, m.current_event_seq;

COMMIT;
```

**Check.** A seeded match with no deliveries has a zero head, a zero count and null bounds. When the full unique stream starts at one, count equal to head and bounds from one to head support contiguity for that snapshot. The key prevents duplicates on every write. The aggregate only observes a snapshot. Use `d.cycle_id` to scope delivery rows for a particular cycle and compare that cycle's own bounds and count, since the public head spans all cycles. Read the separate leaderboard query for an example of joining by current-cycle scope and ordering tied rows. [Schema](../apps/api/prisma/schema.prisma) · [Leaderboard SQL](../apps/api/src/predictions/service.ts) · [Restore verification](TEST_REPORT.md#prompt-14b-operational-verification).

### 7. Explain the AI path under pressure

**Try.** An Ask request captures scoreboard data at ball 200. Ball 201 commits before intent selection finishes. A commentary task then finds the Groq pool exhausted, and a fan tries to chat while reliable moderation is unavailable. Which sequence grounds the answer, and what should each user see? Calculate daily commentary coverage with a 2.75-second cadence, two attempts per rolling day for commentary, and at most six deliveries per batch.

**Check.** The answer renderer uses the original committed snapshot at 200. A supported deterministic answer can still work when the provider is unavailable. Commentary can record a labeled factual fallback. Without an approved moderation decision the chat returns 503 and writes no public message. Scoring runs separately. `86,400 / 2.75` gives about 31,418 deliveries per day at the nominal cadence. Two full batches reach at most 12, about 0.038%. A reservation consumes budget before dispatch, and the Free quota guard requires local Redis AOF confirmation. [Pinned snapshot tests](../apps/api/test/intelligence.integration.test.ts) · [Quota guard](../apps/api/src/ai/free-groq.ts) · [Quota failure tests](../apps/api/test/free-ai.integration.test.ts) · [Chat status codes](API_CONTRACT.md#m5-fan-chat).

### 8. Distinguish UI features and evidence

**Try.** In a local browser, open a match while online, then use the developer tools network controls to go offline. Which public score can be shown? Predict what happens if the chat sign-in session is gone or the browser blocks voice permission. Explain why successful browser automation for push does not establish hosted push delivery.

**Check.** The offline shell can show the last public score stored by the browser. It marks it offline and can reconnect from a recoverable score cursor after network recovery. The UI keeps auth in memory. A reload or sign-out drops the UI session, and the public offline record never supplies a token. Voice input depends on browser support and permission, with typing available. Push needs a configured VAPID key and a real subscription. The deployed push path was unconfigured at evaluation, and physical-device notification and voice checks remain open. [Public cache](../apps/web/app/public-score-cache.ts) · [Auth session](../apps/web/app/auth/auth-session.tsx) · [Bonus browser tests](../tests/e2e/bonus.spec.ts) · [Known limitations](KNOWN_LIMITATIONS.md).

### 9. Diagnose stale scores and missing AI separately

**Try.** A spectator reports that the page opens but scores do not move. In a second incident the score advances, but chat temporarily returns 503 and commentary says fallback. For each, choose three read-only observations before considering a restart. A teammate says a fresh backup file and a manual test notification prove everything is unattended. Evaluate that claim.

**Check.** For stale scores compare liveness with score readiness, observe the head across a short interval, and verify whether WSS can recover an advancing cursor. If the durable head stalls, inspect simulator and PostgreSQL evidence. If the head advances and WSS stalls, inspect gateway reconciliation, Caddy and the browser connection. When scoring stays live but engagement degrades, distinguish `CHAT_ADMISSION_UNAVAILABLE` from `CHAT_MODERATION_UNAVAILABLE`, and examine the quota or provider evidence without calling it. A valid local backup does not verify an off-host copy, and a manual monitoring run does not prove that cron dispatch occurred. [Operations](OPERATIONS.md#health-resources-and-alerts) · [Recovery and monitoring checkpoint](OPERATIONS.md#prompt-14b-operational-checkpoint) · [Health and chat contracts](API_CONTRACT.md).

### 10. Defend results and choose the next measurement

**Try.** A reviewer hears “the 50-client test passed” and asks for the exact evidence and a sensible follow-up. Separately, suppose a VM disk failed at sequence 35,000 and the last verified off-host archive ended at sequence 34,882. Can that archive restore the complete public prefix on its own?

**Check.** Fifty concurrent spectators received all eight deliveries from one external network, giving 400 of 400 expected pairs and a conservative maximum of 508.1 ms. There were zero misses, duplicates, ordering failures or disconnects in that run. An earlier local run delivered every ball but exceeded the latency threshold for some pairs. Propose a longer representative rehearsal with exact per-sequence receipt and reconnect counts before extrapolating. For the restore, up to 118 already published events after the checkpoint still need an independent recovery source in this scenario. Reopening from the older head could lose or reuse public sequence numbers. [Hosted performance](PERFORMANCE_REPORT.md#prompt-13i-controlled-hosted-verification) · [Earlier local regression](PERFORMANCE_REPORT.md#prompt-13d-websocket-regression) · [Sequence-safe recovery](OPERATIONS.md#backups-and-sequence-safe-recovery).

### 11. Review a hosting forecast

**Try.** A teammate proposes enabling the second gateway and doubling model traffic based on the old Azure credit balance. List evidence you need before agreeing, and explain why a passing latency sample and a spending limit do not settle the capacity question.

**Check.** The documented balance is a dated measurement and the January forecast has workload assumptions. Check present credits, current host memory and CPU, bandwidth and disk growth, request and token quotas and failure behavior before proposing a change. The reduced profile keeps one gateway and separates the simulator from traffic. A second gateway on the same VM would still share the host failure domain. Increasing load within the VM does not automatically increase Azure credits or the Groq cap. [Hosting forecasts and assumptions](HOSTING_COSTS.md) · [Reduced topology](../infrastructure/compose.zero-cost.yaml) · [Operational checks](OPERATIONS.md#prompt-13i-production-operations-checkpoint).

## Ready for a mock interview

Give a short walkthrough without reading the notes. Use one actual file for each of the authorization gate, scoring transaction, replay sequence and AI fallback. When you get a follow-up, state what you would inspect to check an uncertain detail. Finish by labeling one behavior observed live, one tested locally and one still unverified. Describe AI assistance using the repository's disclosure and explain the design and evidence you personally reviewed. [AI-assisted development disclosure](../README.md#ai-assisted-development) · [Interview preparation](INTERVIEW_PREPARATION.md).
