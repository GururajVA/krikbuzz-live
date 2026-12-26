#!/bin/sh
set -eu

root=$(CDPATH='' cd -- "$(dirname -- "$0")/../.." && pwd)
env_file=${KRIKBUZZ_ENV_FILE:-"$root/.env.production"}
origin=${1:?Usage: observe.sh https://public-host}
case "$origin" in
  https://*) ;;
  *) printf '%s\n' 'Expected an HTTPS origin.' >&2; exit 2 ;;
esac
origin=${origin%/}

compose() {
  timeout 20s docker compose --env-file "$env_file" -f "$root/infrastructure/compose.production.yaml" "$@"
}

status=0
for route in health score-readiness readiness; do
  code=$(curl --max-time 5 --silent --show-error --output /dev/null --write-out '%{http_code}' "$origin/api/$route") || status=1
  printf '{"check":"%s","http_status":"%s"}\n' "$route" "$code"
  [ "$code" = 200 ] || status=1
done

compose ps --all --format json || status=1
compose stats --no-stream --format json || status=1
if sample=$(compose exec -T postgres sh -ec '
  export PGPASSWORD="$POSTGRES_PASSWORD" PGOPTIONS="-c statement_timeout=5000"
  exec psql -XqAt -v ON_ERROR_STOP=1 --host=127.0.0.1 --username=postgres --dbname="$POSTGRES_DB"
' <<'SQL'
SELECT json_build_object(
  'check', 'postgres', 'database_bytes', pg_database_size(current_database()),
  'connections', (SELECT numbackends FROM pg_stat_database WHERE datname = current_database()),
  'demo_head', current_event_seq,
  'next_delivery_delay_seconds', round(extract(epoch FROM (now() - next_delivery_at)), 2),
  'simulator_fresh', current_event_seq > 0 AND next_delivery_at >= now() - interval '15 seconds'
) FROM matches WHERE public_id = 'demo';
SQL
); then
  printf '%s\n' "$sample"
  case "$sample" in *'"simulator_fresh" : true'*) ;; *) status=1 ;; esac
else
  status=1
fi

compose exec -T redis sh -ec '
  export REDISCLI_AUTH="$REDIS_PASSWORD"
  [ "$(redis-cli ping)" = PONG ]
  redis-cli info memory | grep -E "^(used_memory|used_memory_peak):"
' || status=1
exit "$status"
