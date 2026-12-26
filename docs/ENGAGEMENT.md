# Engagement and AI pipelines

These are internal workflows. [API contract](API_CONTRACT.md) tracks externally prescribed operations and payloads.

## AI provider and isolation

Gemini and Groq share one structured generation interface. The API uses it for question classification and the chat adapter, and the worker uses it for commentary and summaries. Providers receive only the required text and structured evidence in a user message, separate from fixed system instructions. They receive no database client, credentials, unrestricted tools, or writable prompt. The application validates every plan again with Zod. [Gemini structured outputs](https://aistudio.google.com/docs/structured-output), [Groq structured outputs](https://console.groq.com/docs/structured-outputs).

Generation has separate API and worker concurrency limits, plus Redis request budgets shared across replicas within each pool. Provider errors are logged by task, provider, reason and elapsed time. Submitted text, raw model responses, and secrets are excluded. Use the deployed provider's quota and cost limits to size both budgets and the separate M5 moderation capacity.

## Ball commentary and innings summary

```mermaid
sequenceDiagram
    participant S as Simulator
    participant P as PostgreSQL
    participant W as AI worker
    participant L as Model provider
    participant G as Redis and WebSocket gateway
    S->>P: Commit delivery, score, outbox and AI job identities
    P-->>S: Score can publish immediately
    W->>P: Claim a due summary or bounded commentary batch under a lease
    W->>L: Request a constrained editorial plan
    L-->>W: Select emphasis or three fact IDs
    W->>P: Fence by lease token and commit result plus auxiliary revision
    W-->>G: Publish advisory revision
    G->>P: Fetch committed update or recover a missed notice
```

- A delivery insert enqueues one commentary job, including wides and no-balls. Its terminal event also enqueues one innings-summary job. The job keys, delivery foreign key and unique summary per innings enforce stable identities. The migration backfills deliveries already in PostgreSQL. Score data and AI intent commit together without provider or Redis I/O in the simulator.
- Each worker slot claims a due summary with a 30-second lease or a ready, same-match commentary batch with a 60-second lease, using the partial due indexes and `FOR UPDATE SKIP LOCKED`. PostgreSQL holds the durable jobs. Provider calls happen outside the claim transaction and each job's lease token fences its completion. BullMQ carries only the independent `foundation` health probe. [Worker jobs](../apps/api/src/ai/jobs.ts).
- The provider picks a short commentary emphasis from the immutable delivery snapshot. The renderer derives wording from the actual bowler, batter, runs, extras, dismissal, over and committed score. There are no shot names or directions in the simulation data. For summaries, the terminal event provides a catalog of verified facts. The provider selects exactly three distinct IDs and the renderer inserts their server-written sentences. The structured provider contract accepts no free-form factual claims.
- If the provider times out, returns an invalid plan, hits quota or is unavailable, write factual fallback. A later valid plan can upgrade it once. Provider failures back off exponentially up to 15 minutes, explicit provider rate limits wait at least a minute, and a full shared budget delays retries. An unconfigured worker writes first-pass fallback and leaves upgrades for a configured worker. Unchanged fallback retries do not allocate revisions.
- A transaction stores the current result and an immutable notification with a match-scoped revision. Redis wakes gateways quickly, and PostgreSQL reconciliation covers missed or duplicate notices. Results can arrive out of ball order. The browser keys by kind and source sequence and retains the higher revision, while the scoreboard keeps its own cursor.
- Every 30 seconds the worker logs pending, due and provisional counts and oldest due time, with counts capped at 10,001. The worker applies per-provider request budgets and a shared 429 cooldown. Optional failover, returned token counts and hourly cost estimates are described in the [operations runbook](OPERATIONS.md#ai-quotas-and-recovery).

## Grounded question answering

`POST /api/matches/:id/ask` accepts one question up to 300 characters. Guests are rate limited by the trusted connection address and signed-in users by verified account ID. Redis applies fixed one-minute windows shared across replicas. The API also caps provider requests per minute and concurrent calls.

The API rejects obvious instruction overrides and secret requests before model I/O. In a PostgreSQL repeatable-read transaction, it reads the match head, fixture roster, each innings' last committed delivery and over totals. After releasing the transaction it can ask the provider for one allowlisted intent, passing the pinned sequence and structured facts. Only application functions interpret player identity, choose an innings, calculate totals or rates, and format the answer. An unexpected field, unsupported intent, timeout or fabricated value cannot introduce a number into the response. Known questions use the deterministic answer path when classification is unavailable. Unavailable evidence, ambiguous names and future certainty produce explicit responses.

Default rankings compare both available innings of the current fixture. Questions about overs, boundaries, extras, partnerships and run rates default to the active innings unless a specific innings is named. “Last over” means the most recent completed six-legal-delivery over. An explicitly numbered over can display partial results. The API returns the exact single-field response, so it does not expose a snapshot ID or model internals in the payload. [Wire contract](API_CONTRACT.md#m6-and-g2-match-intelligence).

### Verified examples

The integration fixture records a six, a wide, a no-ball, a four and four dots. It reaches 12/0 after six legal deliveries. Answers below come from that fixture.

| Question | Verified answer or answer excerpt |
| --- | --- |
| Who is the top scorer? | Aarav Shah, 10 runs off 7 balls. |
| How many runs were scored in the last over? | Over 1: 12 runs. |
| How many sixes has the batting team hit? | The first innings has one six and one four. |
| What is the current run rate? | 12.00 runs per over. |
| What is the required run rate? | A required run rate is available only during an active chase. |
| Who will definitely win the match? | Stored match data cannot determine who will win a match that is still in progress. |

The live demo values change with each committed ball. Run `pnpm ai:smoke` separately with an authorized provider key to check live commentary, summary and question plans against synthetic cricket facts. The command makes three real provider requests and does not write to the match database. An unconfigured run exits with code 2.

## Chat admission, moderation and public ordering

```mermaid
flowchart LR
    A["Bearer token and match lookup"] --> B["Atomic Redis rolling quota"]
    B -->|Admit| C["Validate text and optional request ID"]
    B -->|Over limit| R["429 and Retry-After"]
    C --> D["Bounded Gemini or Groq review"]
    D -->|Reject| E["422"]
    D -->|Timeout or failure| F["503"]
    D -->|Allow| G["PostgreSQL transaction: message and chat head"]
    G --> H["Redis notification and PostgreSQL catch-up"]
    H --> I["WebSocket subscribers for this room"]
    G --> J["Paginated public history"]
```

1. Authenticate any current account and resolve the stable match room. Each authenticated attempt admitted by the request parser counts. Redis Lua uses `TIME` and a sorted set per user and match to remove entries at least ten seconds old, check the quota and record a unique attempt atomically. A sixth attempt receives 429 with the next eligible time rounded up. An unavailable limiter returns 503.
2. Trim and validate the body. With an optional UUID, a short Redis lease suppresses simultaneous provider calls for the same sender and room. PostgreSQL uniqueness and a check under the stream lock still prevent duplicate accepted messages if that lease expires or is lost.
3. Send only the submitted text to the chosen provider in its user role, separately from the fixed moderation policy. The policy distinguishes disagreement and cricket banter from abuse, harassment, threats and hate, and covers Hindi, Hinglish and common Indian languages with transliteration. Adapters request constrained results and Zod validates the final verdict and category together. The API makes one bounded provider attempt per send. The deadline and per-replica concurrency cap bound request duration and provider spend. A known refusal for a documented content-safety block becomes 422. Malformed responses, ambiguous results, capacity exhaustion and provider failures become 503.
4. Only approval opens a transaction. Lock the room chat head, allocate the next sequence, insert the message and update the head atomically. Publication order follows committed approvals even if requests finish moderation in a different order. Chat keeps its own cursor across match cycles and uses a separate lock from scoring.
5. Publish an advisory position after commit. Every gateway reads the approved rows from the primary in sequence and independently reconciles active room heads every 350 ms. This covers a lost Redis hint and an API failure after commit. Redis carries no message body. Public history uses keyset pagination; clients merge history, acknowledgements and WebSocket events by sequence. [Chat HTTP and socket contract](API_CONTRACT.md#m5-fan-chat).

Measure live provider acceptance, language coverage and quotas with the selected deployment model. At local scale, each API replica has 12 concurrent review slots and a five-second default deadline. An installation with more replicas needs a provider quota sized for their aggregate demand. Logs record provider, bounded outcome category, elapsed time and failure class, with submitted text and raw model responses excluded.

## Wicket Web Push

The delivery transaction's SQL trigger writes a `push_wickets` record only for a dismissal. The separate worker fans out to opted-in devices for that match, in batches of 128, and creates one `push_attempts` identity per `(match_id, seq, subscription_id)`. Concurrent workers use `FOR UPDATE SKIP LOCKED`; a 30-second lease and fencing token protect claim completion. Three send loops per worker run outside the match transaction. Each provider request has a five-second timeout. Rate-limit, server and transport failures retry up to four attempts within a three-minute freshness window. Provider 404/410 responses prune the corresponding subscription. An accepted provider response records acceptance, while device display is asynchronous.

The authenticated user controls preferences on each device. A match switch or opt-in resets when that device begins receiving wickets. Allowlisted HTTPS push endpoints, rejected redirects, server-side VAPID and encrypted message bodies restrict the transport. Capability URLs and endpoint keys stay off public APIs and logs. A provider may accept a retry after a worker crashes before recording its response. A stable collapse topic, browser notification tag and bounded service-worker cache deduplicate that path. Notification clicks resolve to the same-origin match URL. [Push API](API_CONTRACT.md#a-wicket-alert-preferences).

## PWA and offline scorecards

The service worker precaches the offline document, its CSS and script, and original app icons. Same-origin public page navigation tries the network first and uses the offline document if that request fails. The app stores up to six public match snapshots in browser storage with their corresponding applied sequences and last-updated timestamps. Offline reloads display that local score and its stale state. Bootstrapping compares the saved cursor to the primary-backed HTTP head and resumes through ordered WebSocket replay. Auth and private responses stay outside the service-worker and score caches. [Browser installation requirements](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable).

## Voice questions

Browser speech recognition starts from a user action and ends on stop, completion or the capture timeout. Permission, language, audio capture and network errors leave the text composer available. The question uses the same authenticated-or-public contract, input validation, rate limiting and grounded renderer as typed input. The app retains no audio. Optional browser speech synthesis reads the rendered answer. Recognition support and use of a remote speech service depend on the browser. [SpeechRecognition API](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition).
