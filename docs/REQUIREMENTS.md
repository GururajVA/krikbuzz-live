# Krikbuzz Live requirements

## Source of truth

The [original supplied brief](#original-problem-statement), [official submission addendum](#official-submission-requirements), [technical design and acceptance requirements](#technical-design-and-acceptance-requirements) and supplied milestone contracts govern the project together. The identifiers below support traceability in the [test matrix](TEST_MATRIX.md). They carry no point values.

## Confirmed product scope

| ID | Requirement | Expected behavior from the brief |
| --- | --- | --- |
| R01 | Always-live match simulation | Cricket matches progress automatically without a browser. M2 requires at least one delivery every three seconds in healthy operation, a stable `demo` stream through T20 cycles and safe restart and concurrency handling. |
| R02 | Accurate ball-by-ball scorecards | Match events and scorecards agree with the innings and the outcome of each delivery. |
| R03 | Sub-second updates | Every connected client in the required 50-client evaluation receives each committed ball within 1 second over native WebSockets. |
| R04 | Reconnection and missed-event recovery | A returning client receives every missed ball in ascending durable sequence and converges on authoritative match state. |
| R05 | Over-based predictions | Authenticated, authorized submissions are validated and locked on the server. |
| R06 | Real-time leaderboards | Rankings derive from actual settled predictions and update live. |
| R07 | AI-moderated fan chat | Fan messages receive a real moderation decision before public distribution. |
| R08 | AI-generated ball commentary | Actual committed delivery facts inform generated commentary, asynchronously from scoring. |
| R09 | Grounded match Q&A | Answers use authoritative match data and handle insufficient evidence. |
| R10 | AI-generated innings summaries | Summaries reflect completed innings facts and respect the same grounding rules. |
| R11 | Push notifications | Users receive actual supported notifications when subscribed and when the defined triggers occur. |
| R12 | Offline scorecards | Users can open previously available scorecard data while disconnected. |
| R13 | Voice interaction | Supported users can interact with a real voice flow. |
| R14 | Mobile-first user experience | User-facing flows have loading, empty, error and success states. Live, reconnecting and offline data are clearly distinguished. |

| Evaluation group | Supplied scope |
| --- | --- |
| Mandatory M1–M7 | M1 authentication and authorization, M2 autonomous simulation and durable scorecards, M3 ordered WebSockets and replay, M4 predictions and standings, M5 moderated chat, M6 ball commentary and grounded Ask, M7 responsive frontend |
| Good-to-have G1–G2 | G1 Redis-based horizontal scaling, G2 grounded innings summaries |
| Bonuses A–C | A wicket Web Push, B installable PWA and offline scorecards, C voice Ask the Match |

## Engineering and evaluation requirements

| ID | Area | Scope |
| --- | --- | --- |
| E01 | Contract and server boundaries | Preserve the prescribed API. Enforce authentication, authorization, validation and prediction locking server-side. |
| E02 | Durable, derived state | PostgreSQL is authoritative for match events, prediction results, rankings and domain jobs. Redis carries transient notices and rate-limit state. |
| E03 | AI isolation and grounding | Run AI outside simulation and score delivery. Use actual cricket facts. Deliver real AI features and show degraded states when a provider is unavailable. |
| E04 | Engineering quality and security | Keep code modular and typed, protect credentials and keep dependencies proportionate. The challenge allows any stack. The [architecture](ARCHITECTURE.md#version-baseline) documents the implementation choices. |
| E05 | Verification and workflow | Test alongside each feature. Preserve existing behavior and assertions, verify claims, and use incremental Git commits. Prioritize mandatory scope. |
| E06 | Deployment and reproducibility | Use pnpm workspaces, Docker and Docker Compose, and GitHub Actions. Select compatible stable versions and document the choices. |

The supplied category totals are **100 core points plus 30 bonus points**. The supplied feature classifications are listed above. Detailed scoring and evaluator fixtures remain open, including the allocation among individual bonus features. Use the [test matrix](TEST_MATRIX.md) for evidence by requirement.

## Official submission requirements

| ID | Requirement |
| --- | --- |
| S01 | The GitHub repository must be public and created after December 21, 2026, at 12 AM. |
| S02 | The application must have a publicly accessible live URL. |
| S03 | The deployed application must function independently without manual intervention from the developer. |
| S04 | The deployment must remain operational until at least January 31, 2027. |
| S05 | The repository must contain `README.md` and `ARCHITECTURE.md` at the repository root. |
| S06 | The submission requires a project description consisting of three lines and no more than 600 characters. The lines explain what the application does, how it was built and what would be improved next, in that order. |
| S07 | An AI technical interview will be conducted based on the submitted project description. |
| S08 | The candidate must genuinely understand the implementation and comply with the competition's rules regarding AI-assisted development and project ownership. |

## Additional engineering constraints

| ID | Constraint |
| --- | --- |
| O01 | Design the project for unattended operation throughout the evaluation period. |
| O02 | Avoid deployment platforms that suspend the simulator or terminate persistent WebSocket connections due to inactivity. |
| O03 | Ensure automatic recovery after process crashes and infrastructure restarts. |
| O04 | Ensure database persistence across deployments. |
| O05 | Ensure the simulator automatically resumes without requiring a user to visit the website. |
| O06 | Account for AI provider quotas, rate limits and operational costs. |
| O07 | Never depend on the developer's personal computer remaining powered on. |
| O08 | Never expose credentials in the public GitHub repository. |
| O09 | Do not backdate commits or manipulate repository creation dates. |
| O10 | Do not fabricate development history, ownership claims or test results. |
| O11 | Prompt 13G-A2 limits evaluation-period operation to ₹0 out of pocket. Use verified no-charge allowances or credits, with no automatic paid conversion. Disclose AI or gateway limitations of a reduced profile. |

## Documentation and developer understanding

| ID | Requirement |
| --- | --- |
| M01 | Maintain `README.md`, `ARCHITECTURE.md`, `AGENTS.md`, `GEMINI.md`, `.env.example` and `.gitignore` at the repository root. Additional documentation may remain inside `docs/`. |
| M02 | Keep substantive architecture documentation in root `ARCHITECTURE.md`, covering the system design and operational behavior directly. |
| M03 | Keep [Developer guide](DEVELOPER_GUIDE.md) synchronized with the actual implementation. Cover module responsibilities, important functions and their purposes, request and event flows, critical algorithms, design decisions, common failure scenarios, debugging instructions, technical trade-offs and relevant source-code references. |
| M04 | Throughout implementation, explain significant technical decisions, complex algorithms, database transactions, concurrency handling and security mechanisms. Integrate the addendum into subsequent phases and preserve existing implementation. |

## Technical design and acceptance requirements

| ID | Requirement |
| --- | --- |
| T01 | Measure every client-ball pair across 50 connected clients from durable server commit to receipt of the complete WebSocket message carrying the ball. Preserve the original sub-second constraint. |
| T02 | Reconnection returns all missed balls in ascending sequence, including deliveries committed during reconnect. Duplicated or reordered Redis notices and process restart cannot create a permanent gap. |
| T03 | Public match ID `demo` stays stable across cycles. Each cycle, innings and over window has a distinct internal identity, and the score cursor never resets. |
| T04 | Support horizontal scaling of HTTP and WebSocket processes. Use durable synchronization for competing simulator instances, concurrent predictions at the cutoff, settlement retries, concurrent chat across instances and restarts. |
| T05 | Provide an explicit planning estimate and verification approach for 100,000 concurrent fans. Performance claims require a real load run and measured topology. |
| T06 | Specify an internally consistent simplified T20 simulation, supported cricket outcomes and excluded rules. Define provisional adjacent-bucket scoring, incomplete-over outcomes and cycle-scoped prediction behavior. |
| T07 | Simulation progress remains independent of LLM latency, errors and rate limits. |
| T08 | Create a documented monorepo layout and implementation-ready architecture for data, frontend, backend, HTTP, WebSocket, scoring, recovery, predictions, AI, chat, Redis, scaling, security and deployment. Provide ordered implementation phases with acceptance, dependencies and commands. |

## M4 prediction requirements

- `POST /api/matches/:id/predictions` accepts an authenticated fan and exactly `innings`, `over` and `bucket` in the body. A header is optional. Eligible body-only requests work after rollover and an explicit ID for a stale fixture is rejected.
- Accept one prediction per fan and over in each fixture. Close the window on the first attempted delivery even when it is a wide or no-ball. Settle from the committed team runs and award 10 for exact, 3 for adjacent and 0 for other picks. [Prediction contract](API_CONTRACT.md#m4-predictions-and-leaderboard).

## M5 fan chat requirements

- `POST /api/matches/:id/chat` accepts `{"text":"..."}` from authenticated users. Isolate rooms by match. Persist only approved messages in PostgreSQL, publish them through Redis and WebSocket gateways, and provide paginated history with deterministic order and duplicate protection. Display the author, message and timestamp as plain text with a validated length limit.
- Enforce at most five attempts per user and per match in a rolling ten-second window using an atomic Redis operation across API replicas. Return HTTP 429 and retry information when a user reaches the limit.
- Use a configurable real LLM provider with strict structured output. Treat input as untrusted data. Detect clearly abusive messages, harassment, threats, hate and other disallowed content while allowing cricket banter and disagreement. Account for Hindi, Hinglish, other common Indian languages and transliteration.
- Reject disallowed messages with HTTP 422. On timeout, provider unavailability or an invalid result, return a temporary service error. Withhold the message from persistence, broadcast and history in both cases. Set timeouts and keep sensitive data out of logs. Deterministic test providers are permitted only in automated tests.
- Verify approvals, disallowed messages, six attempts across two replicas, prompt injection, literal rendering of HTML and scripts, provider failures, room isolation and real-time delivery. [Implemented contract](API_CONTRACT.md#m5-fan-chat).

## M6 and G2 grounded intelligence requirements

- M6 queues a short commentary line for every committed delivery, including extras. The provider can use only its structured delivery facts. Never invent participants, statistics, match circumstances, shot types or directions. Persist the result against the source sequence and send a separate WebSocket update.
- G2 ends each innings with an asynchronous summary containing exactly three verified highlights. Keep one durable summary per innings and announce its availability.
- Use server-side Gemini or Groq configuration, bounded concurrency, request deadlines, retry policies, backlog observability and idempotent completion. Keep provider latency and failure outside score persistence and broadcasting. Identify factual fallback explicitly and retry it when eligible.
- `POST /api/matches/:id/ask` accepts `{"question":"..."}` and returns `{"answer":"..."}`. Allowlist intents and use one committed snapshot for score, top scorer, leading wicket-taker, run rates, overs, boundaries, extras, partnerships, individual figures, result, innings comparison and remaining chase deliveries. Only server functions calculate or format numerical facts.
- Reject secret requests and instruction overrides, use bounded inputs and rate limits, and explain missing, unsupported, ambiguous and future information honestly. Verify fabricated values, malformed provider output, timeout and backlog behavior. Keep the credential-gated live provider smoke separate from deterministic automated tests. [M6 contract](API_CONTRACT.md#m6-and-g2-match-intelligence).

## Open questions and provisional assumptions

| ID | Open input | Working assumption and impact |
| --- | --- | --- |
| A01 | Evaluator fixtures and any additional canonical wire examples | [API contract](API_CONTRACT.md) records the supplied operations and the application extensions. The local contract suite exercises the supplied shapes. |
| A02 | Detailed rubric and point allocation within the supplied category totals | Apply the confirmed M1–M7, G1–G2 and A–C classifications and retain evidence for each requirement. |
| A03 | Official fixture inputs, roster data and applicable exceptions | M2 targets every two seconds by default or 2.75 seconds with the reduced profile. Both target the three-second delivery bound. Use the [simplified T20 design](CRICKET_RULES.md) with seeded cycles and a deterministic test clock. Record actual cadence and fixtures in evaluation runs. |
| A04 | Further organizer rules for tie-breaks or leaderboard scope | M4 supplies the three-field prediction body, bucket values and 10/3/0 points. The implemented policy defines incomplete overs, cycle-scoped ranking and a shared window lock. [Prediction rules](CRICKET_RULES.md#over-predictions-and-ranking). |
| A05 | Evaluator fixtures, socket protocol and any replay retention beyond the evaluation window | Enforce all-pair 50-client delivery, report max and percentiles, and compare complete ordered history against committed rows. Keep all score events queryable through evaluation. See [Real-time verification](REALTIME.md#acceptance-verification). |
| A06 | Chat rules, access, retention and moderation verdicts | Plan per-match chat with authenticated posting, moderation before public display and explicit handling for delayed or unavailable verdicts. Confirm profiles, roles, categories, retention and appeals if required. |
| A07 | AI models, budget, question scope and required response format | Plan a server-side Gemini/Groq provider choice, with match-scoped committed evidence and abstention when evidence is insufficient. Confirm provider credentials and the live verification budget during AI integration. |
| A08 | Push triggers, offline depth, voice scope and supported browsers | Plan opt-in Web Push, a timestamped cached public scorecard and voice-assisted match Q&A with a text path. Confirm the required triggers, retention and browser/device matrix before implementation. |
| A09 | Deployment target and any additional account lifecycle operations | Scores and replay are public. Fan and admin writes use the supplied Bearer roles. Use Compose locally and qualify the approved host and GitHub Actions workflow before submission. |
| A10 | Competition time zone for the repository cutoff and evaluation end date | Preserve the stated local date and time and retain GitHub's actual creation timestamp with its offset. Confirm the organizer's time zone if the timestamp is close enough to the cutoff for the offset to affect eligibility. Allow hosting margin to cover all of January 31, 2027 while the offset is open. |
| A11 | Full rules on AI-assisted development, disclosures and project ownership | Verify the organizer's policy before attesting to compliance. Preserve real development history and evidence. The candidate will use the implementation guide and actual code to prepare for the description-based interview. |
| A12 | Hosting plan, evaluation-period budget and public release environment | Compare always-running hosted options against process restart behavior, no-traffic WebSocket behavior, durable storage, logs and quota/cost limits. Provider selection and deployment verification remain pending. |

## Original problem statement

The original project brief is retained below. Prompt 13D confirms that the evaluator accepts any technology stack.

> Act as a Principal Full Stack Engineer, Distributed Systems Architect, AI Engineer, UI/UX Designer and QA Engineer responsible for building a production-quality application called Krikbuzz Live.
>
> The problem statement I have provided is the authoritative source of truth for this project. Read and understand every requirement, mandatory feature, API contract, evaluation criterion, good-to-have feature and bonus feature.
>
> ## Project objective
>
> Build a scalable, real-time, mobile-first cricket match centre that provides:
>
> - Always-live simulated cricket matches.
> - Accurate ball-by-ball scorecards.
> - Sub-second WebSocket updates.
> - Reliable reconnection and missed-event recovery.
> - Over-based predictions.
> - Real-time leaderboards.
> - AI-moderated fan chat.
> - AI-generated ball commentary.
> - Grounded cricket match question answering.
> - AI-generated innings summaries.
> - Push notifications, offline scorecards and voice interaction.
>
> The objective is to maximize the evaluation score of 100 core points and 30 bonus points.
>
> ## Technology stack
>
> - Frontend: Next.js, TypeScript, Tailwind CSS, shadcn/ui, Motion.
> - Backend: Node.js, Express, TypeScript.
> - Database: PostgreSQL with Prisma.
> - Real-time: Native WebSockets using ws.
> - Distributed infrastructure: Redis pub/sub and BullMQ.
> - Authentication: JWT and bcrypt.
> - Validation: Zod.
> - AI: Configurable Gemini or Groq provider.
> - State management: Zustand and TanStack Query.
> - Testing: Vitest, Supertest, Playwright and WebSocket load tests.
> - Infrastructure: Docker and Docker Compose.
> - CI/CD: GitHub Actions.
> - Package management: pnpm workspaces.
>
> Select compatible stable versions and document them.
>
> ## Non-negotiable engineering rules
>
> 1. Never modify the required API contract to make implementation easier.
> 2. Never substitute mock functionality for a working mandatory feature.
> 3. Never hardcode statistics, predictions, leaderboard results or AI answers.
> 4. PostgreSQL must be the durable source of truth.
> 5. Redis must not be the only storage for match events.
> 6. Authentication, authorization, validation and prediction locking must happen on the server.
> 7. AI operations must never block the ball simulation or real-time scoreboard.
> 8. AI must never invent cricket statistics.
> 9. All user-facing features must have loading, empty, error and success states.
> 10. Build reusable, modular and strongly typed code.
> 11. Never expose API keys, database credentials or server secrets to clients.
> 12. Avoid unnecessary dependencies and overengineering.
> 13. Write meaningful tests alongside each implementation.
> 14. Do not claim a feature works unless it has been implemented and verified.
> 15. Preserve previously working functionality during subsequent development phases.
> 16. Inspect existing files before changing them.
> 17. Do not delete tests or weaken assertions just to make tests pass.
> 18. Use realistic implementation rather than placeholder buttons and artificial success messages.
> 19. Use incremental Git commits with meaningful commit messages.
> 20. Prioritize mandatory requirements before bonus features.
>
> ## Persistent project context
>
> Create the following files:
>
> - AGENTS.md — Permanent instructions for AI coding agents.
> - GEMINI.md — Instructions referencing the shared project context.
> - docs/REQUIREMENTS.md — Complete requirements and original problem statement.
> - docs/ARCHITECTURE.md — Architecture decisions.
> - docs/API_CONTRACT.md — Exact required endpoints and payloads.
> - docs/IMPLEMENTATION_PLAN.md — Development phases.
> - docs/PROGRESS.md — Completed, pending and blocked tasks.
> - docs/DECISIONS.md — Engineering decisions and trade-offs.
> - docs/TEST_MATRIX.md — Mapping of evaluation criteria to tests.
>
> Ensure future development phases reference these files instead of relying entirely on conversation history.
>
> For this phase, only establish project context, identify requirements, ambiguities, constraints, potential risks and evaluation priorities.
>
> Do not begin application implementation yet.
>
> At the end, provide:
>
> - Your understanding of the project.
> - Mandatory and optional features.
> - Technical risks.
> - Evaluation requirements.
> - Ambiguities and reasonable assumptions.
> - Files created.
>
> Wait for the next development-phase instruction.
