# PostgreSQL data model

This document records the implemented foundation and the target schema for the [architecture](../ARCHITECTURE.md). Cricket rules and prediction scoring are provisional. The [API contract](API_CONTRACT.md) governs public names, IDs, field types, status codes and payloads when supplied. Column and enum names here are internal.

## Implemented foundation

The [Prisma schema](../apps/api/prisma/schema.prisma) and [initial migration](../apps/api/prisma/migrations/20261225000000_foundation/migration.sql) define `matches`, `match_cycles`, `teams`, `players`, `cycle_teams` and `cycle_players`. The SQL migration applies the database checks and indexes, including one unfinished cycle per match, nonnegative match counters, positive roster orders and restrictive foreign keys. Scoped keys bind roster members to their cycle's home or away side. Roster display names are snapshots separate from catalog names.

[Prisma configuration](../apps/api/prisma.config.ts) loads the repository-root `.env` when present. Client generation can run without database credentials. `pnpm db:deploy` applies pending migrations to the configured database, and `pnpm db:seed` explicitly initializes the fixture after the schema and generated client are available. The API and seed both construct the runtime client using the PostgreSQL driver adapter. [Database client](../apps/api/src/platform/database.ts), [seed entry point](../apps/api/prisma/seed.ts).

[`seedDemoFixture`](../apps/api/prisma/demo-fixture.ts) inserts `demo` if needed and locks its parent match row in the same transaction. If cycle or event counters indicate progress, or the match already owns a cycle, it preserves those records and their identities. First initialization creates cycle ordinal 1, two fictional teams with 11 players and five bowling-order slots each, and advances `last_cycle_ordinal` to 1. The rule version, generator version and seed are persisted for the later simulator. `current_event_seq` stays zero. The same transaction commits the fixture, roster snapshots and ordinal together, so competing seed processes can neither duplicate the fixture nor leave a partial roster.

The starter cycle represents persisted fixture data. The simulator initializes its first innings in the delivery transaction. Use the dedicated seed integration test for initial roster and retry assertions and consult progress for executed results. [Seed integration test](../apps/api/test/seed.integration.test.ts), [Progress](PROGRESS.md).

## Implemented authentication

The [M1 migration](../apps/api/prisma/migrations/20261225010000_authentication/migration.sql) adds `users` with a UUID primary key, unique normalized email, name, bcrypt password digest, creation timestamp and a `fan` or `admin` role. Concurrent inserts use the unique email index to decide which signup succeeds. The `fan` role is the database default. The admin command inserts separately and rejects a conflicting fan account.

## Implemented live scoring

The [M2 migration](../apps/api/prisma/migrations/20261225020000_cricket_simulation/migration.sql) adds the match due time, cycle batting side and result, and four relations. The diagrams and tables after this section describe the longer-term model.

| Relation | Current keys and purpose |
| --- | --- |
| `innings` | UUID primary key and unique cycle/number. Stores batting side, start/end times and JSON projection of the current scorecard. |
| `over_states` | Primary key `(innings_id, number)`. Stores attempts, legal balls, runs and start/end times. The last over can close incomplete when the innings ends. |
| `deliveries` | Primary key `(match_id, seq)`, unique `(innings_id, attempt)`, and composite foreign keys for cycle, innings, over and roster participants. Stores the canonical run, dismissal and participant facts as columns and an immutable JSON event snapshot for replay. |
| `match_event_outbox` | One row per `(match_id, seq)`, constrained to the delivery, with creation and nullable publication times and a pending index. M3 adds paired lease deadline and UUID token, plus a token index for acknowledgements. |

The match row lock guards due-time evaluation, cycle and innings changes, contiguous cursor allocation, score state, over upsert, persisted facts and outbox insertion. The public cursor is a delivery integer in M2. The delivery snapshot includes innings and match transitions. The database bounds the cursor to the exact JSON number range, which covers roughly 570 million years at a two-second delivery cadence. The API captures a high-water position before streaming ordered chunks from the delivery primary key. The feed obtains its latest snapshot from a repeatable-read transaction. [Simulation transaction](../apps/api/src/matches/simulation.ts), [HTTP reads](../apps/api/src/matches/router.ts).

The [M3 migration](../apps/api/prisma/migrations/20261225030000_realtime_relay/migration.sql) permits multiple relays to claim distinct pending rows. Each claim uses a short locking statement and stores an expiry. Redis publication happens after the claim returns. The acknowledgement only clears rows that still have the worker's token. The foreign key guarantees every notice refers to a persisted ball. [Publication](../apps/api/src/realtime/publication.ts).

## Implemented predictions and standings

