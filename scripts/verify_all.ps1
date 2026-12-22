# SILENT VPN — One-Command Local Verification Script
# Runs secret-tracking check, backend pytest, security/agent tests,
# frontend build + Vitest, and desktop syntax/typecheck/build + tests.

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot

Write-Host "=== [1/5] Checking Tracked Git Files for Secrets & DBs ===" -ForegroundColor Green
Set-Location $root
$trackedSensitive = git ls-files | Where-Object {
    $_ -match '(\.(db|sqlite|sqlite3|key|pem|crt|pfx)$|^\.env$|^backend/\.env$)'
}
if ($trackedSensitive) {
    Write-Error "SECURITY BLOCK: Sensitive files are tracked in Git:`n$($trackedSensitive -join "`n")"
    exit 1
}

Write-Host "`n=== [2/5] Running Backend & Security Pytest ===" -ForegroundColor Green
& "$root\backend\.venv\Scripts\pytest.exe" -v backend\tests\test_api.py tests\test_security_and_agent.py
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "`n=== [3/5] Running Frontend Production Build ===" -ForegroundColor Green
$env:Path = "$env:LOCALAPPDATA\Programs\nodejs;$env:Path"
Set-Location "$root\frontend"
& npm.cmd run build
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "`n=== [4/5] Running Frontend Vitest Suite ===" -ForegroundColor Green
& npm.cmd test
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "`n=== [5/5] Running Desktop Syntax, Typecheck, Build & Tests ===" -ForegroundColor Green
Set-Location "$root\desktop-app"
@("electron\main.cjs", "electron\engine.cjs", "electron\diagnostics.cjs", "electron\preload.cjs") | ForEach-Object {
    & node.exe --check $_
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}
& .\node_modules\.bin\tsc.cmd --noEmit
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
& npm.cmd run build:ui
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
& npm.cmd test
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "`nALL LOCAL CHECKS COMPLETED SUCCESSFULLY." -ForegroundColor Cyan
