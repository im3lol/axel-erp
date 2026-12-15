# SQLite → PostgreSQL

The tools profile mounts the legacy volume read-only and requires an empty target (no business rows/users).

1. Trial import into a separate database while the old system stays online.
2. `VACUUM INTO` makes a consistent source snapshot; `integrity_check` verifies it.
3. Original AES master key is copied, refusing a different existing destination key.
4. Twelve tables migrate in one transaction, preserving IDs, JSON, timestamps, password hashes, sessions, checkpoints and encrypted settings.
5. Read-back counts and canonical SHA-256 must match every table or the transaction rolls back. Running legacy sync runs are explicitly marked interrupted.
6. Account/workspace provenance and memberships are populated, sequences advanced, and a manifest recorded in `legacy_imports`.
7. Every encrypted setting is decrypted for verification without printing values.
8. Stop the legacy app at cutover; import into empty production, reconcile derived rows and financial totals, then start the new services.

```powershell
$env:DATABASE_NAME='axel_trial'
docker compose --profile tools run --rm --no-deps import-legacy
```

After stopping legacy, reconcile against its final data:

```powershell
docker compose --profile tools run --rm --no-deps -e LEGACY_OFFLINE=1 import-legacy
docker compose --profile tools run --rm --no-deps import-legacy node tools/migration/reconcile.cjs
```

`LEGACY_OFFLINE=1` copies the stopped database and any WAL into a writable temporary directory before snapshotting. This supports a read-only legacy mount after SQLite removes its SHM file on shutdown. Use this flag only after stopping the legacy app. Reconciliation also requires a stopped source.

The original SQLite volume is retained. No volume deletion is part of migration. `node:sqlite` exists only in migration/reconciliation tools and archived legacy code; production storage uses PostgreSQL.