| Relation | M4 role |
| --- | --- |
| `prediction_windows` | UUID with unique `(match_id, cycle, innings, over)`. The monotonic cycle ordinal reserves an unambiguous window before the next fixture has an innings UUID. Stores open, locked, ready, cancelled and finalized states, the frozen over total and timestamps. A partial index covers ready work. |
| `predictions` | UUID and unique `(window_id, user_id)`, with checked bucket values and a durable acceptance time. |
| `prediction_settlements` | Primary key and foreign key `prediction_id` guarantee a prediction has at most one point award. Points are constrained to 0, 3 or 10. Cancellation is recorded on the window and produces no point row. |
| `prediction_streams`, `prediction_updates` | A separate match-scoped revision row and immutable event records carry public settlement and leaderboard updates without consuming a ball cursor. |

The simulator updates a window while holding the match lock. Submission takes `FOR SHARE` on the window and inserts under its user uniqueness key. A settler claims one ready row using `FOR UPDATE SKIP LOCKED`. It inserts points, changes window finality and increments the auxiliary revision in a single transaction. The settler updates the independent stream row and leaves the simulator's match lock free. The rankings query aggregates only settled rows for the current cycle in a repeatable-read snapshot. [Migration](../apps/api/prisma/migrations/20261225040000_predictions/migration.sql), [settlement transaction](../apps/api/src/predictions/settlement.ts).

## Implemented wicket notifications

```mermaid
erDiagram
    USERS ||--o{ PUSH_SUBSCRIPTIONS : owns
    MATCHES ||--o{ PUSH_SUBSCRIPTIONS : followed_by
    DELIVERIES ||--o| PUSH_WICKETS : queues
    PUSH_WICKETS ||--o{ PUSH_ATTEMPTS : expands
    PUSH_SUBSCRIPTIONS ||--o{ PUSH_ATTEMPTS : receives
```

| Relation | Keys and indexing |
| --- | --- |
| `push_subscriptions` | UUID primary key, FK to user and match, unique `(user_id, device_id)` and unique endpoint. Stores private browser subscription material, preference, activation time and optional expiration time. Partial indexes cover enabled match/device scans and expiry. |
| `push_wickets` | Primary and foreign key `(match_id, seq)` referring to the committed delivery. Records queue time, expansion cursor and completion time. A time index covers retention and a partial index covers pending expansion. |
| `push_attempts` | Primary key `(match_id, seq, subscription_id)` with foreign keys to the event and recipient. Stores retry timing, count, fenced claim and final outcome. A partial due index covers pending attempts. |

The scoring transaction inserts the wicket identity via a trigger. Each worker inserts attempt identities and advances its expansion cursor in one transaction. Provider calls run after the lease commits. Removing a subscription or purging a finished event also removes its attempts. Original deliveries stay in PostgreSQL. [Migration](../apps/api/prisma/migrations/20261226100000_wicket_push/migration.sql).

## Identity, time and scope

- `matches` is the stable aggregate. The seeded row has public ID `demo`. Its internal UUID and public sequence survive fixture rollover. Each cycle has its own UUID and immutable match-scoped ordinal. Each innings has its own UUID. Accepted predictions bind to the resolved window UUID. An explicit stale UUID is rejected, while a body-only request resolves from current fixture state.
- PostgreSQL stores authoritative cricket facts, event order, predictions, settlement outcomes, outbox rows and pending AI and push work. Scorecard and leaderboard revisions are transactional projections or coordination state. Redis pub/sub carries advisory notices, and the separate BullMQ foundation queue handles the health probe.
- Use PostgreSQL `uuid` for entity IDs, `timestamptz` for instants and `bigint` for stream positions and cycle ordinals. Keep sequences as BigInt throughout backend arithmetic. The public adapter handles representation according to the contract. Store one-based cricket ordinals as `integer`, plus nonnegative integer counters and integer run components.
- Columns are required unless marked `?`. A timestamp ending in `_at` represents an instant. `created_at` can default to the database clock. Cutoff decisions, producer event times and operational modification times have explicit semantics. Use PostgreSQL instants for comparisons and UTC for internal interchange. An event's creation timestamp does not measure when its transaction committed.
- Entity foreign keys use restrictive deletion for authoritative history. Composite foreign keys protect scope when the child carries both IDs. Declare the matching unique column set on the parent. Add foreign-key indexes along the documented read or deletion paths, reusing left prefixes of existing keys where they suffice. Use transaction checks for cross-row invariants and database checks for invariants determined by the row.

## Relationships

