#!/bin/bash
# The test environment for visitors (owner 2026-10-31): the same CMS and site as production, on their own hosts —
#   https://test.arthistory.piogino.ch        the site, built with VITE_API_BASE / VITE_TEST_ENV (frontend/)
#   https://admin.test.arthistory.piogino.ch  the CMS, one shared login "test"
#   https://api.test.arthistory.piogino.ch    the API
# pm2 process arthistory-test (backend/ecosystem.test.config.js, :3010) on its own PostgreSQL cluster 18/test
# (:5433, own roles and passwords — it cannot reach production's database). Secrets: ~/.config/arthistory/test.env.
#
#   scripts/test-env.sh              reset: production's data copied over (private tables emptied), the login set,
#                                    the process restarted, the site rebuilt — nightly by arthistory-test-reset.timer
#   scripts/test-env.sh --site-only  rebuild the site only (deploy.sh, after a change of the frontend)
set -euo pipefail
ROOT=/var/www/arthistory
ENV_FILE="$HOME/.config/arthistory/test.env"
SITE=/var/www/arthistory-test/site
PORT=5433

build_site() {
  cd "$ROOT/frontend"
  [ -d node_modules ] || npm ci --no-fund --no-audit >/dev/null
  rm -rf "$SITE.new"
  VITE_API_BASE=https://api.test.arthistory.piogino.ch/v1 VITE_ADMIN_BASE=https://admin.test.arthistory.piogino.ch VITE_SITE=https://test.arthistory.piogino.ch VITE_TEST_ENV=1 \
    npx vite build --logLevel warn --outDir "$SITE.new" --emptyOutDir
  rm -rf "$SITE.old"; [ -d "$SITE" ] && mv "$SITE" "$SITE.old"
  mv "$SITE.new" "$SITE"; rm -rf "$SITE.old"
  echo "  ✓ test site built ($(git -C "$ROOT" log -1 --format=%h))"
}

if [ "${1:-}" = "--site-only" ]; then build_site; exit 0; fi

# 1. production → a dump (as the nightly backup takes it: without the extensions, created here first)
DUMP=$(mktemp "${TMPDIR:-/tmp}/arthistory-test.XXXXXX.dump")
trap 'rm -f "$DUMP"' EXIT
pg_dump -h localhost -p 5432 -U arthistory_owner --exclude-extension='*' -Fc arthistory > "$DUMP"

# 2. a fresh database in the test cluster (its process stopped meanwhile: no connections)
pm2 stop arthistory-test >/dev/null 2>&1 || true
sudo -u postgres psql -p $PORT -q -v ON_ERROR_STOP=1 <<'SQL'
DROP DATABASE IF EXISTS arthistory WITH (FORCE);
CREATE DATABASE arthistory OWNER arthistory_owner;
\c arthistory
CREATE EXTENSION postgis; CREATE EXTENSION pg_trgm; CREATE EXTENSION unaccent; CREATE EXTENSION btree_gist;
CREATE EXTENSION fuzzystrmatch; CREATE EXTENSION pg_stat_statements;
SQL
sudo -u postgres pg_restore -p $PORT -d arthistory --exit-on-error < "$DUMP"

# 3. what isn't for visitors: logins and sessions, the owner's drafts and working copies, visitors' feedback, the
#    download log, editing scopes. Production's accounts stay (the history names them) but can't log in here.
sudo -u postgres psql -p $PORT -d arthistory -q -v ON_ERROR_STOP=1 <<'SQL'
TRUNCATE admin_sessions, admin_drafts, page_drafts, form_drafts, live_docs, page_downloads, feedback, editor_scopes, private_images,
  study_sets, study_set_items, study_progress, study_sessions, study_plans, study_set_members, account_log,
  study_set_events, study_set_proposals, study_set_votes,   -- a set's history and proposals (221): they reference study_sets
  study_set_links, study_set_invitations,   -- links and invitations to sets (228)
  friendships, account_blocks, chat_messages, chat_reports, set_chat_messages, set_chat_removed, set_chat_reads,   -- private (224, 225)
  set_chat_hidden, account_views, account_boards, account_board_editors, account_exhibitions, account_exhibition_editors,   -- private (226, 227, 268, 269, 270, 271)
  account_exhibition_underlays,   -- private (272)
  study_set_snapshots;   -- results' copies of sets (229): they reference study_sets (missing here, every reset failed 2026-11-06 … 13)
-- site-only accounts (220: members — visitors who signed up) are people, not editors of the content: not in the test copy
-- accounts made for the test environment (222) stay, with their password and role; deleted ones go
DELETE FROM admin_users WHERE role = 'member' AND NOT test_env;
DELETE FROM admin_users WHERE deleted_at IS NOT NULL;
UPDATE admin_users SET public_name = NULL, note = NULL WHERE NOT test_env;
UPDATE site_settings SET value = 'false' WHERE key = 'signup_open';   -- no sign-up in the test environment
-- private_images (184): the owner's reference images from their books — never in the test copy; study sets, their
-- progress (218) and results (219): an account's own, never in the test copy either (shared ones included)
UPDATE admin_users SET password_hash = '!locked' WHERE NOT test_env;
-- the owner's unpublished work (owner 2026-10-31: "mein Unveröffentlichtes … soll nicht in das CMS der
-- Testumgebung"): changelog days, roadmap items, pages, start views not published (their parts go along), sources
-- waiting for a working copy's Publish — and what the history still holds of rows that are gone (also "Recently
-- deleted"); entries have no unpublished state of their own (their working copies, live_docs, are emptied above)
DELETE FROM changelog_entries WHERE NOT published;
DELETE FROM roadmap_items WHERE NOT published;
DELETE FROM pages WHERE NOT published;
DELETE FROM featured_views WHERE NOT published;
DELETE FROM citations WHERE pending IS NOT NULL;
DELETE FROM audit_log a WHERE a.table_name IN ('changelog_entries', 'changelog_items', 'roadmap_items', 'pages', 'featured_views')
  AND NOT EXISTS (SELECT 1 FROM changelog_entries x WHERE a.table_name = 'changelog_entries' AND x.id = a.row_id)
  AND NOT EXISTS (SELECT 1 FROM changelog_items x WHERE a.table_name = 'changelog_items' AND x.id = a.row_id)
  AND NOT EXISTS (SELECT 1 FROM roadmap_items x WHERE a.table_name = 'roadmap_items' AND x.id = a.row_id)
  AND NOT EXISTS (SELECT 1 FROM pages x WHERE a.table_name = 'pages' AND x.id = a.row_id)
  AND NOT EXISTS (SELECT 1 FROM featured_views x WHERE a.table_name = 'featured_views' AND x.id = a.row_id);
SQL

# 4. the shared login, then the process and the site
cd "$ROOT/backend"
grep '^TEST_LOGIN_PASSWORD=' "$ENV_FILE" | cut -d= -f2- | ENV_FILE="$ENV_FILE" DB_PORT=$PORT node scripts/admin-user.js test --role editor >/dev/null
pm2 startOrReload ecosystem.test.config.js --update-env >/dev/null
pm2 save >/dev/null
build_site
echo "  ✓ test environment reset to production ($(date -u +%FT%TZ))"
