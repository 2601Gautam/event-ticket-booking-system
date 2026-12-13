#!/bin/sh
set -eu
for migration in /migrations/*/migration.sql; do
  psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -f "$migration"
done
psql -v ON_ERROR_STOP=1 -v pass="$LOCAL_API_PASSWORD" -U "$POSTGRES_USER" -d "$POSTGRES_DB" <<'SQL'
CREATE ROLE ticket_runtime LOGIN PASSWORD :'pass';
GRANT USAGE ON SCHEMA public TO ticket_runtime;
GRANT SELECT, INSERT(id,email,password_hash) ON users TO ticket_runtime;
GRANT SELECT, INSERT, UPDATE ON events, bookings TO ticket_runtime;
ALTER ROLE ticket_runtime SET lock_timeout='2s';
ALTER ROLE ticket_runtime SET statement_timeout='5s';
ALTER ROLE ticket_runtime SET idle_in_transaction_session_timeout='10s';
SQL