```mermaid
erDiagram
    MATCHES ||--o{ MATCH_CYCLES : rotates
    MATCHES ||--o{ MATCH_EVENTS : orders
    MATCH_CYCLES ||--|{ CYCLE_TEAMS : includes
    TEAMS ||--o{ CYCLE_TEAMS : represents
    CYCLE_TEAMS ||--|{ CYCLE_PLAYERS : fields
    PLAYERS ||--o{ CYCLE_PLAYERS : participates
    MATCH_CYCLES ||--o{ INNINGS : comprises
    INNINGS ||--|| INNINGS_STATE : projects
    INNINGS ||--o{ OVER_STATES : contains
    OVER_STATES ||--o{ DELIVERIES : groups
    DELIVERIES ||--o| DISMISSALS : records
    MATCH_CYCLES ||--o{ MATCH_EVENTS : scopes
    INNINGS |o--o{ MATCH_EVENTS : contextualizes
    DELIVERIES |o--o| MATCH_EVENTS : backs
    OVER_STATES ||--o{ PREDICTIONS : accepts
    USERS ||--o{ PREDICTIONS : submits
    PREDICTIONS ||--o| PREDICTION_SETTLEMENTS : receives
    MATCH_CYCLES ||--|| LEADERBOARD_STATE : versions
    MATCHES ||--o| CHAT_STREAMS : owns
    CHAT_STREAMS ||--o{ CHAT_MESSAGES : orders
    USERS ||--o{ CHAT_MESSAGES : authors
    MATCH_CYCLES ||--o{ MATCH_QUESTIONS : scopes
    USERS ||--o{ MATCH_QUESTIONS : asks
    USERS ||--o{ PUSH_SUBSCRIPTIONS : owns
    PUSH_SUBSCRIPTIONS |o--o{ WORK_JOBS : targets
    MATCH_CYCLES ||--o{ WORK_JOBS : scopes
    WORK_JOBS ||--o| AI_RESULTS : produces
    AI_RESULTS ||--o{ AI_EVIDENCE : cites
    MATCH_EVENTS ||--o{ AI_EVIDENCE : grounds
    DELIVERIES ||--o| COMMENTARY : receives
    AI_RESULTS ||--o| COMMENTARY : materializes
    INNINGS ||--o| INNINGS_SUMMARIES : receives
    AI_RESULTS ||--o| INNINGS_SUMMARIES : materializes
    MATCH_QUESTIONS ||--o| QUESTION_ANSWERS : receives
    WORK_JOBS ||--o| QUESTION_ANSWERS : resolves
    MATCH_EVENTS |o--o{ OUTBOX_MESSAGES : announces
    WORK_JOBS |o--o{ OUTBOX_MESSAGES : dispatches
    MATCH_CYCLES ||--o{ OUTBOX_MESSAGES : scopes
```

Team membership, delivery participants, chat request IDs and job targets also use the scoped keys specified below. The diagram presents the primary ownership paths.

## Fixtures, rosters and innings

