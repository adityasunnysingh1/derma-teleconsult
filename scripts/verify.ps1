# Single verification gate: infra -> deps -> env -> DB -> lint -> types -> tests -> build
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
$Utf8NoBom = New-Object System.Text.UTF8Encoding($false)

function Invoke-Step {
  param([string]$Name, [scriptblock]$Action)
  Write-Host ''
  Write-Host "==> $Name" -ForegroundColor Cyan
  $global:LASTEXITCODE = 0
  & $Action
  if ($LASTEXITCODE -ne 0) {
    Write-Host "FAIL: $Name (exit $LASTEXITCODE)" -ForegroundColor Red
    exit 1
  }
  Write-Host "PASS: $Name" -ForegroundColor Green
}

Invoke-Step 'Node 22+' {
  $major = [int]((node -v).TrimStart('v').Split('.')[0])
  if ($major -lt 22) { throw 'Install Node 22 LTS or newer' }
}

if (-not (Get-Command pnpm -ErrorAction SilentlyContinue)) {
  Write-Host 'pnpm not found - installing pnpm@10 globally'
  npm install -g pnpm@10
}

Invoke-Step 'Docker daemon reachable' {
  docker info *> $null
  if ($LASTEXITCODE -ne 0) { throw 'Start Docker Desktop, then re-run this script' }
}

Invoke-Step 'Start local Postgres 16' { docker compose -f infra/docker-compose.yml up -d }

Invoke-Step 'Wait for Postgres healthy' {
  $deadline = (Get-Date).AddSeconds(90)
  while ((Get-Date) -lt $deadline) {
    $status = docker inspect --format '{{.State.Health.Status}}' derma-pg 2>$null
    if ($status -eq 'healthy') { return }
    Start-Sleep -Seconds 2
  }
  throw 'Postgres not healthy within 90s'
}

Invoke-Step 'Install dependencies' { pnpm install }
Invoke-Step 'Generate .env (skips if exists)' { node scripts/gen-env.mjs }
Invoke-Step 'Prisma client generate' { pnpm --filter @derma/api db:generate }

Invoke-Step 'Migrations (bootstrap with audit trigger on first run)' {
  if (-not (Test-Path 'apps/api/prisma/migrations')) {
    pnpm --filter @derma/api db:migrate --name init --create-only
    if ($LASTEXITCODE -ne 0) { throw 'migrate --create-only failed' }
    $mig = Get-ChildItem 'apps/api/prisma/migrations' -Directory |
      Where-Object { $_.Name -like '*_init' } | Select-Object -First 1
    $file = Join-Path $mig.FullName 'migration.sql'
    $sql = [System.IO.File]::ReadAllText($file)
    $trigger = [System.IO.File]::ReadAllText('infra/sql/audit_append_only.sql')
    [System.IO.File]::WriteAllText($file, $sql + "`n" + $trigger, $Utf8NoBom)
  }
  pnpm --filter @derma/api db:migrate
}

Invoke-Step 'Lint' { pnpm lint }
Invoke-Step 'Typecheck' { pnpm typecheck }
Invoke-Step 'Tests (real Postgres)' { pnpm test }
Invoke-Step 'Build' { pnpm build }

Write-Host ''
Write-Host 'ALL GREEN - P0a verified (infra, env guards, audit immutability, health, security headers, build)' -ForegroundColor Green