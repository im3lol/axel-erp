#!/bin/sh
# Restore an export made by export-windows.ps1 into this installation.
#   tools/restore/restore-mac.sh /path/to/axel-export            # restore into new DB + verify, no switch
#   tools/restore/restore-mac.sh /path/to/axel-export --switch   # also install keys and point the app at it
# Follows docs/operations.md: restore into a NEW empty database first, verify, then switch DATABASE_NAME.
set -eu
SRC="${1:?usage: restore-mac.sh <export folder> [--switch]}"
SWITCH="${2:-}"
TARGET="${TARGET_DB:-axel_win}"
cd "$(dirname "$0")/../.."
SRC="$(cd "$SRC" && pwd)"
[ -f "$SRC/database.dump" ] || { echo "missing $SRC/database.dump"; exit 1; }
[ -f "$SRC/keys/settings.key" ] || { echo "missing $SRC/keys/settings.key (encrypted settings cannot be read without it)"; exit 1; }

exists=$(docker compose exec -T db psql -U axel -d postgres -Atc "select 1 from pg_database where datname='$TARGET'")
if [ "$exists" = 1 ]; then echo "database $TARGET already exists; drop it or set TARGET_DB"; exit 1; fi

echo "== restoring into $TARGET"
docker compose exec -T db createdb -U axel "$TARGET"
docker compose cp "$SRC/database.dump" db:/tmp/restore.dump
docker compose exec -T db pg_restore -U axel -d "$TARGET" --no-owner --exit-on-error /tmp/restore.dump
docker compose exec -T db rm -f /tmp/restore.dump

echo "== counts on Mac ($TARGET)"
docker compose exec -T db psql -U axel -d "$TARGET" -At -c "select 'users',count(*)::text from users union all select 'workspaces',count(*)::text from workspaces union all select 'amazon_accounts',count(*)::text from amazon_accounts union all select 'rows',count(*)::text from rows union all select 'amazon_finance_transactions',count(*)::text from amazon_finance_transactions union all select 'settings',count(*)::text from settings union all select 'last_migration',max(name) from app_migrations"
if [ -f "$SRC/counts.txt" ]; then echo "== counts on Windows"; cat "$SRC/counts.txt"; fi

[ "$SWITCH" = "--switch" ] || { printf "\n%s\n" "Verified restore only. Re-run with --switch after comparing (drop $TARGET first)."; exit 0; }

echo "== installing keys into axel-erp_app_keys (previous keys saved to the backups volume)"
docker compose stop api worker orders-worker sheets-worker web backup
img=postgres:17-bookworm
docker run --rm -v axel-erp_app_keys:/keys -v axel-erp_postgres_backups:/backups "$img" \
  sh -c 'd=/backups/pre-restore-keys-$(date -u +%Y%m%dT%H%M%SZ); mkdir -p "$d" && cp -a /keys/. "$d"/'
docker run --rm -v axel-erp_app_keys:/keys -v "$SRC/keys":/src:ro "$img" \
  sh -c 'cp -a /src/. /keys/ && chown -R 1000:1000 /keys && chmod 700 /keys && chmod 600 /keys/*'

echo "== switching DATABASE_NAME to $TARGET"
if grep -q '^DATABASE_NAME=' .env; then sed -i '' "s/^DATABASE_NAME=.*/DATABASE_NAME=$TARGET/" .env; else echo "DATABASE_NAME=$TARGET" >> .env; fi
docker compose up -d --wait
docker compose ps --format '{{.Service}} {{.Status}}'
echo "Done. Previous empty database 'axel' kept untouched."
