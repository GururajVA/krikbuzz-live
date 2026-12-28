# Production deployment

## Hosting decision

The release budget is ₹0. The preferred candidate is a genuine Google Cloud Free Trial VM if the account is eligible and its credit covers the full evaluation period. Azure for Students is a no-card fallback, subject to eligibility, stock and measured traffic. No account enrollment or resource provisioning is part of this phase. [Current comparison and credit estimates](HOSTING_COSTS.md#zero-cost-deployment-qualification) · [Public acceptance plan](OPERATIONS.md#prompt-13g-a-public-acceptance-plan).

The default two API processes share a host and disk. A host or volume failure can affect both. Qualify backup recovery and install external alerts before submission. Keep billing, domain and provider configuration valid through January 31, 2027 inclusive. [Unattended operations](OPERATIONS.md).

## Zero-cost profile

Privately check eligibility before requesting deployment. At [Google Cloud Free](https://cloud.google.com/free), confirm the offer is the $300/90-day Free Trial with usable balance above the selected credit forecast. Google can require a card verification hold. Decline paid activation and verify the Free Trial account type, regional VM, disk and IPv4 quota, and expiry beyond January 31. If a hold or the eligibility rules rule out Google, apply using the eligible school email via [Azure for Students](https://azure.microsoft.com/free/students/). Verify the sponsorship balance and expiry, leave the spending limit enabled, check the intended region and SKU, and skip Marketplace add-ons. An existing OCI tenancy can use verified free allowances when capacity and reclamation risk are acceptable. Stop before creating a VM, IP, bucket, DNS entry or other resource and share only the nonsecret eligibility, balance and expiry.

After separate deployment approval, use the zero-cost overlay for the approved hostname and the same reproducible image build, migrations and volume retention as the default configuration. Define the helper below in place of the default helper for every operation on that deployment.

```sh
compose() {
  docker compose --env-file .env.production \
    -f infrastructure/compose.production.yaml -f infrastructure/compose.zero-cost.yaml "$@"
}
```

The overlay runs one API gateway and schedules both autonomous and manually triggered deliveries at 2,750 ms. It uses a 15-second maximum wait to form six-delivery commentary batches and one worker slot for editorial jobs. In the local 13H-A candidate, chat, Ask, commentary and summaries share rolling Groq Free request and token caps with independent allocations. Use `AI_PROVIDER=groq` with the previously verified Free plan model `openai/gpt-oss-20b` only after checking the organization and remaining quota. Leaving the provider unconfigured keeps scoring and replay available, and chat moderation fails closed. The Free worker keeps historical fallback outside its runnable queue and archives new fallback results with their factual source label.

The submitted Azure instance uses its existing Azure DNS label and Standard static IP. Preserve both, along with Caddy data and the Redis AOF volume. For the local 13H-A candidate, use the post-approval rollout to verify account-specific caps and provision the key privately before enabling provider requests. Track service expiry and credit runway separately from public HTTP/WSS health. [Free AI rollout](OPERATIONS.md#prompt-13h-a-free-ai-rollout-after-approval) · [Acceptance checklist](OPERATIONS.md#prompt-13g-a-public-acceptance-plan).

## Prepare the host and DNS

1. Publish the reviewed release commit to the existing public GitHub repository. Provision the approved Ubuntu 24.04 VPS with an SSH key, and connect as a deployment user authorized to run Docker.
2. Install Docker Engine and the Compose plugin from Docker’s official Ubuntu repository. Verify `docker version` and `docker compose version`. The Compose file uses `up --wait`. [Ubuntu Docker installation](https://docs.docker.com/engine/install/ubuntu/).
3. Point an `A` record for the chosen hostname at the VPS. Add an `AAAA` record only if IPv6 reaches this VPS. Allow inbound TCP 80 and 443 and restrict SSH to the operator’s network. Let Caddy reach public certificate authorities. Caddy issues and renews certificates, and redirects HTTP to the configured HTTPS origin. [Caddy HTTPS](https://caddyserver.com/docs/automatic-https).

On the host, check out the approved release and create the private file on the first deployment. Use the hostname selected above, with no path, for `PUBLIC_HOST` and its exact HTTPS origin for `PUBLIC_ORIGIN`.

```sh
git clone https://github.com/GururajVA/krikbuzz-live.git
cd krikbuzz-live
test -e .env.production || (
  umask 077
  cp infrastructure/production.env.example .env.production
  for key in POSTGRES_PASSWORD APP_DATABASE_PASSWORD REDIS_PASSWORD JWT_SECRET; do
    sed -i "s/^${key}=.*/${key}=$(openssl rand -hex 32)/" .env.production
  done
)
chmod 600 .env.production
${EDITOR:-vi} .env.production
```

Set `ACME_EMAIL`, `IMAGE_TAG` to the release commit or release tag, and `AI_PROVIDER` and its matching key. A healthy scoreboard remains available without AI, while chat fails closed and commentary is labeled as factual fallback. Treat credentialed AI as a public acceptance gate. Use the optional VAPID pair for wicket alerts. The [environment template](../infrastructure/production.env.example) documents quotas and settings. Use distinct URL-safe random values for the database and Redis passwords. The JWT secret must be identical across API replicas. Keep the file out of Git and off the frontend build.

| Variables | Consumers and scope |
| --- | --- |
| `PUBLIC_HOST`, `PUBLIC_ORIGIN`, `ACME_EMAIL`, `HTTP_PORT`, `HTTPS_PORT`, `BIND_ADDRESS` | Caddy public listener, certificate contact and exact API browser origin. Leave ports at 80/443 on the public host. The web derives WSS from the current HTTPS page. |
| `APP_DATABASE_PASSWORD`, `POSTGRES_PASSWORD`, `DATABASE_NAME`, `REDIS_PASSWORD` | Private data services. PostgreSQL creates the non-superuser `krikbuzz` database owner once on a new volume. `POSTGRES_PASSWORD` is reserved for the bootstrap role and backups. Migrations and application roles use `APP_DATABASE_PASSWORD`. Changing the env file alone does not rotate an existing database role. |
| `APPLICATION_SUBNET`, `PROXY_ADDRESS` | Private Compose bridge and Caddy’s fixed IP trusted by Express for forwarded client information. Change both if the default address range conflicts with the host. Place Caddy directly on the public edge. |
| `JWT_SECRET`, `IMAGE_TAG`, `LOG_LEVEL` | Shared production token signing secret, image revision and process log level. A JWT secret rotation expires prior sessions. |
| `AI_PROVIDER`, `GEMINI_*`, `GROQ_*`, `AI_*`, `CHAT_MODERATION_*` | Provider and model settings go to the API, worker and on-demand provider check. The API and worker also receive the budgets for their respective workloads. Use a model with structured output and review shared provider quotas and costs. |
| `VAPID_SUBJECT`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | Optional API and worker configuration for authenticating encrypted Web Push. Preserve the pair across deploys. |

## Boot and qualify the release

Use this helper from the repository root for the remaining commands. `db-init` applies all pending migrations and seeds the durable `demo` fixture once. Databases, Redis and Caddy hold state in named volumes. Only the Caddy ports are published.

```sh
compose() { docker compose --env-file .env.production -f infrastructure/compose.production.yaml "$@"; }
compose config --quiet
compose build api web db-init
compose up -d --no-build --wait --wait-timeout 150
compose ps --all
```

Both replicas use the same signing secret and data services. Caddy distributes `/api/*` and `/ws` over the replicas and loads Next.js for all other pages. Active score readiness checks PostgreSQL. Full `/api/readiness` checks both data services. The split keeps public scores and replay routable while Redis is recovering. Docker health and restart policies supervise the services. The simulator uses PostgreSQL only and starts independently of browser traffic. Check durable progress directly without opening the website.

```sh
compose exec -T postgres psql -U krikbuzz -d krikbuzz -Atc \
  "SELECT current_event_seq FROM matches WHERE public_id = 'demo';"
sleep 6
compose exec -T postgres psql -U krikbuzz -d krikbuzz -Atc \
  "SELECT current_event_seq FROM matches WHERE public_id = 'demo';"
```

Use the configured database name in these operations if it differs from `krikbuzz`. The sequence should advance on its own. The separate simulator health check detects a stalled score cursor. Docker reports unhealthy status while restart policies apply when a process exits. Configure an external alert for unhealthy readiness, stalled sequence, queue age, disk headroom, certificate renewal and provider budget.

### Provision an administrator and run public checks

In Bash, enter private admin values without putting them in command history. The administrative command is idempotent for the same admin email and rejects converting a fan account.

```bash
read -rp 'Admin email: ' ADMIN_EMAIL
read -rp 'Admin display name: ' ADMIN_NAME
read -rsp 'Admin password: ' ADMIN_PASSWORD; printf '\n'
export ADMIN_EMAIL ADMIN_NAME ADMIN_PASSWORD
compose run --rm --no-deps -e ADMIN_EMAIL -e ADMIN_NAME -e ADMIN_PASSWORD db-init pnpm auth:admin
export VERIFY_ADMIN_EMAIL="$ADMIN_EMAIL" VERIFY_ADMIN_PASSWORD="$ADMIN_PASSWORD"
compose run --rm --no-deps -e VERIFY_ADMIN_EMAIL -e VERIFY_ADMIN_PASSWORD verify \
  pnpm verify:release --smoke
unset ADMIN_EMAIL ADMIN_NAME ADMIN_PASSWORD VERIFY_ADMIN_EMAIL VERIFY_ADMIN_PASSWORD
```

The smoke uses the actual HTTPS/WSS origin and checks health, replay, auth, predictions, standings, Ask, approved chat and admin authorization. It creates a named release-check fan and one visible benign message. It does not print either account’s token or password. For an isolated rehearsal only, `--expect-chat-unavailable` proves the unconfigured provider path fails closed.

Run the provider check with the selected provider key in the private host environment file. The container receives only provider settings and uses synthetic match facts to verify commentary, innings highlights and question intent. Require exit code `0` for the live provider gate. Exit code `2` means the provider is unconfigured. Then confirm that commentary and innings highlights produced by the deployed worker appear for real deliveries and completed innings.

```sh
compose run --rm --no-deps provider-check
```

Run the public 50-client test on the same Linux host as the production PostgreSQL service. The verifier uses the public hostname. The timestamps come from the database clock before commit, conservatively measured through the public TLS proxy using the same host clock plus a 20 ms margin. A host-local run verifies the deployed ingress path. Verify reachability separately from outside the host’s network. The load option is read-only.

```sh
compose run --rm --no-deps verify \
  pnpm verify:release --same-host-load --clients 50 --balls 120
```

Capture the JSON receipt counts, p50/p95/p99, and maximum. All 6,000 pairs must arrive with no misses, duplicates, reordering or late messages, and each conservative latency must be below 1,000 ms. Check recovery separately with the same test’s replay step. Record the real URL, revision, host size, dates, and actual results. [Measurement design](REALTIME.md#acceptance-verification).

### Updates and rollback

Before updating, save a tested database dump and record the currently running image tag. Set `IMAGE_TAG` to the next revision, rebuild and run the boot commands again. Compose recreates changed images while keeping the data and Caddy certificate volumes. Back up before migrations. Roll back an application image only if the current database schema is compatible with that revision. Otherwise restore the selected backup to an isolated database and follow the cutover procedure below. Retain the old tag until verification completes. `docker compose down -v` removes durable state and certificates and belongs only to explicitly disposable rehearsals.

## Backup and recovery

The submitted Azure VM uses the versioned nightly systemd timer and a separate rotation directory. The deployed schedule, private off-host checkpoint and recovery evidence are in the [operational checkpoint](OPERATIONS.md#prompt-14b-operational-checkpoint). Use the manual command below for explicit pre-release or pre-migration archives outside the rotation directory.

Run the nightly backup on the host. The script writes a PostgreSQL custom dump and SHA-256 checksum with restricted file permissions. Copy the pair to encrypted storage outside this VPS and set retention and failure alerts through the evaluation period. Keep the environment file, recovery credentials and any VAPID identity in the host’s secret backup separately. A named volume on the same VPS protects releases and restarts. Host loss requires the off-host copy.

```sh
sh infrastructure/production/backup.sh /var/backups/krikbuzz
```

On a separate host that uses cron instead of the installed systemd timer, schedule with the deployment user’s `crontab -e` using absolute paths. Create the destination with access limited to that account. Redirect output to your private monitoring or logging system.

```cron
15 2 * * * KRIKBUZZ_ENV_FILE=/srv/krikbuzz-live/.env.production /bin/sh /srv/krikbuzz-live/infrastructure/production/backup.sh /var/backups/krikbuzz
```

### Restore drill

Restore into a newly named database in the rehearsal environment. Use the unmodified filename from the backup command. Verify the checksum before using the data.

```sh
cd /var/backups/krikbuzz
sha256sum -c krikbuzz-YYYYMMDDTHHMMSSZ.dump.sha256
cd /srv/krikbuzz-live
DUMP=/var/backups/krikbuzz/krikbuzz-YYYYMMDDTHHMMSSZ.dump
compose exec -T postgres createdb -U postgres -O krikbuzz krikbuzz_restore
compose exec -T postgres pg_restore -U postgres --role=krikbuzz \
  --no-owner --no-privileges --single-transaction --exit-on-error -d krikbuzz_restore < "$DUMP"
compose exec -T postgres psql -U krikbuzz -d krikbuzz_restore -c \
  "SELECT m.public_id,m.current_event_seq,max(d.seq) AS stored_head FROM matches m LEFT JOIN deliveries d ON d.match_id=m.id WHERE m.public_id='demo' GROUP BY m.id;"
```

Check that the restored head agrees with the backup manifest and inspect representative user, standings, delivery and job records. Compare the restored sequence and history with the last known public high-water mark. If the restored prefix is incomplete, keep the affected public stream closed and recover missing WAL or events before reopening it under `demo`. Never resume an older head on the same public stream. For an authorized recovery with the full prefix, stop `proxy api api-replica simulator relay worker` before cutover and preserve the failed database. In `.env.production` set `DATABASE_NAME` to the verified restored database name, then run `compose up -d --force-recreate --no-build --wait --wait-timeout 150`. Verify replay, simulation and protected access again. The backup interval and restore speed determine the recovery gap. [Sequence-safe recovery](OPERATIONS.md#backups-and-sequence-safe-recovery).

### Queue recovery

- Restart the simulator and relay to resume from PostgreSQL. A pending outbox event can be reclaimed after its lease and the gateway can reconcile missing Redis notifications using the database head. Prediction settlements and worker tasks use durable identities, so a restart does not add points twice.
- Restart the AI worker to resume commentary, summary and push work. Task leases, retries and cursor-based replay handle mid-flight interruption. Some old wicket notices expire by design. Provider or Redis failures degrade chat and generated results before they affect scoring.
- Redis AOF persists queue and coordination state across orderly replacement. The authoritative score, prediction, intelligence and push facts live in PostgreSQL. When restoring an older PostgreSQL copy, coordinate Redis recovery and retain the old data for diagnosis. Check backlog and lock ages before starting workers. Do not flush live Redis or delete volumes as a recovery shortcut.

Use `compose logs --tail 100 proxy api api-replica simulator worker relay`. The applications write structured logs and Docker rotates the local JSON logs. [Known limitations](KNOWN_LIMITATIONS.md).
