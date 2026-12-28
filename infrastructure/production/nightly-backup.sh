#!/bin/sh
set -eu
umask 077
export LC_ALL=C

root=${1:?Specify the application checkout}
output=${2:?Specify a dedicated nightly backup directory}
env_file=${KRIKBUZZ_ENV_FILE:-"$root/.env.production"}
staging="$output/.staging"
keep=7
minimum_free_kib=2097152

mkdir -p -- "$output"
test ! -L "$output"
test "$(stat -c '%a' -- "$output")" = 700
exec 9>"$output/.lock"
flock -n 9 || { echo 'Another backup is running.' >&2; exit 1; }

clear_staging() {
  test ! -L "$staging" || return 1
  if [ -d "$staging" ]; then
    rm -f -- "$staging"/krikbuzz-????????T??????Z.dump \
      "$staging"/krikbuzz-????????T??????Z.dump.sha256 \
      "$staging"/.krikbuzz-????????T??????Z.???????? "$staging/manifest.txt"
    rmdir -- "$staging"
  fi
}

clear_staging
free_kib=$(df -Pk -- "$output" | awk 'END {print $4}')
if [ "$free_kib" -lt "$minimum_free_kib" ]; then
  echo 'Backup skipped because the filesystem has less than 2 GiB available.' >&2
  exit 1
fi
mkdir -- "$staging"
trap clear_staging EXIT
trap 'exit 1' HUP INT TERM

compose() {
  docker compose --env-file "$env_file" -f "$root/infrastructure/compose.production.yaml" "$@"
}

# A commit observed before pg_dump is a lower bound for the archive's snapshot.
head=$(compose exec -T postgres sh -ec '
  export PGPASSWORD="$POSTGRES_PASSWORD"
  export PGOPTIONS="-c statement_timeout=5000 -c default_transaction_read_only=on"
  exec psql -X -h 127.0.0.1 -U postgres -d "$POSTGRES_DB" -Atv ON_ERROR_STOP=1 -c "$1"
' sh "SELECT current_event_seq FROM matches WHERE public_id = 'demo'")
case "$head" in
  ''|*[!0-9]*) echo 'Could not read the demo high-water mark.' >&2; exit 1 ;;
esac

dump=$(KRIKBUZZ_ENV_FILE="$env_file" sh "$root/infrastructure/production/backup.sh" "$staging")
name=${dump##*/}
(cd -- "$staging" && sha256sum --check --status "$name.sha256")
compose exec -T postgres pg_restore --exit-on-error --file=/dev/null <"$dump"
printf 'minimum_demo_sequence=%s\n' "$head" >"$staging/manifest.txt"

published="$output/${name%.dump}"
test ! -e "$published"
mv -T -- "$staging" "$published"
printf 'Verified archive %s at or beyond demo sequence %s.\n' "$name" "$head"

# Job directories are separate from manual backups and only complete jobs are published here.
directories=$(find "$output" -mindepth 1 -maxdepth 1 -type d -printf '%f\n' | sort -r)
count=0
printf '%s\n' "$directories" | while IFS= read -r directory; do
  case "$directory" in
    krikbuzz-[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]T[0-9][0-9][0-9][0-9][0-9][0-9]Z) ;;
    *) continue ;;
  esac
  job="$output/$directory"
  [ -f "$job/manifest.txt" ] && [ -f "$job/$directory.dump" ] &&
    [ -f "$job/$directory.dump.sha256" ] || continue
  count=$((count + 1))
  if [ "$count" -gt "$keep" ]; then
    rm -- "$job/$directory.dump" "$job/$directory.dump.sha256" "$job/manifest.txt"
    rmdir -- "$job"
  fi
done
