#!/bin/sh
set -eu
umask 077
scratch=$(mktemp -d)
trap 'pg_ctl -D "$scratch/pgdata" -m immediate stop >/dev/null 2>&1 || true' EXIT
mkdir "$scratch/bin" "$scratch/archive" "$scratch/archive/nightly"
cat >"$scratch/bin/docker" <<'SH'
#!/bin/sh
set -eu
test "$1" = compose
shift
while [ "$1" != exec ]; do shift 2; done
shift
test "$1" = -T
test "$2" = postgres
shift 2
if [ "${FAIL_RESTORE_READ:-}" = yes ] && [ "$1" = pg_restore ] && [ "$2" = --exit-on-error ]; then
  exit 35
fi
exec "$@"
SH
chmod 0700 "$scratch/bin/docker"
export PATH="$scratch/bin:$PATH" POSTGRES_DB=postgres POSTGRES_PASSWORD='isolated-fixture-only'
initdb -D "$scratch/pgdata" --auth=trust >/dev/null
pg_ctl -D "$scratch/pgdata" -o "-h 127.0.0.1 -k $scratch" -w start >/dev/null
psql -h 127.0.0.1 -v ON_ERROR_STOP=1 -q -c "CREATE TABLE matches(public_id text, current_event_seq bigint); INSERT INTO matches VALUES ('demo', 407);"

touch "$scratch/archive/manual.verified.dump"
for day in 01 02 03 04 05 06 07 08; do
  archive="krikbuzz-202601${day}T021500Z"
  job="$scratch/archive/nightly/$archive"
  mkdir -- "$job"
  printf 'previous scheduled fixture\n' >"$job/$archive.dump"
  (cd -- "$job" && sha256sum "$archive.dump" >"$archive.dump.sha256")
  printf 'minimum_demo_sequence=400\n' >"$job/manifest.txt"
done

runner=/repo/infrastructure/production/nightly-backup.sh
if FAIL_RESTORE_READ=yes sh "$runner" /repo "$scratch/archive/nightly"; then
  echo 'A failed archive read was unexpectedly certified.' >&2
  exit 1
fi
test "$(find "$scratch/archive/nightly" -mindepth 1 -maxdepth 1 -type d | wc -l)" = 8
test ! -e "$scratch/archive/nightly/.staging"

sh "$runner" /repo "$scratch/archive/nightly"
test "$(find "$scratch/archive/nightly" -mindepth 1 -maxdepth 1 -type d | wc -l)" = 7
test ! -e "$scratch/archive/nightly/krikbuzz-20260101T021500Z"
test ! -e "$scratch/archive/nightly/krikbuzz-20260102T021500Z"
test -f "$scratch/archive/manual.verified.dump"
newest=$(find "$scratch/archive/nightly" -mindepth 1 -maxdepth 1 -type d -name 'krikbuzz-*' | sort | tail -n1)
test "$(stat -c %a "$newest")" = 700
test "$(stat -c %a "$newest/${newest##*/}.dump")" = 600
test "$(cat "$newest/manifest.txt")" = minimum_demo_sequence=407
(cd -- "$newest" && sha256sum -c "${newest##*/}.dump.sha256")
printf 'Retention, non-destructive failure, configured permissions and checksum passed with a real PostgreSQL fixture.\n'

exec 8>"$scratch/archive/nightly/.lock"
flock -n 8
if sh "$runner" /repo "$scratch/archive/nightly"; then
  echo 'Backup failed to reject an overlapping run.' >&2
  exit 1
fi
echo 'Overlapping backup rejected.'
