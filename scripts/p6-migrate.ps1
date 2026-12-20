param()
$ErrorActionPreference = 'Stop'
$Utf8NoBom = New-Object System.Text.UTF8Encoding($false)
docker info *> $null 2>&1
if ($LASTEXITCODE -ne 0) { throw 'Docker down - start Docker Desktop, wait, re-run.' }
& pnpm db:up
if ($LASTEXITCODE -ne 0) { throw 'db:up failed' }
$dl = (Get-Date).AddSeconds(60); $st = ''
do { Start-Sleep -Seconds 2; $st = (docker inspect -f '{{.State.Health.Status}}' derma-pg 2>$null) } while ((Get-Date) -lt $dl -and $st -ne 'healthy')
if ($st -ne 'healthy') { throw "Postgres not healthy ($st)" }

$name = 'fr08_doctor_discovery'
$m = Get-ChildItem 'apps/api/prisma/migrations' -Directory | Where-Object { $_.Name -like "*_$name" } | Select-Object -First 1
if (-not $m) {
  & pnpm --filter @derma/api db:migrate --name $name --create-only   # create-only does NOT apply
  if ($LASTEXITCODE -ne 0) { throw 'create-only failed' }
  $m = Get-ChildItem 'apps/api/prisma/migrations' -Directory | Where-Object { $_.Name -like "*_$name" } | Select-Object -First 1
}
if (-not $m) { throw 'fr08 folder not created - abort before prepend' }
$file = Join-Path $m.FullName 'migration.sql'
$sql = [System.IO.File]::ReadAllText($file)
if ($sql -notmatch 'CREATE EXTENSION IF NOT EXISTS pg_trgm') {
  # PREPEND (not append): the extension must exist before the gin_trgm_ops CREATE INDEX lines,
  # in both the shadow DB (migrate dev diff) and db:deploy (CI). Prisma cannot declare extensions.
  $lf = ($sql -replace "`r`n", "`n")
  [System.IO.File]::WriteAllText($file, "CREATE EXTENSION IF NOT EXISTS pg_trgm;`n`n" + $lf, $Utf8NoBom)
  Write-Host ('prepended pg_trgm to ' + $m.Name)
} else { Write-Host 'pg_trgm already prepended' }

& pnpm --filter @derma/api db:migrate            # applies the modified file fresh
if ($LASTEXITCODE -ne 0) { throw 'apply failed' }
& pnpm --filter @derma/api db:migrate            # must say: Already in sync (indexes are Prisma-owned -> empty re-diff)
if ($LASTEXITCODE -ne 0) { throw 'second migrate not in sync - drift' }

# computed proof the extension + gin indexes actually exist
$ext = (docker exec derma-pg psql -U derma -d derma -t -A -c "SELECT count(*) FROM pg_extension WHERE extname='pg_trgm';") -as [int]
$gin = (docker exec derma-pg psql -U derma -d derma -t -A -c "SELECT count(*) FROM pg_indexes WHERE tablename='doctor_profiles' AND indexdef ILIKE '%gin%';") -as [int]
Write-Host ("pg_trgm installed = " + $ext + " ; gin indexes on doctor_profiles = " + $gin)
if ($ext -ne 1 -or $gin -lt 3) { throw 'extension/index proof failed' }

& pnpm verify
if ($LASTEXITCODE -ne 0) { throw 'VERIFY FAILED - do not ship' }
Write-Host 'P6 CLEAN + RE-VERIFIED - safe to ship' -ForegroundColor Green