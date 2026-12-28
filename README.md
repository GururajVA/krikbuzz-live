# Krikbuzz Live

Krikbuzz Live is a mobile-first cricket match centre for continuous simulated T20 fixtures. Follow the ball-by-ball scorecard, make over predictions, check the standings and ask questions about the match. The match centre also supports wicket alerts, an offline scorecard and voice questions on compatible browsers.

[Open the live Krikbuzz Live match centre](https://krikbuzz-live-va.malaysiawest.cloudapp.azure.com)

## Features

- Always-running T20 simulation, scorecards, commentary and ordered WebSocket replay.
- Fan accounts, over predictions, standings, and separately provisioned admin access.
- Moderated fan chat, match-grounded questions, and three verified highlights per completed innings.
- Installable app shell, saved offline scores, optional wicket notifications and browser voice input.

## Stack and architecture

Next.js, React, TypeScript, Tailwind CSS and custom CSS power the match centre. Zustand holds live state and TanStack Query manages HTTP data. Express, `ws`, Zod and JWT with bcrypt handle the server boundary. PostgreSQL and Prisma store match data and coordinate background work through row locks and leases. Redis provides cross-replica notices and rate limits. BullMQ runs the foundation queue health probe. Gemini or Groq supplies configured AI. The repository includes Vitest, Supertest, Playwright, GitHub Actions and Docker Compose. [Architecture and version baseline](docs/ARCHITECTURE.md).

```mermaid
flowchart LR
    Fan[Browser or native WebSocket client] -->|HTTPS and WSS| Edge[Caddy]
    Edge --> Web[Next.js]
    Edge --> Api[Express and WebSocket gateway]
    Api --> DB[(PostgreSQL)]
    Api <--> Redis[(Redis)]
    Sim[Simulator] --> DB
    DB --> Relay[Outbox relay]
    Relay --> Redis
    Worker[AI and push worker] <--> DB
    Worker --> Providers[Gemini or Groq and Web Push]
```

## Project status

The public `demo` fixture runs continuous T20 matches between two fictional teams with 22 roster players. Azure for Students hosts the API and worker from release `bd0264c` on one Linux VM in Malaysia West with one API/WebSocket replica. The static IP protects the public URL across application updates.

| Scope | Evidence |
| --- | --- |
| Verified on Azure | Trusted HTTPS, ordered WSS replay, autonomous scoring, fan sign-up and login, predictions, leaderboard, grounded Ask and PostgreSQL persistence across restart. Fifty external WebSocket spectators received all 400 expected deliveries under one second in the bounded test. [Hosted performance](docs/PERFORMANCE_REPORT.md#prompt-13i-controlled-hosted-verification) |
| Verified locally | Automated browser and integration tests, a two-gateway Compose rehearsal, and an isolated credentialed Groq run for batched commentary, moderation, grounded Ask and innings summaries. [Test report](docs/TEST_REPORT.md#prompt-13f-credentialed-groq-verification) |
| Hosted AI | Groq Free powers a capped pilot for moderation, match-question classification, commentary and innings highlights. The API and worker share 18 attempts per rolling day. The site labels factual commentary and highlights, answers supported questions from committed facts, and refuses chat when moderation is unavailable. [Hosted pilot evidence](docs/TEST_REPORT.md#prompt-13h-b-hosted-groq-free-pilot) |
| Hosted limits | The one-VM deployment has no replica failover. Longer endurance, an off-host recovery copy and sustained availability through January 31 remain open. Wicket notifications require VAPID, which is unconfigured on Azure. Offline and voice features depend on browser support. |

![Desktop match centre with the live score and ball commentary](docs/images/match-desktop.jpg)

[Mobile match centre screenshot](docs/images/match-mobile.jpg)

| Directory | Purpose |
| --- | --- |
| `apps/web` | Next.js match centre, live scoreboard, account pages and same-origin API bridges |
| `apps/api` | Express and WebSocket API, authentication, T20 scorer, simulator, outbox and settlement relay, AI and push worker, and BullMQ health probe |
| `packages/` | Shared contracts and TypeScript configuration |
| `infrastructure/` | Docker images, development and production Compose, Caddy, and backup tooling |
| `tests/` | HTTP, integration and browser verification |
| `docs/` | Requirements, design, development guide and progress |

## Evaluator walkthrough

1. Open the [live match centre](https://krikbuzz-live-va.malaysiawest.cloudapp.azure.com) and follow the featured `demo` match as a guest. Watch the live score and recent deliveries update.
2. Select **Sign up**. Enter a display name, a unique test email address and a new password of at least 12 characters. Keep the password private. Signup creates a fan account. To verify login, sign out, choose **Log in** and enter the same email and password.
3. In **Predictions**, choose an open over and submit a bucket. Check the selection in **Account** and open **Leaderboard** for standings. In **Ask**, try “Who is the top scorer?”
4. To exercise replay, briefly switch the browser offline with the match open, then reconnect. The score feed resumes from the last applied delivery.

## Start locally

Use Docker Engine or Docker Desktop with the Compose plugin, then run from the repository root.

```sh
docker compose -f infrastructure/compose.yaml up --build -d --wait
docker compose -f infrastructure/compose.yaml ps --all
```

The one-shot `db-init` service applies migrations and seeds `demo`. Compose starts both the simulator and the outbox relay automatically. Open [the match centre](http://127.0.0.1:3000). The API returns HTTP 200 with `{"status":"ok"}` at [liveness](http://127.0.0.1:4000/api/health). [Readiness](http://127.0.0.1:4000/api/readiness) checks PostgreSQL and Redis and returns 503 if either is unavailable. Host bindings default to loopback. For initialization errors, use `docker compose -f infrastructure/compose.yaml logs db-init`. Stop with `docker compose -f infrastructure/compose.yaml down`, which keeps the development data volumes.

If another PostgreSQL instance uses host port `5432`, add `KRIKBUZZ_POSTGRES_PORT=15432` to the root `.env` and use `--env-file .env` when running Compose. Set the same port in `DATABASE_URL` for host development. With the images already built, resume startup with the existing containers and volumes.

```sh
docker compose --env-file .env -f infrastructure/compose.yaml up -d --no-build --wait
```

For hot reload on the host, use Node.js 24 and pnpm 10.14.0. If you do not already have a root `.env`, create one from `.env.example` using `Copy-Item .env.example .env` in PowerShell or `cp .env.example .env` in a POSIX shell. Then run the host setup.

```sh
docker compose --env-file .env -f infrastructure/compose.yaml up -d --wait postgres redis
pnpm install --frozen-lockfile
pnpm db:deploy
pnpm db:seed
pnpm dev
```

Run `pnpm simulator:dev`, `pnpm relay:dev` and `pnpm worker:dev` in separate terminals for autonomous scoring, Redis publication and background jobs. Running the seed again preserves the existing demo fixture and match state.

## Authentication

Use **Sign up** or **Log in** in the web header. Public signup creates a fan. The web session stays in memory and ends on logout, expiry or a full page reload. Protected API requests use the Bearer token from either auth response.

To provision an administrator, apply the migrations and supply `ADMIN_EMAIL`, `ADMIN_NAME` and `ADMIN_PASSWORD` through private environment variables. Run the command from the repository root with the intended `DATABASE_URL` configured.

```sh
pnpm auth:admin
```

The command is idempotent for an existing admin email and rejects an email assigned to a fan. Set a private `JWT_SECRET` of at least 32 characters for production. Use the same secret across API replicas. Development can generate a temporary key on startup.

## Browse and follow a match

Home opens the featured match. Use **Matches** to discover fixtures, then choose Overview, Scorecard, Predictions, Leaderboard, Fan chat or Ask in the match navigation. The same scoreboard stays connected as you switch views. The theme control switches between dark and light modes and remembers that choice.

Sign in to post chat and view your recent predictions in **Account**. An admin can open **Admin dashboard** after signing in. Its delivery button requests a due delivery through the existing protected simulator route. The scheduler runs on its own.

## Match feed

`GET /api/matches` returns the current scoreboard for each match. `GET /api/matches/demo/balls?since=0` returns the demo's full committed ball history. Supply the last seen `seq` instead of `0` to recover missed balls. Admins can send `POST /api/matches/demo/simulate` with a Bearer token to attempt the next due delivery. It returns `ball:null` if the slot is already claimed or still waiting. The automatic process uses the same transaction. The Azure profile targets one delivery every 2.75 seconds. [API contract](docs/API_CONTRACT.md#m2-matches-and-deliveries) · [Cricket rules](docs/CRICKET_RULES.md).

Connect to `/ws?matchId=demo&since=<last-applied-seq>` for the public ball stream. The browser opens this connection after its first score snapshot and reconnects automatically. For local host development the web process defaults to `ws://127.0.0.1:4000`. Set `PUBLIC_WS_ORIGIN` at web runtime if the public socket origin differs. In production, omit it to route same-origin `/ws` through the TLS ingress. [WebSocket contract](docs/API_CONTRACT.md#m3-websocket-score-stream).

```sh
npx --yes wscat -c 'ws://127.0.0.1:4000/ws?matchId=demo&since=0'
```

Use `wss://` with your deployed hostname and replace `0` with the last applied `seq` when reconnecting. The [API contract](docs/API_CONTRACT.md) lists the REST paths, authentication, response shapes, and auxiliary WebSocket frames.

## Predictions and standings

Log in as a fan, choose an eligible over, and predict `0-5`, `6-10` or `11+` runs. The first attempt locks the over, including a wide or no-ball. Completed overs award 10 points for an exact pick and 3 for an adjacent pick. Incomplete and unplayed overs cancel, and standings cover the current match cycle. The browser updates the leaderboard after each settlement over the existing WebSocket. [Prediction API](docs/API_CONTRACT.md#m4-predictions-and-leaderboard), [scoring rules](docs/CRICKET_RULES.md#over-predictions-and-ranking).

API clients can submit `POST /api/matches/:id/predictions` with a fan Bearer token and the JSON body `{"innings":1,"over":5,"bucket":"6-10"}`. The server resolves the eligible window from the current fixture, including after rollover. The upcoming fixture's opening over is available by body alone once the current fixture ends and before the next delivery. Numeric coordinates repeat across fixtures. The web app supplies the optional `If-Match` window ID to protect a selection made for a specific fixture. The Account view shows up to ten recent picks per match starting with the previous fixture, including any accepted next-fixture preview. [Prediction API](docs/API_CONTRACT.md#m4-predictions-and-leaderboard).

## Verification and runtime configuration

### Fan chat setup

Anyone can read match chat. Log in to send a plain-text message of up to 280 characters. After moderation, approved messages appear in live chat and history. Each signed-in user can make up to five attempts per match in ten seconds. The composer reports when to try again.

Set `AI_PROVIDER=gemini` and `GEMINI_API_KEY`, or `AI_PROVIDER=groq` and `GROQ_API_KEY`, in the API's private runtime environment. For local Compose, set them in the ignored root `.env` and pass `--env-file .env` as shown above. Default models are `gemini-2.5-flash-lite` and `openai/gpt-oss-20b`. Overrides in `GEMINI_MODEL` or `GROQ_MODEL` must support the adapter's structured-output settings. Keep keys in the hosting secret store for production. Without a reliable provider, posting returns HTTP 503 and approved history stays available. [Chat contract](docs/API_CONTRACT.md#m5-fan-chat), [Gemini structured output](https://ai.google.dev/gemini-api/docs/structured-output), [Groq structured output](https://console.groq.com/docs/structured-outputs).

### Automated checks

```sh
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test:unit
pnpm build
```

For `pnpm test:integration` and `pnpm test:e2e`, set `TEST_DATABASE_URL` to a dedicated migrated and seeded test database and `TEST_REDIS_URL` to a test Redis service. Integration covers readiness, BullMQ, auth, concurrent simulation, durable history, scorecard reconstruction, and a real simulator restart. After building, run `pnpm exec playwright install chromium` once and `pnpm test:e2e` to verify the mobile match feed and authentication flows.

For the Free AI integration suite, start a disposable Redis 8 instance with `redis-server --appendonly yes --appendfsync always`. The tests verify that each admitted reservation reaches the append-only file, and this test setting keeps the rolling-quota cases fast. The production Redis service keeps its existing AOF configuration.

With isolated PostgreSQL and Redis configured through the same test environment variables, run the full cadence WebSocket benchmark with the command below. Keep any other simulator off that test database. The harness starts two API processes and the outbox relay, writes real deliveries using the production transaction and compares every client's receipt against the committed sequences and commit timing bracket.

```sh
pnpm load:ws --clients 50 --balls 120 --max-latency-ms 1000
```

The GitHub Actions workflow runs application tests and a production image rehearsal with isolated PostgreSQL and Redis, local HTTPS and WSS, and an unvisited simulator. Both jobs passed for application release `72818c3`. [CI workflow](.github/workflows/ci.yml) · [Application release run](https://github.com/GururajVA/krikbuzz-live/actions/runs/52107901011).

## Cricket intelligence

The worker generates commentary for each delivery and three highlights at every innings end. The scoreboard and chat socket deliver these results as separate updates. The match centre labels factual fallback as scorecard commentary or highlights. A configured worker can replace fallback when a validated model plan becomes available.

Set the provider and key described above in both the API and worker environments. Run `pnpm db:deploy` before starting the updated processes. `pnpm worker:dev` or `pnpm worker:start` drains the durable queue. Commentary batches up to six deliveries of one match and waits up to 12 seconds for a batch to fill. Each generated plan is validated and saved individually. The worker supports configurable primary and fallback provider quotas and tracks token estimates and backlog. Leave capacity for the API's separate Ask and moderation budgets. [Worker configuration and metering](docs/OPERATIONS.md#ai-quotas-and-recovery).

Ask the Match uses the latest committed score at the start of the request. Try “Who is the top scorer?”, “How many runs were scored in the last over?” or “What is the required run rate?”. The API calculates figures from match data. Unsupported questions receive an explicit answer about what is available. [Grounding pipeline and verified examples](docs/ENGAGEMENT.md#grounded-question-answering).

The one-shot diagnostic exercises real batched commentary, summary and question plans using synthetic match facts and makes up to three provider requests. Use an ignored file dedicated to the diagnostic when testing on a Free plan. Pin `GROQ_MODEL=openai/gpt-oss-20b` for the verified Groq configuration, or select an available Gemini model explicitly. Regular CI uses deterministic fixtures and needs no provider key. [Private diagnostic setup and live results](docs/TEST_REPORT.md#prompt-13f-credentialed-groq-verification) · [Model options and costs](docs/HOSTING_COSTS.md#ai-request-and-cost-projection).

The isolated Groq verification made 11 real requests with `openai/gpt-oss-20b`, using 3,679 input and 623 completion tokens with no retries. The evidence covers generated outputs, grounding, moderation and usage metering. [Credentialed verification and token usage](docs/TEST_REPORT.md#prompt-13f-credentialed-groq-verification).

## Wicket alerts, offline scorecards and voice

To enable wicket alerts, run `pnpm --filter @krikbuzz/api exec web-push generate-vapid-keys` once in a private terminal. Store the pair as `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` and set `VAPID_SUBJECT` to a maintained `mailto:` address or HTTPS contact URL. Configure the same values on the API and worker, apply `pnpm db:deploy`, and restart both processes. Keep the private key in the host's secret store and retain the pair across deployments. If keys change, devices must subscribe again. Keep the worker running for unattended delivery. [Web Push library configuration](https://github.com/web-push-libs/web-push#command-line).

Sign in and select **Enable wicket alerts** from a match overview. You can pause alerts, resume them or remove the subscription from the same device. Each browser profile follows one match for notifications. Use HTTPS in production and grant notification permission from the browser prompt. On supported iPhones and iPads, first add the app to the Home Screen and open it from there. [PushManager permissions](https://developer.mozilla.org/en-US/docs/Web/API/PushManager/subscribe) · [WebKit Home Screen Web Push](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/).

Open a match online to save its last applied public scorecard on the device. Reopening the match offline shows its stored score and timestamp, and the app resumes from the saved delivery when it reconnects. Where the browser offers installation, use **Install app** or its own installation menu. [Browser installation requirements](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable).

In **Ask**, select **Use microphone** to dictate a question when the browser supports speech recognition. Edit the transcript and submit it normally. **Read answer aloud** uses browser speech synthesis where available. Browser recognition may send audio to the browser vendor and may require a network connection. The app submits the question text through the same grounded endpoint. [Speech recognition compatibility](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition) · [Verification scope](docs/TEST_MATRIX.md#bonus-verification).

## Deploy the application

The public Azure deployment uses the single-gateway overlay for the production stack. The same host runs standalone Next.js, the simulator, relay, worker, private PostgreSQL and Redis, and Caddy for HTTPS/WSS. The base Compose profile also supports two API replicas. Prepare DNS and the private `.env.production` file before applying the overlay. [Deployment guide](docs/DEPLOYMENT.md#zero-cost-profile) · [Environment reference](infrastructure/production.env.example).

```sh
docker compose --env-file .env.production -f infrastructure/compose.production.yaml -f infrastructure/compose.zero-cost.yaml build api web db-init
docker compose --env-file .env.production -f infrastructure/compose.production.yaml -f infrastructure/compose.zero-cost.yaml up -d --no-build --wait
```

The one-shot database service applies migrations and safely seeds `demo`. Keep the static IP and its Azure DNS label, the PostgreSQL volume and the Caddy TLS volumes when updating the public instance. The hosted backup verified at release is local to the VM. [Deployment and recovery](docs/DEPLOYMENT.md) · [Unattended operations](docs/OPERATIONS.md).

## Submission

- Use a public GitHub repository created after December 21, 2026 at 12:00 a.m. Verify the host-recorded creation time and use the organizer's time zone if the comparison depends on it. Preserve the genuine commit history.
- Provide a publicly accessible live URL. Host the application independently of the developer's computer, with automatic simulation and recovery, durable storage, and unattended operation through at least January 31, 2027.
- Submit a description with exactly three lines and no more than 600 characters total.

```text
Krikbuzz Live simulates T20 cricket and streams live scores, ball replay, predictions and leaderboards.
Built with Next.js, Express, WebSockets, PostgreSQL and Redis, with match answers grounded in stored scores.
Next, expand AI coverage within quota and verify delivery under larger hosted loads.
```

### AI-assisted development

OpenAI Codex assisted with architecture, code and test implementation, debugging, documentation and deployment. The candidate set the project requirements and authorized release decisions. This disclosure covers development assistance. The separate credentialed Groq test verifies the app's runtime AI integration. The candidate should be able to explain the implementation and follow the organizer's disclosure and ownership rules during submission and the technical interview. [Developer guide](docs/DEVELOPER_GUIDE.md) · [Runtime AI evidence](docs/TEST_REPORT.md#prompt-13f-credentialed-groq-verification).

## Project documentation

- Product scope, delivery constraints, and submission requirements. [Requirements](docs/REQUIREMENTS.md)
- Service responsibilities, transactions, live recovery, and deployment design. [Architecture](ARCHITECTURE.md)
- Database model, scoring rules and delivery verification. [Data model](docs/DATA_MODEL.md) · [Cricket rules](docs/CRICKET_RULES.md) · [Real-time design](docs/REALTIME.md)
- Implementation walkthrough and technical interview preparation. [Developer guide](docs/DEVELOPER_GUIDE.md)
- Phase deliverables and evidence. [Implementation plan](docs/IMPLEMENTATION_PLAN.md) · [Test matrix](docs/TEST_MATRIX.md)
- Independent local verification and release boundaries. [Test report](docs/TEST_REPORT.md) · [Performance report](docs/PERFORMANCE_REPORT.md) · [Security review](docs/SECURITY_REVIEW.md) · [Known limitations](docs/KNOWN_LIMITATIONS.md)
- Final requirements status, submitted revisions, and daily and weekly maintenance. [Final handover](docs/FINAL_HANDOVER.md)
- Shared coding-agent instructions. [AGENTS.md](AGENTS.md) · [GEMINI.md](GEMINI.md)