| Relation | Columns | Keys, validation and indexes |
| --- | --- | --- |
| `matches` | `id uuid`, `public_id text`, `current_event_seq bigint default 0`, `last_cycle_ordinal bigint default 0`, `next_action_at timestamptz?`, `next_action match_action?`, `created_at`, `updated_at` | PK `id`. Unique `public_id`, seeded as `demo`. Counters are nonnegative. Next action and due time are set together. Index `(next_action_at, id)` for scheduled rows. A due action is a fixture start, innings start, delivery or explicit lifecycle transition under the current policy. |
| `match_cycles` | `id uuid`, `match_id uuid`, `ordinal bigint`, `rules_version text`, `generator_version text`, `seed bigint`, `started_at`, `ended_at?`, `result cycle_result?`, `winner_side team_side?` | PK `id`. FK `match_id → matches.id`. Optional winner FK `(id, winner_side) → cycle_teams(cycle_id, side)`. Unique `(match_id, ordinal)` and `(match_id, id)`. Partial unique index on `match_id` for `ended_at IS NULL` enforces one active cycle. Positive ordinal. Terminal result and end time appear together, and winner side is required exactly for a win. End time is no earlier than start. Immutable generator version resolves the generation algorithm and weights in a versioned registry. Together with the seed, rules version and expected attempt, it makes retries reproducible. |
| `teams`, `players` | Each has `id uuid`, `display_name text`, `created_at` | Separate PKs. Stable catalog IDs and fixture roster snapshots allow repeat fixtures. Fixture-time labels belong on the roster rows for historical display. |
| `cycle_teams` | `cycle_id uuid`, `side team_side`, `team_id uuid`, `display_name text` | PK `(cycle_id, side)`. FK to `match_cycles` and `teams`. Unique `(cycle_id, team_id)`. `side` is one of home or away. Insert the two sides before starting the first innings. |
| `cycle_players` | `cycle_id uuid`, `player_id uuid`, `side team_side`, `display_name text`, `batting_order smallint`, `bowling_order smallint?` | PK `(cycle_id, player_id)`. FKs to `players` and `cycle_teams(cycle_id, side)`. Unique batting order and unique non-null bowling order within `(cycle_id, side)`. Orders are positive. Validate roster size and bowling eligibility against `rules_version` at fixture creation. |
| `innings` | `id uuid`, `cycle_id uuid`, `ordinal smallint`, `batting_side team_side`, `legal_ball_limit integer`, `target_runs integer?`, `started_at`, `ended_at?`, `end_reason innings_end?` | PK `id`. FK to `cycle_teams(cycle_id, side)` for batting side. Bowling side is the opposite side. Unique `(cycle_id, ordinal)` and `(cycle_id, id)`. At most one active innings per cycle via a partial unique index on `cycle_id` where `ended_at IS NULL`. Ordinal, ball limit and any chase target are positive. End reason and end time appear together. End time is no earlier than start. Chase target is fixed at innings start. |
| `innings_state` | `innings_id uuid`, `cycle_id uuid`, `attempt_count integer`, `legal_balls integer`, `runs integer`, `wickets smallint`, `striker_player_id uuid?`, `non_striker_player_id uuid?`, `bowler_player_id uuid?`, `free_hit_pending boolean`, `last_updated_seq bigint`, `updated_at` | PK `innings_id`. Scoped FK `(cycle_id, innings_id) → innings(cycle_id, id)`; participant FKs to `cycle_players(cycle_id, player_id)`. Nonnegative totals, `legal_balls ≤ attempt_count`, distinct active batting ends. Active participants and the next available batter and bowler follow the rule version. `last_updated_seq` is the committed score event that last updated this projection. |

Write cycle, team, roster and innings identities once. Lifecycle fields move forward under the match lock. Retain rule, generator and seed assignments for reproducible audits. Detailed batter and bowler cards are derived from committed delivery and dismissal rows within a single innings. Measure the read path before adding player-level projections. Source facts and scoped roster order make those cards rebuildable.

## Overs, deliveries and the score stream

| Relation | Columns | Keys, validation and indexes |
| --- | --- | --- |
| `over_states` | `innings_id uuid`, `number smallint`, `attempts int`, `legal_balls smallint`, `runs int`, `started_at`, `ended_at?` | PK `(innings_id, number)`. FK to `innings`. The simulator updates over runs and legal balls with each delivery. The separate prediction window opens before its over's first attempt and stores the final total or cancellation. |
| `deliveries` | `id uuid`, `cycle_id uuid`, `innings_id uuid`, `over_id uuid`, `attempt_in_innings integer`, `attempt_in_over integer`, `kind delivery_kind`, `striker_id uuid`, `non_striker_id uuid`, `bowler_id uuid`, `bat_runs smallint`, `bye_runs smallint`, `leg_bye_runs smallint`, `wide_runs smallint`, `no_ball_runs smallint`, `completed_running_runs smallint`, `boundary_allowance smallint`, `occurred_at` | PK `id`. FKs `(cycle_id, innings_id) → innings(cycle_id, id)`, `(innings_id, over_id) → over_states(innings_id, id)`, and participants to `cycle_players`. Unique `(innings_id, attempt_in_innings)`, `(over_id, attempt_in_over)`, `(innings_id, id)`, `(over_id, id)` and `(cycle_id, id)`. Attempts positive, runs nonnegative, boundary allowance 0, 4 or 6. Legal, wide and no-ball kinds enforce their mutually exclusive penalty components. The reducer validates complete run combinations, participant sides and cricket-specific boundary effects. |
| `dismissals` | `delivery_id uuid`, `cycle_id uuid`, `batter_id uuid`, `kind dismissal_kind`, `fielder_id uuid?`, `run_out_end batter_end?` | PK `delivery_id`. FKs to `deliveries(cycle_id, id)` and same-cycle roster players. One dismissal per modeled delivery. The run-out end is required exactly for a run out. The reducer validates the allowed kind for the delivery and free hit. Bowler credit derives from the kind. |
| `match_events` | `match_id uuid`, `seq bigint`, `cycle_id uuid`, `innings_id uuid?`, `delivery_id uuid?`, `kind match_event_kind`, `event_version smallint`, `occurred_at` | PK `(match_id, seq)`. FK `(match_id, cycle_id) → match_cycles(match_id, id)`, scoped innings FK when present, scoped delivery FK when present. `seq` and version positive. Require innings for innings or delivery events and delivery ID exactly for delivery events. Unique `delivery_id` when present. Index `(cycle_id, seq)` for cycle views. Unique lifecycle event kind per cycle or innings, scoped via partial unique indexes. |

