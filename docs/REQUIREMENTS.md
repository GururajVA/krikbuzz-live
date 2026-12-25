# Krikbuzz Live requirements

## Source of truth

The [original supplied brief](#original-problem-statement) is the only project specification available in this phase. The identifiers below support traceability in the [test matrix](TEST_MATRIX.md). They carry no point values.

## Confirmed product scope

| ID | Requirement | Expected behavior from the brief |
| --- | --- | --- |
| R01 | Always-live match simulation | Cricket matches progress automatically and provide an ongoing live experience. |
| R02 | Accurate ball-by-ball scorecards | Match events and scorecards agree with the innings and the outcome of each delivery. |
| R03 | Sub-second updates | The live client receives score updates over native WebSockets. |
| R04 | Reconnection and missed-event recovery | A returning client can recover deliveries and converge on authoritative match state. |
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

Treat R01–R10 and R14 as the first delivery priority, pending the official classification. Push, offline and voice are explicit goals. Their scoring tier and acceptance details remain open. The brief supplies no additional named good-to-have items, confirmed bonus assignments or optional exclusions.

## Engineering and evaluation requirements

| ID | Area | Scope |
| --- | --- | --- |
| E01 | Contract and server boundaries | Preserve the prescribed API. Enforce authentication, authorization, validation and prediction locking server-side. |
| E02 | Durable, derived state | PostgreSQL is authoritative. Persist match events and derive statistics, predictions and rankings from actual data. Redis carries transient delivery and queues. |
| E03 | AI isolation and grounding | Run AI outside simulation and score delivery. Use actual cricket facts. Deliver real AI features and show degraded states when a provider is unavailable. |
| E04 | Engineering quality and security | Use the specified stack, keep code modular and typed, and protect credentials. Review existing work and keep dependencies proportionate. |
| E05 | Verification and workflow | Test alongside each feature. Preserve existing behavior and assertions, verify claims, and use incremental Git commits. Prioritize mandatory scope. |
| E06 | Deployment and reproducibility | Use pnpm workspaces, Docker and Docker Compose, and GitHub Actions. Select compatible stable versions and document the choices. |

The evaluation target is **100 core points plus 30 bonus points**. The brief supplies the totals. Criterion weights, pass thresholds beyond sub-second updates, classification, evaluator fixtures and submission format are open. Use the [test matrix](TEST_MATRIX.md) as a provisional evidence map and attach exact criterion identifiers once the rubric is available.

## Open questions and provisional assumptions

| ID | Open input | Working assumption and impact |
| --- | --- | --- |
| A01 | Exact HTTP and WebSocket contracts, including evaluator fixtures | [API contract](API_CONTRACT.md) records the missing fields. Public routes, payloads and protocol behavior depend on this input. Independent domain and infrastructure work can proceed in a later authorized phase. |
| A02 | Official rubric, core/bonus allocation and good-to-have list | Prioritize correctness, recovery and concurrency, then engagement and AI. Plan push, offline and voice as explicitly requested scope whose rubric tier remains open. |
| A03 | Match format, cadence, schedule, data set and rules for exceptional outcomes | Start planning around seedable T20-style simulations with successive fixtures, configurable cadence and a deterministic test clock. Confirm the cricket rules and support boundaries before encoding competition policy. |
| A04 | Prediction categories, allowed edits, cutoff, points, tie-breaks and leaderboard scope | Plan an upcoming-over window. Coordinate submission and first delivery through PostgreSQL so acceptance cannot race the cutoff. Treat scoring, edit rules and ranking as policy that requires definition. |
| A05 | Latency measurement, concurrency target and replay retention | Use a provisional p95 target below 1 second from PostgreSQL commit to client application under a documented representative workload. Record tail latency, gaps and recovery separately. Confirm evaluator conditions and the retention window. |
| A06 | Chat rules, access, retention and moderation verdicts | Plan per-match chat with authenticated posting, moderation before public display and explicit handling for delayed or unavailable verdicts. Confirm profiles, roles, categories, retention and appeals if required. |
| A07 | AI models, budget, question scope and required response format | Plan a server-side Gemini/Groq provider choice, with match-scoped committed evidence and abstention when evidence is insufficient. Confirm provider credentials and the live verification budget during AI integration. |
| A08 | Push triggers, offline depth, voice scope and supported browsers | Plan opt-in Web Push, a timestamped cached public scorecard and voice-assisted match Q&A with a text path. Confirm the required triggers, retention and browser/device matrix before implementation. |
| A09 | Guest access, account lifecycle and deployment target | Plan public score viewing and protected user writes, pending the contract. Use Compose for the reproducible environment and GitHub Actions for verification. A deployment target and delivery workflow remain open. |

## Original problem statement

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
