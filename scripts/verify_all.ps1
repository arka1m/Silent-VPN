# SILENT VPN — One-Command Local Verification Script
# Runs backend pytest, security/agent tests, frontend build, and frontend Vitest.

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot

Write-Host "=== [1/3] Running Backend & Security Pytest ===" -ForegroundColor Green
Set-Location $root
& "$root\backend\.venv\Scripts\pytest.exe" -v backend\tests\test_api.py tests\test_security_and_agent.py
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "`n=== [2/3] Running Frontend Production Build ===" -ForegroundColor Green
$env:Path = "$env:LOCALAPPDATA\Programs\nodejs;$env:Path"
Set-Location "$root\frontend"
& npm.cmd run build
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "`n=== [3/3] Running Frontend Vitest Suite ===" -ForegroundColor Green
& npm.cmd test
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "`nALL LOCAL CHECKS COMPLETED SUCCESSFULLY." -ForegroundColor Cyan
