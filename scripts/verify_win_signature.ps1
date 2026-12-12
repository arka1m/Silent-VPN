<#
.SYNOPSIS
  Verifies Windows Authenticode signatures, SHA-256 hash algorithms, RFC 3161 timestamps,
  consistent publisher subjects, and generates SHA256SUMS.txt.
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)]
  [string[]]$TargetPaths,

  [string]$ExpectedPublisher = "",

  [string]$ChecksumOut = "",

  [switch]$RequireSignature
)

$ErrorActionPreference = "Stop"

$files = @()
foreach ($p in $TargetPaths) {
  if ([string]::IsNullOrWhiteSpace($p)) { continue }
  $items = Get-ChildItem -Path $p -ErrorAction SilentlyContinue
  foreach ($it in $items) {
    if (-not $it.PSIsContainer) {
      $files += $it.FullName
    }
  }
}
$files = $files | Select-Object -Unique

if ($files.Count -eq 0) {
  throw "No release artifacts found matching TargetPaths."
}

$signTool = $null
$stCmd = Get-Command "signtool.exe" -ErrorAction SilentlyContinue
if ($stCmd) {
  $signTool = $stCmd.Source
} else {
  $sdkRoot = Join-Path ${env:ProgramFiles(x86)} "Windows Kits\10\bin"
  if (Test-Path $sdkRoot) {
    $stItem = Get-ChildItem -Path $sdkRoot -Filter "signtool.exe" -Recurse -ErrorAction SilentlyContinue |
      Where-Object { $_.FullName -match '\\x64\\' } |
      Sort-Object FullName -Descending |
      Select-Object -First 1
    if ($stItem) { $signTool = $stItem.FullName }
  }
}

$observedSubjects = @()
$checksumLines = @()

foreach ($file in $files) {
  $hash = (Get-FileHash -Path $file -Algorithm SHA256).Hash.ToLowerInvariant()
  $name = [IO.Path]::GetFileName($file)
  $checksumLines += "$hash  $name"

  $sig = Get-AuthenticodeSignature -FilePath $file
  Write-Host ("[{0}] Status={1} Hash={2}" -f $name, $sig.Status, $hash)

  if ($RequireSignature) {
    if ($sig.Status -ne [System.Management.Automation.SignatureStatus]::Valid) {
      throw "SIGNATURE VERIFICATION FAILED for ${file}: Status=$($sig.Status) ($($sig.StatusMessage))"
    }
    if (-not $sig.SignerCertificate) {
      throw "SIGNATURE VERIFICATION FAILED for ${file}: Missing SignerCertificate."
    }
    if (-not $sig.TimeStamperCertificate) {
      throw "TIMESTAMP VERIFICATION FAILED for ${file}: Missing RFC 3161 TimeStamperCertificate."
    }
    if ($sig.SignerCertificate.SignatureAlgorithm.FriendlyName -notmatch 'sha256|sha384|sha512|ECDSA') {
      throw "WEAK ALGORITHM for ${file}: $($sig.SignerCertificate.SignatureAlgorithm.FriendlyName)"
    }
    $subj = $sig.SignerCertificate.Subject
    $observedSubjects += $subj
    if (-not [string]::IsNullOrWhiteSpace($ExpectedPublisher) -and ($subj -notlike "*$ExpectedPublisher*")) {
      throw "PUBLISHER MISMATCH for ${file}: expected '*$ExpectedPublisher*', got '$subj'"
    }
    if ($signTool) {
      & $signTool verify /pa /v $file
      if ($LASTEXITCODE -ne 0) {
        throw "signtool verify /pa failed on $file with exit code $LASTEXITCODE"
      }
    }
  }
}

if ($RequireSignature -and ($observedSubjects | Select-Object -Unique).Count -gt 1) {
  throw "INCONSISTENT PUBLISHER IDENTITY across release artifacts: $($observedSubjects -join ' | ')"
}

if (-not [string]::IsNullOrWhiteSpace($ChecksumOut)) {
  [IO.File]::WriteAllLines($ChecksumOut, $checksumLines)
  Write-Host "Wrote SHA-256 checksums to $ChecksumOut" -ForegroundColor Green
}

Write-Host "Artifact verification completed ($($files.Count) file(s))." -ForegroundColor Green
