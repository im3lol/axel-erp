# Export AXEL data from the Windows installation for moving to another machine.
# Run from PowerShell inside the project folder (e.g. D:\Axel ERP):
#   powershell -ExecutionPolicy Bypass -File tools\restore\export-windows.ps1
# Output: Desktop\axel-export (database.dump + keys + manifest + counts). Contains secrets: move it by USB/LAN, never a public upload.
$ErrorActionPreference = 'Stop'
$name = 'mac-export'
$out = Join-Path ([Environment]::GetFolderPath('Desktop')) 'axel-export'

$script = @"
set -eu
export PGPASSWORD="`$(cat /run/secrets/postgres_password)"
d=/backups/$name
rm -rf "`$d"; mkdir -p "`$d"
pg_dump -Fc -f "`$d/database.dump"
cp -a /keys "`$d/keys"
pg_restore --list "`$d/database.dump" > "`$d/manifest.txt"
psql -At -c "select 'users',count(*)::text from users union all select 'workspaces',count(*)::text from workspaces union all select 'amazon_accounts',count(*)::text from amazon_accounts union all select 'rows',count(*)::text from rows union all select 'amazon_finance_transactions',count(*)::text from amazon_finance_transactions union all select 'settings',count(*)::text from settings union all select 'last_migration',max(name) from app_migrations" > "`$d/counts.txt"
"@
# Sent via stdin (PowerShell 5 mangles embedded quotes in native args); CRs stripped for sh.
$script | docker compose exec -T backup sh -c 'tr -d \\015 | sh'
if ($LASTEXITCODE -ne 0) { throw 'Export failed inside the backup container' }

if (Test-Path $out) { Remove-Item -Recurse -Force $out }
docker compose cp "backup:/backups/$name" $out
if ($LASTEXITCODE -ne 0) { throw 'Copy out of Docker failed' }
docker compose exec -T backup rm -rf "/backups/$name"

Write-Host "`nExported to $out"
Get-Content (Join-Path $out 'counts.txt')
Get-ChildItem -Recurse $out | Select-Object FullName, Length
