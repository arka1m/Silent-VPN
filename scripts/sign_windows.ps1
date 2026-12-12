<#
.SYNOPSIS
  Legitimate Windows Authenticode (SHA-256 + RFC 3161 Timestamp) signing script for SILENT VPN.
.DESCRIPTION
  Supports:
    1) Microsoft Artifact Signing (Trusted Signing) via Entra ID env vars:
       AZURE_TENANT_ID, AZURE_CLIENT_ID, AZURE_CLIENT_SECRET,
       AZURE_SIGNING_ENDPOINT, AZURE_CODE_SIGNING_ACCOUNT, AZURE_CERT_PROFILE
    2) Standard OV/EV Authenticode PFX via WIN_CSC_LINK (base64 or file path) and WIN_CSC_KEY_PASSWORD
  Never creates self-signed certificates, never weakens Windows Defender/SmartScreen,
  and fails closed when -RequireSigning is enabled without valid signing configuration.
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)]
  [string[]]$TargetPaths,

  [string]$TimestampUrl = "http://timestamp.digicert.com",

  [switch]$RequireSigning
)

$ErrorActionPreference = "Stop"

function Resolve-ExistingFiles([string[]]$Paths) {
  $resolved = @()
  foreach ($p in $Paths) {
    if ([string]::IsNullOrWhiteSpace($p)) { continue }
    $items = Get-ChildItem -Path $p -ErrorAction SilentlyContinue
    foreach ($it in $items) {
      if (-not $it.PSIsContainer -and ($it.Extension -match '^\.(exe|dll|msi|msix|appx)$')) {
        $resolved += $it.FullName
      }
    }
  }
  return ($resolved | Select-Object -Unique)
}

function Find-SignTool {
  $inPath = Get-Command "signtool.exe" -ErrorAction SilentlyContinue
  if ($inPath) { return $inPath.Source }
  $sdkRoot = Join-Path ${env:ProgramFiles(x86)} "Windows Kits\10\bin"
  if (Test-Path $sdkRoot) {
    $found = Get-ChildItem -Path $sdkRoot -Filter "signtool.exe" -Recurse -ErrorAction SilentlyContinue |
      Where-Object { $_.FullName -match '\\x64\\' } |
      Sort-Object FullName -Descending |
      Select-Object -First 1
    if ($found) { return $found.FullName }
  }
  return $null
}

$files = Resolve-ExistingFiles -Paths $TargetPaths
if ($files.Count -eq 0) {
  throw "No signable Windows binaries (.exe, .dll, .msi, .msix, .appx) matched TargetPaths."
}

$hasAzure = (
  -not [string]::IsNullOrWhiteSpace($env:AZURE_TENANT_ID) -and
  -not [string]::IsNullOrWhiteSpace($env:AZURE_CLIENT_ID) -and
  -not [string]::IsNullOrWhiteSpace($env:AZURE_CODE_SIGNING_ACCOUNT) -and
  -not [string]::IsNullOrWhiteSpace($env:AZURE_CERT_PROFILE) -and
  -not [string]::IsNullOrWhiteSpace($env:AZURE_SIGNING_ENDPOINT)
)
$hasPfx = -not [string]::IsNullOrWhiteSpace($env:WIN_CSC_LINK)

if (-not $hasAzure -and -not $hasPfx) {
  if ($RequireSigning) {
    throw "SIGNING REJECTED: Signing is required for production release, but neither Microsoft Artifact Signing (AZURE_*) nor OV/EV code-signing credentials (WIN_CSC_LINK) are configured."
  }
  Write-Warning "No production signing credentials configured (AZURE_* or WIN_CSC_LINK). Skipping Authenticode signing (non-production build)."
  exit 0
}

if ($hasAzure) {
  if (-not (Get-Command "Invoke-TrustedSigning" -ErrorAction SilentlyContinue)) {
    throw "Microsoft Artifact Signing credentials detected, but TrustedSigning PowerShell module (`Invoke-TrustedSigning`) is missing. Install TrustedSigning before signing."
  }
  Write-Host "Signing $($files.Count) artifact(s) via Microsoft Artifact Signing (SHA-256 + RFC 3161)..." -ForegroundColor Cyan
  Invoke-TrustedSigning `
    -Endpoint $env:AZURE_SIGNING_ENDPOINT `
    -CodeSigningAccountName $env:AZURE_CODE_SIGNING_ACCOUNT `
    -CertificateProfileName $env:AZURE_CERT_PROFILE `
    -Files $files `
    -TimestampServer "http://timestamp.acs.microsoft.com"
  Write-Host "Artifact Signing complete." -ForegroundColor Green
  exit 0
}

# Standard Authenticode PFX signing
$signTool = Find-SignTool
if (-not $signTool) {
  throw "WIN_CSC_LINK is configured, but Windows SDK signtool.exe was not found on PATH or under Windows Kits\10\bin."
}

$tempPfx = $null
$pfxPath = $env:WIN_CSC_LINK
if (-not (Test-Path $pfxPath)) {
  $tempPfx = Join-Path $env:TEMP ("silentvpn-csc-" + [guid]::NewGuid().ToString("N") + ".pfx")
  [IO.File]::WriteAllBytes($tempPfx, [Convert]::FromBase64String($env:WIN_CSC_LINK.Trim()))
  $pfxPath = $tempPfx
}

try {
  foreach ($f in $files) {
    Write-Host "Signing $f (SHA-256 + RFC 3161)..." -ForegroundColor Cyan
    $args = @("sign", "/f", $pfxPath, "/fd", "SHA256", "/tr", $TimestampUrl, "/td", "SHA256")
    if (-not [string]::IsNullOrWhiteSpace($env:WIN_CSC_KEY_PASSWORD)) {
      $args += @("/p", $env:WIN_CSC_KEY_PASSWORD)
    }
    $args += $f
    & $signTool @args
    if ($LASTEXITCODE -ne 0) {
      throw "signtool exited with code $LASTEXITCODE while signing $f"
    }
  }
  Write-Host "Authenticode PFX signing complete." -ForegroundColor Green
} finally {
  if ($tempPfx -and (Test-Path $tempPfx)) {
    Remove-Item -Path $tempPfx -Force -ErrorAction SilentlyContinue
  }
}
