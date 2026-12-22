<#
.SYNOPSIS
    Safe Git review, verification, commit, and GitHub push helper for SILENT VPN.
.DESCRIPTION
    Enforces strict Git & CI safety:
      - Verifies origin points to arka1m/Silent-VPN and current branch is main.
      - Inspects git status & diffs; never overwrites uncommitted changes or force-pushes.
      - Blocks .env, databases, private keys, certificates, and hardcoded secrets.
      - Runs scripts/verify_all.ps1 before committing so broken builds are never pushed.
      - Stages only explicitly approved -Files (or safe changes with -StageSafeChanges).
#>
[CmdletBinding()]
param(
    [string]$CommitMessage = "",
    [string[]]$Files = @(),
    [switch]$StageSafeChanges,
    [switch]$AllowDeletions,
    [switch]$DryRun,
    [switch]$Push,
    [switch]$SkipVerify
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$ForbiddenPathRegex = '(^|/)\.env($|\.(?!example$))|(^|/)backend/\.env$|\.(db|sqlite|sqlite3|key|pem|crt|pfx|p12)$'
$ForbiddenSecretRegex = '(-----BEGIN [A-Z ]*PRIVATE KEY-----|xkeysib-|AIza[0-9A-Za-z\-_]{35}|ghp_[0-9A-Za-z]{36}|github_pat_[0-9A-Za-z_]{20,})'

function Test-GitSafety {
    $branch = (git rev-parse --abbrev-ref HEAD).Trim()
    if ($branch -ne "main") {
        throw "SAFETY STOP: Expected branch 'main', got '$branch'."
    }

    $remoteUrl = (git remote get-url origin).Trim()
    if ($remoteUrl -notmatch 'github\.com[:/]arka1m/Silent-VPN(\.git)?$') {
        throw "SAFETY STOP: Unexpected origin remote URL: $remoteUrl"
    }

    $gitignore = Get-Content (Join-Path $root ".gitignore") -Raw
    if ($gitignore -notmatch '(?m)^\*\*\/\.env$|(?m)^\.env$' -or $gitignore -notmatch '\*\.db') {
        throw "SAFETY STOP: .gitignore is missing .env or *.db exclusions."
    }

    $trackedSensitive = git ls-files | Where-Object { $_ -match $ForbiddenPathRegex }
    if ($trackedSensitive) {
        throw "SAFETY STOP: Sensitive file already tracked in Git:`n$($trackedSensitive -join "`n")"
    }

    Write-Host "Repository verified: $remoteUrl (branch: $branch)" -ForegroundColor Cyan
}

function Invoke-DiffSecretScan {
    param([string[]]$DiffArgs)
    $diffLines = & git diff @DiffArgs | Where-Object { $_ -match '^\+[^+]' }
    foreach ($line in $diffLines) {
        if ($line -match $ForbiddenSecretRegex) {
            throw "SAFETY STOP: Potential secret/private key detected in staged diff!"
        }
        if ($line -match '^\+\s*SMTP_PASSWORD=(?!\s*$|CHANGE_ME|\$\{).+') {
            throw "SAFETY STOP: Non-empty SMTP_PASSWORD value detected in diff!"
        }
    }
}

Test-GitSafety

Write-Host "`n=== Current Working Tree Status ===" -ForegroundColor Green
git status --short

$statusLines = git status --porcelain
$deletions = $statusLines | Where-Object { $_ -match '^ ?D|^D ' }
if ($deletions -and -not $AllowDeletions) {
    Write-Warning "Pending file deletions detected (use -AllowDeletions only if intentional):"
    $deletions | ForEach-Object { Write-Host "  $_" -ForegroundColor Yellow }
}

if (-not $SkipVerify) {
    Write-Host "`n=== Running Pre-Push Full Verification Gate ===" -ForegroundColor Green
    & "$PSScriptRoot\verify_all.ps1"
    if ($LASTEXITCODE -ne 0) {
        throw "VERIFICATION FAILED: Fix failing tests/builds before committing or pushing."
    }
}

if ($DryRun) {
    Write-Host "`n=== DRY RUN COMPLETE (No files staged, committed, or pushed) ===" -ForegroundColor Cyan
    exit 0
}

if ($Files.Count -gt 0) {
    foreach ($path in $Files) {
        if ($path -match $ForbiddenPathRegex) {
            throw "SAFETY STOP: Refusing to stage forbidden sensitive path '$path'."
        }
        if (-not (Test-Path (Join-Path $root $path))) {
            throw "Target path not found: $path"
        }
    }
    Set-Location $root
    & git add -- @Files
    if ($LASTEXITCODE -ne 0) { throw "git add failed." }
} elseif ($StageSafeChanges) {
    $candidates = @()
    foreach ($line in $statusLines) {
        $code = $line.Substring(0, 2)
        $path = $line.Substring(3).Trim('"')
        if ($code -match 'D' -and -not $AllowDeletions) {
            throw "SAFETY STOP: Refusing automatic stage because '$path' is marked deleted."
        }
        if ($path -match $ForbiddenPathRegex) {
            Write-Host "Skipping forbidden path: $path" -ForegroundColor Yellow
            continue
        }
        $candidates += $path
    }
    if ($candidates.Count -eq 0) {
        Write-Host "No safe changed files to stage." -ForegroundColor Yellow
        exit 0
    }
    Set-Location $root
    & git add -- @candidates
    if ($LASTEXITCODE -ne 0) { throw "git add failed." }
}

$staged = git diff --cached --name-only
if (-not $staged) {
    Write-Host "No staged changes ready to commit." -ForegroundColor Yellow
} else {
    foreach ($s in $staged) {
        if ($s -match $ForbiddenPathRegex) {
            git reset HEAD -- $s | Out-Null
            throw "SAFETY STOP: Unstaged forbidden file '$s'!"
        }
    }
    Invoke-DiffSecretScan -DiffArgs @("--cached")

    Write-Host "`n=== Staged Files ===" -ForegroundColor Green
    git diff --cached --stat

    if ([string]::IsNullOrWhiteSpace($CommitMessage)) {
        throw "CommitMessage is required when committing staged changes."
    }
    git commit -m $CommitMessage
    if ($LASTEXITCODE -ne 0) { throw "git commit failed." }
}

if ($Push) {
    # Ensure child git network transport uses host direct connectivity rather than dead local proxy vars.
    @(
        'http_proxy', 'https_proxy', 'HTTP_PROXY', 'HTTPS_PROXY',
        'GIT_SSL_CAINFO', 'CURL_CA_BUNDLE', 'SSL_CERT_FILE',
        'AWS_CA_BUNDLE', 'REQUESTS_CA_BUNDLE', 'PIP_CERT'
    ) | ForEach-Object { Remove-Item "Env:$_" -ErrorAction SilentlyContinue }

    Write-Host "`n=== Pushing 'main' to origin (fast-forward only, never --force) ===" -ForegroundColor Green
    git push origin main
    if ($LASTEXITCODE -ne 0) {
        throw "git push origin main failed. Authenticate with Git Credential Manager or resolve divergence cleanly."
    }

    $localSha = (git rev-parse HEAD).Trim()
    $remoteLine = (git ls-remote origin refs/heads/main) | Select-Object -First 1
    $remoteSha = ($remoteLine -split '\s+')[0]

    Write-Host "`n=== Push Verification ===" -ForegroundColor Cyan
    Write-Host "Repository  : https://github.com/arka1m/Silent-VPN/"
    Write-Host "Branch      : main"
    Write-Host "Local HEAD  : $localSha"
    Write-Host "Remote HEAD : $remoteSha"
    Write-Host "Actions URL : https://github.com/arka1m/Silent-VPN/actions"
    Write-Host "Website URL : https://arka1m.github.io/Silent-VPN/"

    if ($localSha -ne $remoteSha) {
        throw "Remote SHA ($remoteSha) does not match local HEAD ($localSha) after push!"
    }
}
