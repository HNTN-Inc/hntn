#!/usr/bin/env bash
# Applies every migration to a fresh local database and runs supabase/tests/rls.sql.
# Needs a Postgres 15+ reachable via PGHOST/PGPORT/PGUSER (no Supabase required).
set -euo pipefail
cd "$(dirname "$0")/.."
DB=sigmere_test_$$
psql -v ON_ERROR_STOP=1 -q -c "create database $DB"
trap 'psql -q -c "drop database if exists $DB" >/dev/null' EXIT
psql -v ON_ERROR_STOP=1 -q -d "$DB" -f supabase/tests/supabase-stubs.sql
for f in supabase/migrations/*.sql; do psql -v ON_ERROR_STOP=1 -q -d "$DB" -f "$f" >/dev/null; done
for t in supabase/tests/rls.sql supabase/tests/ingest.sql supabase/tests/reports.sql supabase/tests/loop.sql supabase/tests/accuracy.sql supabase/tests/integration.sql supabase/tests/filters.sql supabase/tests/journey.sql supabase/tests/customers.sql supabase/tests/bookings.sql; do psql -v ON_ERROR_STOP=1 -q -d "$DB" -f "$t"; done
