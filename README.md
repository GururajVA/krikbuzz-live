# Krikbuzz Live

Krikbuzz Live is a mobile-first cricket match centre in development. It is designed for always-live simulated matches, ball-by-ball scorecards, WebSocket updates with missed-event recovery, over predictions, and live leaderboards. Its scope also includes AI-moderated chat, grounded match Q&A, AI commentary and innings summaries, push notifications, offline scorecards, and voice interaction.

The foundation uses Next.js and TypeScript for the web shell, Express for the API, PostgreSQL with Prisma for durable fixture and roster data, and Redis and BullMQ for background work. Docker Compose provisions the local stack, and GitHub Actions defines repeatable builds and checks.

## Project status

The foundation includes a seeded fixture addressable by the public ID `demo`, with two fictional teams and 22 players. Simulation, live scores and fan interactions are later implementation phases. See [Project progress](docs/PROGRESS.md).

## Start locally

Use Docker Engine or Docker Desktop with the Compose plugin, then run from the repository root.

```sh
docker compose -f infrastructure/compose.yaml up --build -d --wait
docker compose -f infrastructure/compose.yaml ps --all
```

The one-shot `db-init` service applies migrations and seeds `demo` before the API and worker start. Open [the match centre](http://127.0.0.1:3000). The API returns HTTP 200 with `{"status":"ok"}` at [liveness](http://127.0.0.1:4000/api/health). [Readiness](http://127.0.0.1:4000/api/readiness) checks PostgreSQL and Redis and returns 503 if either is unavailable. Host bindings default to loopback. For initialization errors, use `docker compose -f infrastructure/compose.yaml logs db-init`. Stop with `docker compose -f infrastructure/compose.yaml down`, which keeps the development data volumes.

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

Run `pnpm worker:dev` in a second terminal for the background worker. Running the seed again preserves the existing demo fixture and match state.

## Verification and runtime configuration

```sh
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test:unit
pnpm build
```

For `pnpm test:integration`, set `TEST_DATABASE_URL` to a dedicated migrated test database and `TEST_REDIS_URL` to a test Redis service. The suite exercises real readiness, concurrent seed retries and a BullMQ job round trip. After building with the local dependencies up, run `pnpm exec playwright install chromium` once and `pnpm test:e2e` to verify the mobile screen, API bridge and retry behavior.

For a production build use `pnpm build`. Inject runtime settings through the hosting environment and start compiled services with `pnpm start` and `pnpm worker:start`. Run `pnpm db:deploy` as a release step. Set `NODE_ENV=production`, explicit PostgreSQL and Redis URLs, a strong API `JWT_SECRET`, and the web's server-only `API_ORIGIN`. Configure `CORS_ORIGINS` only for approved HTTPS browser origins. The worker requires Redis configuration and does not require the signing secret or database credentials. The Compose file uses throwaway settings for local development.

## Submission

- Use a public GitHub repository created after December 21, 2026 at 12:00 a.m. Verify the host-recorded creation time and use the organizer's time zone if the comparison depends on it. Preserve the genuine commit history.
- Provide a publicly accessible live URL. Host the application independently of the developer's computer, with automatic simulation and recovery, durable storage, and unattended operation through at least January 31, 2027.
- Submit a description with exactly three lines and no more than 600 characters total. Draft it from the implementation and verified results before submission, following this template.

```text
<What Krikbuzz Live does for users>
<How the submitted application was built>
<What would be improved next>
```

The candidate should be able to explain each claim in the description and trace the implementation during the AI technical interview. Follow the competition's AI-assisted development and ownership rules. Report contributions and test results accurately.

## Project documentation

- Product scope, delivery constraints, and submission requirements. [Requirements](docs/REQUIREMENTS.md)
- Service responsibilities, transactions, live recovery, and deployment design. [Architecture](ARCHITECTURE.md)
- Database model, scoring rules and delivery verification. [Data model](docs/DATA_MODEL.md) · [Cricket rules](docs/CRICKET_RULES.md) · [Real-time design](docs/REALTIME.md)
- Implementation walkthrough and technical interview preparation. [Developer guide](docs/DEVELOPER_GUIDE.md)
- Phase deliverables and evidence. [Implementation plan](docs/IMPLEMENTATION_PLAN.md) · [Test matrix](docs/TEST_MATRIX.md)
- Shared coding-agent instructions. [AGENTS.md](AGENTS.md) · [GEMINI.md](GEMINI.md)