Delivery attempt ordinals count every attempt, including wides and no-balls. Team runs are the sum of recorded components. `completed_running_runs` is a separate rotation fact and contributes no extra term to the score. Legal-ball, free-hit, batting balls faced and bowler-ball semantics live in the versioned reducer. A dismissal record plus the immutable delivery and roster rows supports batter and bowler statistics without a separate result source.

`match_events` assigns the authoritative public replay order for score and lifecycle. Lifecycle events reference the facts for that particular transition. A historical start event is rendered from its immutable start fields and event version. A historical end event reads the terminal fields fixed by its own transaction. Replaying an old event uses neither the current innings projection nor the current roster of a later cycle. Chat, AI results and leaderboard changes have independent ordering and create no score-stream cursor gaps.

## Accounts, prediction and leaderboard

| Relation | Columns | Keys, validation and indexes |
| --- | --- | --- |
| `users` | `id uuid`, `email_normalized text`, `display_name text`, `password_hash text`, `created_at`, `updated_at` | PK `id`. Unique normalized login using a single canonicalization policy. Keep bcrypt password hashes server-side. Account/session features beyond these facts follow the official auth contract. |
| `predictions` | `id uuid`, `over_id uuid`, `user_id uuid`, `bucket prediction_bucket`, `accepted_at timestamptz` | PK `id`. FKs to `over_states` and `users`. Unique `(over_id, user_id)` enforces one immutable choice per account and window and serves settlement lookup. Index `(user_id, accepted_at DESC, id)` for account history. Fixture scope derives from the immutable over and innings relationship. |
| `prediction_settlements` | `prediction_id uuid`, `status settlement_status`, `points smallint?`, `settled_at` | PK and FK `prediction_id → predictions.id`. A scored row has nonnegative points. A voided row has null points. A prediction becomes publicly final when its over has `settled_at` set. |
| `leaderboard_state` | `cycle_id uuid`, `revision bigint default 0`, `updated_at` | PK and FK to `match_cycles`. Nonnegative revision. This row records a committed ranking boundary. PostgreSQL derives standings by aggregating final scored settlements across the cycle. |

