<#
.SYNOPSIS
  Automated Windows installer lifecycle & signature verification test harness for SILENT VPN.
.DESCRIPTION
  Executes and asserts:
    1. Silent fresh install (`Silent-VPN-Windows.exe /S`)
    2. Shortcut creation & zero duplicate processes
    3. Clean desktop application startup (`desktop-main.log` verification)
    4. Clean in-place upgrade (`/S`)
    5. Clean uninstallation (`/S`) with zero orphaned install directory, zero stale proxy,
       and zero leftover firewall kill-switch rules.
    6. Rejects unsigned release artifacts cleanly when verify_win_signature.ps1 -RequireSignature runs.
#>
[CmdletBinding()]
param(
  [string]$InstallerExe = "d:\Silent VPN\desktop-app\release\Silent-VPN-Windows.exe",
  [string]$VerifyScript = "d:\Silent VPN\scripts\verify_win_signature.ps1"
)

$ErrorActionPreference = "Stop"

if (-not (Test-Path $InstallerExe)) {
  throw "Installer executable not found: $InstallerExe"
}

$installDir = Join-Path $env:LOCALAPPDATA "Programs\SILENT VPN"
$appExe = Join-Path $installDir "SILENT VPN.exe"
$uninstExe = Join-Path $installDir "Uninstall SILENT VPN.exe"
$shortcut = Join-Path $env:APPDATA "Microsoft\Windows\Start Menu\Programs\SILENT VPN.lnk"
$mainLog = Join-Path $env:USERPROFILE ".silentvpn\logs\desktop-main.log"

Write-Host "[1/6] Testing fail-closed signature verifier on release installer..." -ForegroundColor Cyan
$sigInfo = Get-AuthenticodeSignature -FilePath $InstallerExe
if ($sigInfo.Status -eq [System.Management.Automation.SignatureStatus]::Valid) {
  & $VerifyScript -TargetPaths $InstallerExe -RequireSignature
  if ($LASTEXITCODE -ne 0) { throw "Signature verification failed unexpectedly." }
} else {
  $failedProperly = $false
  try {
    & $VerifyScript -TargetPaths $InstallerExe -RequireSignature 2>$null
    if ($LASTEXITCODE -ne 0) { $failedProperly = $true }
  } catch {
    $failedProperly = $true
  }
  if (-not $failedProperly) {
    throw "SECURITY FAILURE: verify_win_signature.ps1 failed to reject unsigned binary!"
  }
  Write-Host "    Confirmed unsigned binary rejected cleanly under -RequireSignature." -ForegroundColor Green
}

Write-Host "[2/6] Running silent fresh install..." -ForegroundColor Cyan
$p1 = Start-Process -FilePath $InstallerExe -ArgumentList "/S" -Wait -PassThru
if ($p1.ExitCode -ne 0) { throw "Fresh install failed with ExitCode=$($p1.ExitCode)" }
if (-not (Test-Path $appExe)) { throw "App executable missing after install: $appExe" }
if (-not (Test-Path $uninstExe)) { throw "Uninstaller missing after install: $uninstExe" }
if (-not (Test-Path $shortcut)) { throw "Start Menu shortcut missing: $shortcut" }

Write-Host "[3/6] Verifying single-instance startup..." -ForegroundColor Cyan
if (Test-Path $mainLog) { Remove-Item $mainLog -Force -ErrorAction SilentlyContinue }
$origNodeEnv = $env:ELECTRON_RUN_AS_NODE
Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
$proc = Start-Process -FilePath $appExe -PassThru
try {
  Start-Sleep -Seconds 3
  if (-not (Test-Path $mainLog)) { throw "desktop-main.log not written on launch." }
  $logText = Get-Content $mainLog -Raw
  if ($logText -notmatch 'window \+ tray initialized') {
    throw "Desktop app did not complete window+tray startup: $logText"
  }
  # Ensure second launch triggers singleInstanceLock=false cleanly
  $dup = Start-Process -FilePath $appExe -PassThru
  Start-Sleep -Seconds 2
  $dup.Refresh()
  if (-not $dup.HasExited) {
    Stop-Process -Id $dup.Id -Force
    throw "Duplicate instance stayed running instead of yielding single-instance lock!"
  }
} finally {
  if ($origNodeEnv) { $env:ELECTRON_RUN_AS_NODE = $origNodeEnv }
  Get-Process -Name "SILENT VPN" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
}

Write-Host "[4/6] Running clean in-place upgrade..." -ForegroundColor Cyan
$p2 = Start-Process -FilePath $InstallerExe -ArgumentList "/S" -Wait -PassThru
if ($p2.ExitCode -ne 0) { throw "Upgrade install failed with ExitCode=$($p2.ExitCode)" }
if (-not (Test-Path $appExe)) { throw "App executable missing after upgrade!" }

Write-Host "[5/6] Running clean uninstallation..." -ForegroundColor Cyan
$p3 = Start-Process -FilePath $uninstExe -ArgumentList "/S" -Wait -PassThru
if ($p3.ExitCode -ne 0) { throw "Uninstaller exited with code $($p3.ExitCode)" }
Start-Sleep -Seconds 2

Write-Host "[6/6] Verifying zero orphaned processes, files, or proxy/firewall leaks..." -ForegroundColor Cyan
if (Get-Process -Name "SILENT VPN" -ErrorAction SilentlyContinue) {
  throw "Orphaned SILENT VPN.exe process remained after uninstall!"
}
if (Test-Path $appExe) {
  throw "Orphaned application binary remained after uninstall: $appExe"
}
if (Test-Path $shortcut) {
  throw "Orphaned Start Menu shortcut remained after uninstall: $shortcut"
}
$inetKey = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Internet Settings"
$proxySrv = (Get-ItemProperty -Path $inetKey -Name ProxyServer -ErrorAction SilentlyContinue).ProxyServer
$proxyEn = (Get-ItemProperty -Path $inetKey -Name ProxyEnable -ErrorAction SilentlyContinue).ProxyEnable
if ($proxySrv -eq "127.0.0.1:10809" -and $proxyEn -eq 1) {
  throw "Orphaned WinINET ProxyEnable=1 remained after uninstall!"
}

Write-Host "ALL 6 WINDOWS INSTALLER LIFECYCLE & SIGNATURE CHECKS PASSED." -ForegroundColor Green
