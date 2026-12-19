param()
$ErrorActionPreference = 'Stop'
$ds = Get-ChildItem 'apps/api/prisma/migrations' -Directory | Where-Object { $_.Name -like '*_fr16_chat_history' } | Sort-Object Name
if ($ds.Count -lt 2) { Write-Host 'no duplicate to clean (' + $ds.Count + ' folder(s))' -ForegroundColor Green; exit 0 }
$real = @(); $empty = @()
foreach ($d in $ds) {
  $p = Join-Path $d.FullName 'migration.sql'
  $t = [System.IO.File]::ReadAllText($p)
  $stripped = ($t -replace '\s', '').Length
  $head = ($t -split "`n" | Where-Object { $_.Trim() -ne '' } | Select-Object -First 1)
  Write-Host ($d.Name + ' | stripped=' + $stripped + ' | first="' + $head + '"')
  if ($stripped -eq 0) { $empty += $d } else { $real += $d }
}
if ($real.Count -ne 1) { throw 'expected exactly ONE real chat migration, found ' + $real.Count + ' - abort, do not delete' }
if ($empty.Count -eq 0) { Write-Host 'no empty folder - nothing to delete' -ForegroundColor Yellow; exit 0 }
foreach ($e in $empty) { Remove-Item $e.FullName -Recurse -Force; Write-Host ('deleted empty: ' + $e.Name) -ForegroundColor Yellow }
& pnpm --filter @derma/api db:reset
if ($LASTEXITCODE -ne 0) { throw 'reset failed' }
& pnpm --filter @derma/api db:seed
if ($LASTEXITCODE -ne 0) { throw 'seed failed' }
& pnpm --filter @derma/api db:migrate
if ($LASTEXITCODE -ne 0) { throw 'migrate after reset failed' }
& pnpm verify
if ($LASTEXITCODE -ne 0) { throw 'VERIFY FAILED after cleanup - do not ship' }
Write-Host 'CLEAN + RE-VERIFIED - safe to ship' -ForegroundColor Green