M4 assigns a single bucket of `0-5`, `6-10` or `11+` to each prediction, using whole-over team runs including extras. A completed over awards 10 points for an exact pick, 3 for an adjacent pick and 0 otherwise. An incomplete or unplayed over is cancelled. Current-cycle standings rank by points with equal totals sharing rank and UUID ordering within a tie. See [implemented predictions and standings](#implemented-predictions-and-standings).

## Implemented fan chat

| Relation | Columns | Keys, validation and indexes |
| --- | --- | --- |
| `chat_streams` | `match_id uuid`, `last_seq bigint default 0` | PK and FK to `matches`. Check requires a nonnegative JS-safe sequence. One row lock serializes approvals for a stable match room across fixture cycles. |
| `chat_messages` | `match_id uuid`, `seq bigint`, `author_id uuid`, `author_name varchar(100)`, `text text`, `idempotency_key uuid?`, `created_at timestamptz` | PK `(match_id, seq)` serves seek pagination and replay. FKs to `chat_streams` and `users`. Unique `(match_id, author_id, idempotency_key)` for identified retries. Index on `author_id`. Checks enforce sequence range and 1–280 characters. Store the display name at send time. |

The approval transaction inserts a row and advances the head atomically. Redis sends a hint only after commit. The match chat sequence itself provides the durable replay source, so a missed notice is repairable without a chat outbox entry. The tables contain approved messages only. [M5 design](ENGAGEMENT.md#chat-admission-moderation-and-public-ordering).

## Implemented match intelligence

| Relation | Keys and purpose |
| --- | --- |
| `intelligence_jobs` | PK `(match_id, seq, kind)` and FK to the source delivery. A partial unique constraint binds one summary job per innings. Stores current output, creation time, due time, lease token and expiry, attempt count and terminal time. Partial indexes serve due jobs and jobs without results. |
| `intelligence_streams` | PK and FK `match_id` and a safe-integer revision. Its row serializes public intelligence update order for one match. |
| `intelligence_updates` | PK `(match_id, revision)` with a committed JSON frame. Indexed replay recovers fallback and generated transitions in commit order. |

The delivery trigger inserts job identities in the score transaction. The result transaction fences the lease and commits the current output and notification together. The question endpoint reads a repeatable snapshot and leaves no question records. [Migration](../apps/api/prisma/migrations/20261226060000_intelligence/migration.sql).

## Planned extensions and reliable dispatch

The following tables describe prospective extensions. The implemented commentary, summaries and Q&A use the M6 model above.

| Relation | Columns | Keys, validation and indexes |
| --- | --- | --- |
| `match_questions` | `id uuid`, `cycle_id uuid`, `user_id uuid`, `request_id text`, `text text`, `created_at` | PK `id`. FKs to cycle and user. Unique `(cycle_id, id)` and `(cycle_id, user_id, request_id)`. Apply bounded input validation and authenticated visibility. Voice-originated queries carry the textual request. Audio storage is outside this design. |
| `push_subscriptions` | `id uuid`, `user_id uuid`, `endpoint text`, `p256dh bytea`, `auth_secret bytea`, `created_at`, `expires_at?`, `revoked_at?` | PK `id`. FK to user. Unique endpoint and index for active subscriptions by user. Keep subscriber endpoint and key material server-side and redact them from logs. Check current subscription ownership and eligibility before dispatch. |
| `work_jobs` | `id uuid`, `match_id uuid`, `cycle_id uuid`, `kind job_kind`, `dedupe_key text`, `source_seq bigint?`, `delivery_id uuid?`, `innings_id uuid?`, `question_id uuid?`, `push_subscription_id uuid?`, `state job_state`, `attempt_count integer`, `available_at`, `lease_expires_at?`, `lease_token uuid?`, `error_code text?`, `created_at`, `updated_at`, `finished_at?` | PK `id`. FK to `match_cycles(match_id, id)` and optional source FK to `match_events(match_id, seq)`. Scoped target FKs where the target carries `cycle_id`. Unique `(kind, dedupe_key)`. Running requires a lease. Terminal requires finish time and releases the lease. Index available pending jobs by `(available_at, id)` and running jobs by `(lease_expires_at, id)`. |
| `ai_results` | `job_id uuid`, `provider text`, `model text`, `prompt_version text`, `created_at` | PK and FK `job_id → work_jobs.id`. Stores common provenance for validated provider output. Typed artifact rows own their rendered content. Unsupported content or provider failures follow retry or terminal job state. |
| `commentary` | `delivery_id uuid`, `job_id uuid`, `text text` | PK and FK `delivery_id → deliveries.id`. Unique `job_id` FK to `ai_results`. Validate the job's commentary kind and delivery match in the write transaction. Delivery ID serves commentary lookup. |
| `innings_summaries` | `innings_id uuid`, `job_id uuid`, `text text` | PK and FK `innings_id → innings.id`. Unique `job_id` FK to `ai_results`. Validate the job's summary kind and innings match and require a completed innings in the write transaction. |
| `question_answers` | `question_id uuid`, `job_id uuid`, `outcome answer_outcome`, `text text?` | PK and FK `question_id → match_questions.id`. Unique `job_id` FK to `work_jobs`. Validate job kind and question scope. A ready answer requires nonempty text and a validated `ai_results` row. Insufficient evidence has null text and can be decided before a provider call. |
| `ai_evidence` | `job_id uuid`, `ordinal smallint`, `match_id uuid`, `event_seq bigint`, `fact_path text` | PK `(job_id, ordinal)`. FKs to `ai_results` and `match_events(match_id, seq)`. Positive ordinal. Validate that cited facts belong to the job's match and cycle and are at or before its grounding boundary. Fact paths are scoped identifiers for verified facts. |
| `outbox_messages` | `id uuid`, `match_id uuid`, `cycle_id uuid`, `destination outbox_destination`, `kind outbox_kind`, `dedupe_key text`, `score_seq bigint?`, `leaderboard_revision bigint?`, `job_id uuid?`, `available_at`, `attempt_count integer`, `lease_expires_at?`, `lease_token uuid?`, `created_at`, `published_at?` | PK `id`. FKs to `match_cycles(match_id, id)`, and optionally to `match_events(match_id, seq)` or `work_jobs`. Enforce the source appropriate to the kind and its match/cycle scope. Unique `(destination, dedupe_key)`. Partial index `(available_at, id)` for unpublished rows. Lease fields are paired. Publication time marks acknowledged dispatch for that destination. |

Each job kind has one target. Commentary references a delivery, summary an innings, Q&A a question, and push a subscription together with a triggering event. Capture a committed `source_seq` for commentary, summary, Q&A and push. Validate the other references are empty or carry explicitly required scope. Unique job keys identify the semantic operation, such as the subscription and triggering event. Queue retry identifiers derive from durable job identity. Persist model outputs and their evidence together.

If the question wire contract supplies a deduplication token, use its validated value to derive the scoped internal `request_id`. Otherwise generate an internal request ID once per incoming request and retain it across transaction and worker retries. Separate submissions without a client token remain separate even when their text matches.

Outbox kinds use one source per destination. A score message references `score_seq`, a ranking notification references `leaderboard_revision`, and job dispatch or AI result readiness references `job_id`. Store result data in source rows. Outbox payloads serialize public facts or opaque dispatch references.

### Internal value domains

| Area | Initial values |
| --- | --- |
| Scheduling and result | `match_action` uses `START_CYCLE`, `START_INNINGS`, `DELIVER`. `team_side` uses `HOME`, `AWAY`. `cycle_result` uses `WIN`, `TIE`. `innings_end` uses `BALL_LIMIT`, `ALL_OUT`, `TARGET_REACHED`. |
| Cricket facts | `delivery_kind` uses `LEGAL`, `WIDE`, `NO_BALL`. `dismissal_kind` uses `BOWLED`, `CAUGHT`, `LBW`, `RUN_OUT`; `batter_end` uses `STRIKER`, `NON_STRIKER`. `match_event_kind` uses `CYCLE_STARTED`, `INNINGS_STARTED`, `DELIVERY_RECORDED`, `INNINGS_ENDED`, `CYCLE_ENDED`. |
| Predictions | M4 stores buckets `0-5`, `6-10` and `11+`. Window status tracks open, locked, ready, cancelled and finalized states. |
| Work and AI | Planned `job_kind` uses `GENERATE_COMMENTARY`, `SUMMARIZE_INNINGS`, `ANSWER_QUESTION`, `SEND_PUSH`. `job_state` uses `PENDING`, `RUNNING`, `SUCCEEDED`, `FAILED`. `answer_outcome` uses `READY`, `INSUFFICIENT_EVIDENCE`. |
| Dispatch | `outbox_destination` uses `REDIS_PUBSUB`, `BULLMQ`. `outbox_kind` uses `SCORE_EVENT`, `LEADERBOARD_CHANGED`, `JOB_READY`, `AI_RESULT_READY`. |

## Transaction and locking boundaries

### Commit score and lifecycle

1. Acquire the `matches` row with `FOR UPDATE`. Re-read the current due action and expected cycle, innings and attempt. If a previous transaction already resolved the work, use the recorded result. The scheduler seeds at most one active cycle and increments the cycle ordinal under this lock.
2. When opening, closing or finalizing an over, acquire the applicable `over_states` row with `FOR UPDATE` after the match lock. If a transition opens another over, process the earlier over first. The first attempted delivery closes the acceptance window even if it is illegal. End the over with an outcome derived from committed attempts and the current delivery facts, including a void when the innings ends partway through.
3. Insert the delivery and optional dismissal, advance the score projection and set the next action. Insert all corresponding score/lifecycle events using `current_event_seq + 1` through the last sequence in the transaction. Update the match sequence to that last value and write one score outbox row per new event. Insert asynchronous work and dispatch intents when due, including terminal over settlement. A failure rolls back both the assigned positions and the facts. Updating the match row rather than calling a standalone SQL sequence keeps the committed stream contiguous across retries and cycles.

Reserve this transaction for PostgreSQL work. Redis publication and model calls occur after commit. PostgreSQL timestamps set before commit identify domain events, while delivery latency uses separate commit-path instrumentation.

### Accept one prediction

1. Authenticate the fan and resolve the exact window. In a short `READ COMMITTED` transaction take `FOR SHARE` on the `prediction_windows` row. Recheck its scope and open state after acquiring the lock. The first delivery updates the same row exclusively, and closes the window before it commits. [PostgreSQL row locks](https://www.postgresql.org/docs/17/explicit-locking.html#LOCKING-ROWS).
2. Insert using `(window_id, user_id)` as the conflict key. When a concurrent eligible request wins the unique key, return the duplicate prediction conflict. The submission transaction does not take the simulator's match lock.

### Finalize an over and publish standings

1. The delivery transaction records the completed over total or cancellation on the window. A worker claims a ready window with `FOR UPDATE SKIP LOCKED` and inserts point rows in a single set-based operation for a completed over. The prediction ID prevents duplicate points.
2. Finalize the window and write an auxiliary revision in the same transaction. The gateway reads that revision after commit. A cancellation finalizes the window without any point rows. A worker retry skips a finalized window.
3. Load-test this transaction at the target voter count. If settlement eventually needs batches, retain the atomic finality gate for leaderboard reads and publish the revision after every row is ready.

### Moderate, lease and publish

- Authenticate and moderate chat before the write. Lock the stable match's chat head and recheck the optional request ID during approved insertion. Allocate the next contiguous sequence in the same transaction. Approved retries reuse the existing row.
- Lease due jobs or outbox rows in small batches and commit leases before performing network I/O. Use a token and deadline so expired work is recoverable without allowing an obsolete worker to overwrite a newer result. Workers periodically reconcile unpublished intents and unfinished jobs whose transport entries disappeared. Retried delivery can repeat a notification or provider request, while durable effects and public approvals remain idempotent.

## Read paths and consistency

| Query | Plan |
| --- | --- |
| Current scorecard and resume cursor | Resolve `matches.public_id`, read its latest committed sequence, active cycle and innings state in one database snapshot, and use ordered deliveries/dismissals for requested player cards. Use one statement or a read-only `REPEATABLE READ` transaction for a multi-query snapshot. [PostgreSQL isolation](https://www.postgresql.org/docs/17/transaction-iso.html#XACT-REPEATABLE-READ). |
| Public score replay | Range-scan PK `(match_id, seq)` from cursor exclusive through captured high-water mark inclusive. Translate immutable source records and versions. If the wire shape needs running totals at each event, fold the affected innings' committed prefix once through the pinned upper boundary, then map the computed per-event state. Share immutable range pages and versioned encodings among concurrent readers. Handle stale cursor resync per contract. |
| Historical innings | Resolve by cycle UUID or match and cycle ordinal, then use `(cycle_id, ordinal)` innings key and delivery indexes by innings or over. Paginate with stable ordering for the confirmed contract. |
| Prediction state and settlement | Read by `(over_id, user_id)`, then the settlement PK. Join through the corresponding terminal over to enforce finality. |
| Cycle leaderboard | Aggregate committed final scored rows joined through predictions, overs and innings scoped to cycle. Read ranking and revision from the same snapshot. Rank equal totals together, use stable user-ID ordering for display, and keep the same order through pagination. |
| Chat and user-visible results | Seek public approved chat by `(match_id, seq)`. Read private question results only through their authorized scopes. |
| Dispatch and recovery | Claim due unpublished or pending rows and recently expired leases from partial indexes. Monitor lag and query costs on real populations. Add indexes or introduce a new projection only when measured query cost warrants it. |

## Migrations, retention and recovery

- Model PostgreSQL types, native foreign keys and unique constraints in Prisma. Keep partial indexes, check constraints and other database features that need explicit SQL in reviewed migration files. Use parameterized raw queries within the same Prisma interactive transaction for explicit row locks and wall-clock reads. Validate the generated schema and all migrated constraints against PostgreSQL. [PostgreSQL constraints](https://www.postgresql.org/docs/17/ddl-constraints.html), [Prisma custom migrations](https://www.prisma.io/docs/orm/v7/prisma-migrate/workflows/customizing-migrations), [Prisma raw queries](https://www.prisma.io/docs/orm/v7/prisma-client/using-raw-sql/raw-queries).
- Migrate with compatible expand, backfill, validate and contract steps where needed. Run reviewed migrations once per release against the persistent database. Seed `demo` idempotently without changing its identity, counters or active fixture. Use persisted format and rules versions so rolling releases can read data written by earlier versions. Test fresh install, upgrade with historical data, rollback-compatible reads and restore to a separate instance.
- During the evaluation period retain canonical match events, scoped source facts, accepted predictions and settlements. Set longer-term history and replay policies from the supplied contract and measured storage. Any archive must preserve sequence meanings, required history and the oldest replayable boundary. A cursor before that boundary must follow the confirmed resync behavior. Apply separate retention policies for chat, questions, operational metadata and subscription data, subject to requirements.
- Prune outbox acknowledgements and completed job metadata only with durable terminal evidence and after the retry and reconciliation window. Keep live-work recovery independent of Redis. Avoid deleting evidence referenced by published results while the results remain visible.
- After a process crash with storage intact, restart from the persisted due action and commit boundary. A relay resumes outstanding work from PostgreSQL. A gateway compares snapshot and stream high-water marks before resuming traffic.
- For database restore, fence application writers, scheduled simulation and public publication until the original WAL or equivalent recovery data can restore the full committed head, including the last advertised sequence. Check continuity, projection parity, active cycles and completed settlements before releasing the fence. When the full committed head is unavailable, block automatic public resume on that stream and declare a recovery incident. A contract-consistent resync must explicitly account for lost data and cursors before reopening traffic. Reusing an advertised sequence for a different event would make duplicate detection and replay ambiguous. This is a durability and recovery-time trade-off governed by the recoverable data and verified restore coverage.
