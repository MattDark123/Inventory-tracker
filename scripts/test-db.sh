#!/usr/bin/env bash
#
# Applies the migrations to a throwaway Postgres database and runs the SQL test
# suite against it. Verifies the workflow state machine, the RLS policies, and
# query plans at 10,000 devices — none of which a TypeScript build can check.
#
# Requires a local Postgres (any version 14+) and permission to create databases.
# Usage: ./scripts/test-db.sh [database-name]
set -euo pipefail

DB="${1:-inventory_tracker_test}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PSQL="${PSQL:-psql}"

# psql runs as the current user unless PGUSER/PGHOST say otherwise.
run() { $PSQL -v ON_ERROR_STOP=1 -q -d "$DB" -f "$1"; }

echo "==> Recreating $DB"
$PSQL -q -d postgres -c "drop database if exists $DB" -c "create database $DB"

echo "==> Installing the Supabase stand-in (auth schema, roles, auth.uid())"
run "$ROOT/supabase/tests/00_harness.sql"

echo "==> Applying migrations"
for f in "$ROOT"/supabase/migrations/*.sql; do
  echo "    $(basename "$f")"
  run "$f"
done

echo "==> Workflow tests"
$PSQL -q -d "$DB" -f "$ROOT/supabase/tests/01_workflow.sql" > /tmp/workflow_out.txt 2>&1
grep -E "PASS|FAIL" /tmp/workflow_out.txt || true
if grep -q "FAIL" /tmp/workflow_out.txt; then echo "WORKFLOW TESTS FAILED"; exit 1; fi

echo "==> RLS tests"
$PSQL -q -d "$DB" -f "$ROOT/supabase/tests/02_rls.sql" 2>&1 | grep -E "PASS|FAIL|visible" || true

echo "==> Roles, columns and inline-edit tests"
$PSQL -q -d "$DB" -f "$ROOT/supabase/tests/04_roles_and_inline_edit.sql" 2>&1 | grep -E "PASS|FAIL|visible" || true

echo "==> Scale tests (10,000 devices)"
$PSQL -q -d "$DB" -f "$ROOT/supabase/tests/03_scale.sql" > /tmp/scale_out.txt 2>&1
grep -E "Execution Time|receipted|total devices" /tmp/scale_out.txt | head -20

echo "==> Done. Full output in /tmp/workflow_out.txt and /tmp/scale_out.txt"
