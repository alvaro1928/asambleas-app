#!/usr/bin/env bash
# Uso: PGHOST=... PGUSER=postgres supabase/tests/ejecutar.sh   (Postgres 15+ LOCAL; crea y borra la base asambleas_test)
set -euo pipefail
cd "$(dirname "$0")/.."
DB=asambleas_test
psql -Xq -d postgres -c "DROP DATABASE IF EXISTS $DB" -c "CREATE DATABASE $DB" -c "ALTER DATABASE $DB SET search_path = public, extensions"
export PGOPTIONS="-c client_min_messages=warning"
run() { psql -Xq -v ON_ERROR_STOP=1 -d "$DB" -f "$1" > /dev/null; }
run tests/00_entorno.sql
run schema/restore/public-schema.sql
run tests/01_datos.sql
for f in migrations/*.sql; do run "$f"; run "$f"; done   # dos veces: deben ser repetibles
psql -Xq -v ON_ERROR_STOP=1 -d "$DB" -f tests/02_pruebas.sql
psql -Xq -d postgres -c "DROP DATABASE $DB"
