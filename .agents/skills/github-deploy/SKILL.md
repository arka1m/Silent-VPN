---
name: github-deploy
description: >-
  Safely verify, commit, and push approved SILENT VPN project changes to
  https://github.com/arka1m/Silent-VPN/ on branch main and trigger tested
  GitHub Pages deployment. Use when committing, pushing, deploying, or releasing
  updates in the SILENT VPN repository.
---

# SILENT VPN — Safe GitHub Push & Website Deployment

Use this workflow after implementing or modifying features in SILENT VPN.

## Safety Rules

1. Inspect `git status --short` and `git diff` first.
2. NEVER delete existing files, force-push (`git push --force`), or overwrite unrelated uncommitted user edits.
3. NEVER stage or commit `.env`, `backend/.env`, `*.db`, `*.sqlite*`, private keys, certificates, SMTP passwords, or API tokens.
4. Always run full tests & builds before pushing so broken builds never deploy to `https://arka1m.github.io/Silent-VPN/`.

## Execution Steps

1. Run a dry-run check first (validates branch `main`, remote `arka1m/Silent-VPN`, `.gitignore`, tracked secrets, and executes `scripts/verify_all.ps1`):
   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\safe_git_deploy.ps1 -DryRun
   ```
2. Stage ONLY the approved modified/new files and push to `origin main`:
   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\safe_git_deploy.ps1 `
     -Files @("path/to/changed1", "path/to/changed2") `
     -CommitMessage "<meaningful commit message>" `
     -Push
   ```
3. Verify the remote commit hash matches `HEAD`, confirm `.github/workflows/pages.yml` passes its `test`, `build`, and `deploy` jobs, and report the live commit & deployment URLs.
