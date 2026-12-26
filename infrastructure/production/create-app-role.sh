#!/bin/sh
set -eu

psql --set=ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<'SQL'
\getenv app_password APP_DATABASE_PASSWORD
\getenv app_database POSTGRES_DB
CREATE ROLE krikbuzz LOGIN PASSWORD :'app_password';
ALTER DATABASE :"app_database" OWNER TO krikbuzz;
SQL
