# Operations

All commands run from `D:\Axel ERP`.

```powershell
docker compose up -d --build --wait
docker compose ps
docker compose logs --tail 100 api worker backup
docker compose exec db psql -U axel -d axel
```

Services: `db`, one-shot `migrate`, `api`, `worker`, `web`, `backup`, and optional `tunnel`. Only web publishes a host port. The current installation enables company LAN access on port 3000; see [LAN configuration](lan-access.md). Volumes: `axel-erp_postgres_data` (database), `axel-erp_app_keys` (master key), `axel-erp_postgres_backups` (dumps and keys). The password is a Compose secret from `storage/secrets/postgres_password`; do not commit or print it. Never run `down -v` on production.

## Development

```powershell
docker compose -f compose.yaml -f compose.dev.yaml up -d
docker compose -f compose.yaml -f compose.dev.yaml watch
```

API/worker use Node watch with source mounts. Frontend edits rebuild web. Dependency changes need image rebuilds. Use a separate development database/port via environment variables; production data is not a test fixture.

## Backups

Owner panel → integrations → create backup. Backup directories contain `database.dump` (custom pg_dump), `keys/settings.key` and a restore listing. The worker schedules daily backups; retention defaults to 14 days. A completed job confirms dump and key copy succeeded. Keep an offline copy of backups and the password file.

```powershell
docker compose exec backup ls -la /backups
docker compose exec backup pg_restore --list /backups/BACKUP_NAME/database.dump
```

Restore into a **new empty database** first. Use `pg_restore --no-owner --exit-on-error` with the backup service's password secret and restore the matching `keys/settings.key` to the keys volume. Verify counts, settings decryption, authentication and financial totals before changing `DATABASE_NAME`. Stop API/worker while switching production and keep the prior database. Never combine a dump with an unrelated master key.

## Public access

`compose.share.yaml` runs Cloudflare as the `tunnel` service inside the same `axel-erp` project and default network, pointing to `http://web:3001`. Port 3001 is internal to Docker (never published) and is the only place nginx trusts `CF-Connecting-IP`; it tags requests `X-Axel-Edge: public`. The published LAN port 3000 uses the socket address and overwrites any client-sent `X-Axel-*` headers.

Sign-in throttling (in API memory, reset on restart): 5 failures per address+name and 20 per address within 15 minutes block that address for 15 minutes; 30 internet failures for one name within an hour block that name **on the tunnel only**, so LAN sign-in keeps working. Registration allows 5 attempts per address per hour and at most 20 accounts awaiting approval. Unauthenticated endpoints accept bodies up to 64 KB (event ingest 2 MB).

```powershell
docker compose -f compose.yaml -f compose.share.yaml up -d --wait
```

This installation's ignored `.env` sets `COMPOSE_FILE=compose.yaml;compose.share.yaml` (Windows separator), so ordinary `docker compose up` includes sharing. The Quick Tunnel hostname lasts while its tunnel container runs; restarting that container can change the random URL. Find the current URL with `docker compose logs tunnel`. A stable hostname needs a named tunnel/domain. Public access still requires sign-in. Legacy application/tunnel containers have been removed; the legacy data volume remains intact.

## Tests

Real PostgreSQL scope/auth/rollback tests, domain tests and mock Amazon tests (pagination, checkpoints, 429/503 retry, polling) use fresh, isolated `axel_test` and `axel_amazon_test` databases only:

```powershell
docker compose exec db psql -U axel -d postgres -c 'CREATE DATABASE axel_test'
docker compose exec db psql -U axel -d postgres -c 'CREATE DATABASE axel_amazon_test'
docker compose -f compose.yaml -f compose.test.yaml --profile test run --rm --no-deps test
```

Use fresh empty test databases for a repeated run. Never point a test at production.

## Rollback

Legacy volume `axel-amazon-manager_app-data` remains intact. Stop the new API/worker/web/backup/tunnel, then use `docker compose -f legacy/sqlite-v1/compose.yaml up -d --force-recreate app` to recreate the archived application with its retained volume and archived secrets path. For legacy public access, also supply `-f legacy/sqlite-v1/compose.share.yaml`; this creates a new random tunnel URL. PostgreSQL changes after cutover are not copied back to SQLite; reconcile/export them before rollback.
