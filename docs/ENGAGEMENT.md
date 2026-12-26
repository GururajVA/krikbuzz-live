# Engagement and AI pipelines

These are internal workflows. [API contract](API_CONTRACT.md) tracks externally prescribed operations and payloads.

## Queue isolation and durable execution

Plan bounded BullMQ workers for commentary, innings summaries, Q&A and push. Chat moderation has its own bounded request path because M5 requires a verdict before writing and an HTTP 422 for rejection. Keep simulation and the score relay in independent processes with their own database connections. A score or innings transaction writes the source facts and durable task intent. After commit, the relay leases due work in a short transaction, dispatches outside the transaction and records dispatch progress. A reconciler scans for expired leases and nonterminal database work after service or Redis restart.

Persist a unique task identity that includes its kind, source ID or snapshot, and policy or prompt version. Reuse an accepted Q&A request's identity across a supported retry. Queue deduplication avoids extra work opportunistically. Database uniqueness and conditional result transitions protect durable effects even when a task is dispatched twice or a provider response arrives after a lease expires. A worker claims a bounded lease, releases its DB connection before the provider call, and commits an output only if its claim or version still applies. Provider calls may repeat after a failure between call and result commit. Count attempts in usage and cap them. [BullMQ idempotent jobs](https://docs.bullmq.io/patterns/idempotent-jobs).

Gemini and Groq implement the same typed generation and moderation ports using supported server-side structured-output models. Configure per-task deadlines, queue limits, concurrency, input and output token limits, and per-provider request, token and spend ceilings. Reserve bounded budget per admitted task, use limited backoff for retryable failures, and keep an independent moderation allocation. Record provider latency, estimated usage, queue age, invalid output, rate limiting and rejected admissions. Configure actual quotas and prices against the selected plan. [Gemini structured outputs](https://ai.google.dev/gemini-api/docs/structured-output), [Groq structured outputs](https://console.groq.com/docs/structured-outputs).

## Ball commentary and innings summary

```mermaid
sequenceDiagram
    participant S as Simulator
    participant P as PostgreSQL
    participant R as Relay and BullMQ
    participant W as AI worker
    participant L as Model provider
    S->>P: Commit delivery, sequence, projection and outbox
    P-->>S: Commit succeeds
    R->>P: Claim committed commentary intent
    R->>W: Dispatch delivery task
    W->>P: Read committed facts pinned to source sequence
    W->>L: Generate structured editorial plan from evidence
    L-->>W: Fact handles, ordering and allowed language fragments
    W->>W: Resolve references and validate allowed claims
    W->>P: Commit commentary result and notification intent
```

1. Make one logical commentary job for each committed delivery attempt, including extras. Use the delivery ID and its score sequence as the source. Queue an innings summary on the committed completion event, even if a chase ends mid-over.
2. Assemble a bounded evidence record from the source event, scoring projection at that sequence and relevant recent deliveries. Use the final innings facts and selected milestones for summaries. Rebuild a historical fact set from persisted deliveries when the current projection has moved forward. Never substitute the current `demo` cycle for a captured historical cycle.
3. Ask the selected model for purpose-specific structured editorial output. Let it choose emphasis, ordering, supported phrasing and evidence links. Limit factual clauses to typed event and statistic references. Validate identifiers, types, scope, result and units. Render names, numbers and outcomes from those facts using approved phrase structures. Permit connective prose only within a bounded non-factual vocabulary so a fabricated score or outcome cannot enter through a free-form field.
4. Publish validated output after commit on an auxiliary result signal. Score frames retain their original sequence and never wait for commentary or summaries. Readers correlate the supplement by its durable source ID and can retrieve committed results when a notification was missed. Delayed, rejected or unavailable generation has its own status. The event facts remain visible while the provider is unavailable.

Verify a delayed result across cycle rollover, malformed or unsupported fact references, duplicate dispatch, provider outage, commentary for an extra and a summary on a chase-ending delivery.

## Grounded question answering

1. Validate the question and selected match context, cap concurrent and per-user requests, and capture the match ID, cycle ID and score watermark before enqueueing. Guest access and output transport follow the official contract. Store private request and result status with the permissions that govern polling or delivery.
2. Pass the question to a bounded plan classifier using allowed intents such as current score, batting total, over outcome, chase target, run rate and supported rankings or event history. The output identifies typed parameters and evidence intent. Treat submitted text as data and validate the plan against the match and allowed date and cycle scope. Providers receive no database access, arbitrary SQL or generic network tools.
3. Resolve the plan through allowlisted parameterized queries or the cricket reducer. Use only delivery and match facts available through the captured sequence. Compute comparisons and arithmetic server-side. Attach typed fact IDs with source event or projection references, units, scope and provenance. For a requested statistic outside the model or available evidence, return the contract's insufficient-evidence outcome.
4. Ask the model to compose an answer plan using the typed evidence, then verify all factual segments against the provided set and render values from authorized data. Include supporting match facts in the exposed result when the contract permits. Validate that a sentence relates to the same player, innings or cycle that its reference identifies. Fail closed on nonexistent, contradictory or out-of-scope evidence. Keep answer and retry budgets bounded.
5. Persist the accepted result under its request identity and captured cursor. Surface its score context where allowed. On a timeout or quota failure, keep the score UI usable and indicate that AI is unavailable. A fresh question can bind to a newer snapshot.

Use deterministic evidence fixtures to test exact values, stale and cross-cycle data, ambiguous player names, question text that asks for unsupported or private facts, and provider output with mismatched evidence. Use an authorized live provider smoke for genuine model planning and phrasing.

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

## Push, voice and offline behavior

Push subscription mutations bind to the authenticated owner. Use validated endpoints, a restricted outbound client and approved Web Push libraries. Trigger from committed events and preferences. Deduplicate delivery effects by subscription and source event. Subscription expiry or revocation stops further delivery. Voice input submits through the same grounded Q&A flow with permission status, text fallback and optional approved speech output. Cache public scorecard and shell data only, label the snapshot's source cycle and freshness, and use score replay when the connection returns. Exact triggers and platform scope follow the applicable requirements.
