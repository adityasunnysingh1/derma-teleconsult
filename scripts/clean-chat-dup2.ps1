param()
$ErrorActionPreference = 'Stop'
function Test-EmptyMigration([string]$text) {
  # Drop line comments (-- to EOL) and all whitespace; empty => no DDL => Prisma placeholder.
  $noComments = (($text -split "`n") | ForEach-Object { (($_ -split '--')[0]) }) -join "`n"
  return (($noComments -replace '\s','').Length -eq 0)
}
$ds = Get-ChildItem 'apps/api/prisma/migrations' -Directory | Where-Object { $_.Name -like '*_fr16_chat_history' } | Sort-Object Name
if ($ds.Count -lt 2) { Write-Host ('no duplicate (' + $ds.Count + ' folder(s)) - nothing to clean') -ForegroundColor Green; exit 0 }
$real = @(); $empty = @()
foreach ($d in $ds) {
  $t = [System.IO.File]::ReadAllText((Join-Path $d.FullName 'migration.sql'))
  $isEmpty = Test-EmptyMigration $t
  Write-Host ($d.Name + ' | empty=' + $isEmpty + ' | first="' + (($t -split "`n" | Where-Object { $_.Trim() -ne '' } | Select-Object -First 1)) + '"')
  if ($isEmpty) { $empty += $d } else { $real += $d }
}
if ($real.Count -ne 1) { throw 'expected exactly ONE real chat migration, found ' + $real.Count + ' - abort, do not delete' }
if ($empty.Count -eq 0) { Write-Host 'no empty folder detected - nothing to delete' -ForegroundColor Yellow; exit 0 }
foreach ($e in $empty) { Remove-Item $e.FullName -Recurse -Force; Write-Host ('deleted empty: ' + $e.Name) -ForegroundColor Yellow }
& pnpm --filter @derma/api db:reset;  if ($LASTEXITCODE -ne 0) { throw 'reset failed' }
& pnpm --filter @derma/api db:seed;  if ($LASTEXITCODE -ne 0) { throw 'seed failed' }
& pnpm --filter @derma/api db:migrate; if ($LASTEXITCODE -ne 0) { throw 'migrate after reset failed' }
# computed proof: exactly one chat folder on disk, exactly one chat row in _prisma_migrations
$left = (Get-ChildItem 'apps/api/prisma/migrations' -Directory | Where-Object { $_.Name -like '*_fr16_chat_history' }).Count
$rows = (docker exec derma-pg psql -U derma -d derma -t -A -c "SELECT count(*) FROM _prisma_migrations WHERE migration_name LIKE '%fr16_chat_history%';") -as [int]
Write-Host ('chat folders on disk = ' + $left + ' ; chat rows in _prisma_migrations = ' + $rows)
if ($left -ne 1 -or $rows -ne 1) { throw 'post-cleanup proof failed (folders=' + $left + ' rows=' + $rows + ')' }
& pnpm verify; if ($LASTEXITCODE -ne 0) { throw 'VERIFY FAILED after cleanup - do not ship' }
Write-Host 'CLEAN + RE-VERIFIED - safe to ship' -ForegroundColor Green