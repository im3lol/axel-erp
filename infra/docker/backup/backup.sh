#!/bin/sh
set -eu
export PGPASSWORD="$(cat /run/secrets/postgres_password)"
umask 077
mkdir -p /backups
psql -v ON_ERROR_STOP=1 -c "UPDATE jobs SET status='interrupted',finished_at=now(),error='Backup service restarted' WHERE type='backup' AND status='running'" >/dev/null
while true; do
 job=$(psql -qAt -v ON_ERROR_STOP=1 -c "UPDATE jobs SET status='running',started_at=now() WHERE id=(SELECT id FROM jobs WHERE type='backup' AND status='queued' ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING id" | head -1)
 if [ -n "$job" ]; then
  folder="/backups/$(date -u +%Y%m%dT%H%M%SZ)-$job"
  mkdir "$folder"
  if pg_dump -Fc -f "$folder/database.dump" && cp -a /keys "$folder/keys" && pg_restore --list "$folder/database.dump" > "$folder/manifest.txt"; then
   psql -v ON_ERROR_STOP=1 -c "UPDATE jobs SET status='completed',finished_at=now() WHERE id=$job" >/dev/null
   find /backups -mindepth 1 -maxdepth 1 -type d -mtime +"${BACKUP_RETENTION:-14}" -exec rm -rf {} +
  else
   psql -c "UPDATE jobs SET status='failed',finished_at=now(),error='Backup failed; inspect backup service logs' WHERE id=$job" >/dev/null
  fi
 fi
 sleep 20
done
