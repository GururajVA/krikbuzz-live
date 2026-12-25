# Krikbuzz Live

Krikbuzz Live is a mobile-first cricket match centre in development. It is designed for always-live simulated matches, ball-by-ball scorecards, WebSocket updates with missed-event recovery, over predictions, and live leaderboards. Its scope also includes AI-moderated chat, grounded match Q&A, AI commentary and innings summaries, push notifications, offline scorecards, and voice interaction.

The foundation uses Next.js and TypeScript for the web shell, Express for the API, PostgreSQL with Prisma for durable fixture and roster data, and Redis and BullMQ for background work. Docker Compose provisions the local stack, and GitHub Actions defines repeatable builds and checks.

## Project status

The foundation includes a seeded fixture addressable by the public ID `demo`, with two fictional teams and 22 players. M1 adds signup, login and an account page. Simulation, live scores and fan interactions are later implementation phases. See [Project progress](docs/PROGRESS.md).

| Directory | Purpose |
| --- | --- |
| `apps/web` | Next.js match centre, account pages and same-origin API bridges |
| `apps/api` | Express API and auth middleware, Prisma migrations and demo seed, and BullMQ worker |
| `packages/` | Shared contracts and TypeScript configuration |
| `infrastructure/` | Docker build targets and local Compose services |
| `tests/` | HTTP, integration and browser verification |
| `docs/` | Requirements, design, development guide and progress |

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

## Authentication

Use **Sign up** or **Log in** in the web header. Public signup creates a fan. The web session stays in memory and ends on logout, expiry or a full page reload. Protected API requests use the Bearer token from either auth response.

To provision an administrator, apply the migrations and supply `ADMIN_EMAIL`, `ADMIN_NAME` and `ADMIN_PASSWORD` through private environment variables. Run the command from the repository root with the intended `DATABASE_URL` configured.

```sh
pnpm auth:admin
```

The command is idempotent for an existing admin email and rejects an email assigned to a fan. Set a private `JWT_SECRET` of at least 32 characters for production. Use the same secret across API replicas. Development can generate a temporary key on startup.

## Verification and runtime configuration

```sh
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test:unit
pnpm build
```

For `pnpm test:integration` and `pnpm test:e2e`, set `TEST_DATABASE_URL` to a dedicated migrated test database and `TEST_REDIS_URL` to a test Redis service. Integration tests cover readiness, concurrent seed retries, a BullMQ round trip, and authentication and authorization against those services. After building, run `pnpm exec playwright install chromium` once and `pnpm test:e2e` to verify the mobile match centre and browser authentication flows.

GitHub Actions runs the foundation check suite on pull requests and pushes to `main`, using dedicated PostgreSQL and Redis services. [CI workflow](.github/workflows/ci.yml).

## Deploy the foundation

Provision persistent PostgreSQL and Redis on the hosting platform. Build the workspace with `pnpm install --frozen-lockfile` and `pnpm build`, or build the `web`, `api`, `worker` and `db-tools` targets from the [Dockerfile](infrastructure/Dockerfile). Run `pnpm db:deploy` against the hosted database before starting the application. Run `pnpm db:seed` to provision the demo fixture on a fresh database. The seed can be rerun.

For the host-based build, start the compiled applications with `pnpm start` and the worker with `pnpm worker:start`. Set `NODE_ENV=production`, inject the database and Redis URLs and a strong API `JWT_SECRET`, and configure the web's server-only `API_ORIGIN`. Set `CORS_ORIGINS` to the approved HTTPS browser origins. Give the worker its Redis URL. Use HTTPS ingress and check API readiness and the web health bridge after release. The local Compose file uses disposable development credentials. See [deployment architecture](ARCHITECTURE.md#unattended-deployment).

## Submission

- Use a public GitHub repository created after December 21, 2026 at 12:00 a.m. Verify the host-recorded creation time and use the organizer's time zone if the comparison depends on it. Preserve the genuine commit history.
- Provide a publicly accessible live URL. Host the application independently of the developer's computer, with automatic simulation and recovery, durable storage, and unattended operation through at least January 31, 2027.
- Submit a description with exactly three lines and no more than 600 characters total. Update this foundation-stage draft against the deployed release before submitting.

```text
Krikbuzz Live provides a mobile cricket match centre foundation with a seeded demo fixture and live service checks.
Built with Next.js, Express, PostgreSQL, Prisma, Redis and BullMQ in a pnpm workspace, with Docker Compose and GitHub Actions.
Next, add autonomous ball-by-ball scoring and durable WebSocket replay, then verify the hosted experience under load.
```

The candidate should be able to explain each claim in the description and trace the implementation during the AI technical interview. Follow the competition's AI-assisted development and ownership rules. Report contributions and test results accurately.

## Project documentation

- Product scope, delivery constraints, and submission requirements. [Requirements](docs/REQUIREMENTS.md)
- Service responsibilities, transactions, live recovery, and deployment design. [Architecture](ARCHITECTURE.md)
- Database model, scoring rules and delivery verification. [Data model](docs/DATA_MODEL.md) · [Cricket rules](docs/CRICKET_RULES.md) · [Real-time design](docs/REALTIME.md)
- Implementation walkthrough and technical interview preparation. [Developer guide](docs/DEVELOPER_GUIDE.md)
- Phase deliverables and evidence. [Implementation plan](docs/IMPLEMENTATION_PLAN.md) · [Test matrix](docs/TEST_MATRIX.md)
- Shared coding-agent instructions. [AGENTS.md](AGENTS.md) · [GEMINI.md](GEMINI.md)
