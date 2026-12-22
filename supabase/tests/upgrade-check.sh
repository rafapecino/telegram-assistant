#!/usr/bin/env bash
# Aplica las migraciones a partir de una dada sobre una base con datos ficticios y comprueba que no cambia ni se pierde
# ninguna fila. Deja la base local con todo aplicado.
#   supabase/tests/upgrade-check.sh 20261222170000
set -euo pipefail
from="${1:?Indica la primera migración nueva}"
here="$(cd "$(dirname "$0")" && pwd)"
local_db="$here/local-db.sh"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

STOP_BEFORE="$from" "$local_db" start >"$work/start.log" 2>&1 </dev/null || { cat "$work/start.log" >&2; exit 1; }
"$local_db" psql -f "$here/upgrade-data.sql"
tables="$("$local_db" psql -tA -c "select tablename from pg_tables where schemaname = 'public' order by 1")"
# Solo las columnas que ya existían: las nuevas no cuentan como cambio.
declare -A columns
for table in $tables; do
  columns[$table]="$("$local_db" psql -tA -c "select string_agg(quote_ident(column_name), ',' order by ordinal_position)
    from information_schema.columns where table_schema = 'public' and table_name = '$table'")"
done
snapshot() {
  for table in $tables; do
    echo "$table $("$local_db" psql -tA -c "select count(*) || ' ' || coalesce(md5(string_agg(t::text, '|' order by t::text)), '-')
      from (select ${columns[$table]} from public.$table) t")"
  done
}
snapshot >"$work/before"
for migration in "$here"/../migrations/*.sql; do
  [[ "$(basename "$migration")" < "$from" ]] && continue
  "$local_db" psql -1 -f "$migration"
done
snapshot >"$work/after"
diff "$work/before" "$work/after" || { echo "La actualización ha cambiado datos que ya existían." >&2; exit 1; }
echo "Actualización correcta: $(awk '$2 > 0' "$work/after" | wc -l) tablas con datos, sin cambios."
