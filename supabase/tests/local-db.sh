#!/usr/bin/env bash
# Postgres y PostgREST locales y desechables para las pruebas de base de datos. Datos siempre ficticios.
#   supabase/tests/local-db.sh start | stop | psql [argumentos]
# Necesita Postgres 16 o posterior y el binario de PostgREST (POSTGREST_BIN o en el PATH).
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
work="${LOCAL_DB_DIR:-/tmp/telegram-assistant-local-db}"
bin="${PG_BIN:-$(dirname "$(ls /usr/lib/postgresql/*/bin/initdb | tail -1)")}"
db_port=54329 rest_port=54330
# initdb se niega a funcionar como root.
as_postgres() { if [ "$(id -u)" = 0 ]; then runuser -u postgres -- "$@"; else "$@"; fi; }
run_sql() { "$bin/psql" -h "$work" -p "$db_port" -U postgres -d postgres -v ON_ERROR_STOP=1 -q "$@"; }

stop() {
  [ -f "$work/postgrest.pid" ] && kill "$(cat "$work/postgrest.pid")" 2>/dev/null || true
  [ -d "$work/data" ] && as_postgres "$bin/pg_ctl" -D "$work/data" -m immediate stop >/dev/null 2>&1 || true
  rm -rf "$work"
}

start() {
  stop
  mkdir -p "$work" && chmod 777 "$work"
  as_postgres "$bin/initdb" -D "$work/data" -U postgres -A trust --locale=C.UTF-8 >/dev/null
  as_postgres "$bin/pg_ctl" -D "$work/data" -l "$work/postgres.log" -w \
    -o "-p $db_port -k $work -c listen_addresses=127.0.0.1 -c fsync=off" start >/dev/null
  run_sql -f "$here/stubs.sql"
  for migration in "$here"/../migrations/*.sql; do
    # STOP_BEFORE=<prefijo> deja la base como estaba antes de esa migración, para probar la actualización con datos.
    if [ -n "${STOP_BEFORE:-}" ] && [[ "$(basename "$migration")" > "$STOP_BEFORE" ]]; then break; fi
    run_sql -1 -f <(grep -v '^create extension' "$migration") || { echo "Falla $(basename "$migration")" >&2; exit 1; }
  done
  cat > "$work/postgrest.conf" <<CONF
db-uri = "postgres://authenticator@127.0.0.1:$db_port/postgres"
db-schemas = "public"
db-anon-role = "service_role"
server-host = "127.0.0.1"
server-port = $rest_port
CONF
  "${POSTGREST_BIN:-postgrest}" "$work/postgrest.conf" >"$work/postgrest.log" 2>&1 &
  echo $! > "$work/postgrest.pid"
  for _ in $(seq 50); do curl -sf --noproxy '*' "http://127.0.0.1:$rest_port/habits?limit=1" >/dev/null && break; sleep 0.1; done
  echo "Base local lista en http://127.0.0.1:$rest_port"
}

case "${1:-}" in
  start) start ;;
  stop) stop ;;
  psql) shift; run_sql "$@" ;;
  *) echo "Uso: $0 start | stop | psql" >&2; exit 2 ;;
esac
