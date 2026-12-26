#!/bin/sh
set -eu
umask 077

root=$(CDPATH='' cd -- "$(dirname -- "$0")/../.." && pwd)
env_file=${KRIKBUZZ_ENV_FILE:-"$root/.env.production"}
output=${1:-"$root/backups"}
mkdir -p -- "$output"
stamp=$(date -u +%Y%m%dT%H%M%SZ)
temporary=$(mktemp "$output/.krikbuzz-$stamp.XXXXXXXX")
destination="$output/krikbuzz-$stamp.dump"
trap 'rm -f -- "$temporary"' EXIT
trap 'exit 1' HUP INT TERM

compose() {
  docker compose --env-file "$env_file" -f "$root/infrastructure/compose.production.yaml" "$@"
}

compose exec -T postgres sh -ec '
  export PGPASSWORD="$POSTGRES_PASSWORD"
  exec pg_dump --host=127.0.0.1 --username=postgres --format=custom --no-owner --no-acl "$POSTGRES_DB"
' >"$temporary"
compose exec -T postgres pg_restore --list <"$temporary" >/dev/null
ln -- "$temporary" "$destination"
(cd -- "$output" && sha256sum "${destination##*/}" >"${destination##*/}.sha256")
printf '%s\n' "$destination"
