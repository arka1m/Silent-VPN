# SILENT VPN — Automated GitHub Push & Cloud Deployment Guide

This repository uses an automated, test-gated workflow so changes approved in Antigravity or locally are verified before reaching `main` on `https://github.com/arka1m/Silent-VPN/` and deployed automatically without requiring your laptop to stay powered on.

## 1. Hosting Architecture (Zero Laptop Dependency)

1. **Frontend Website (`https://arka1m.github.io/Silent-VPN/`):**
   - Built and deployed automatically on every push to `main` via `.github/workflows/pages.yml`.
   - Protected by the `test` prerequisite job (**Automated Test & Security Gate**): tracks no `.env`/keys/DBs, runs `pytest` backend API + security suites, runs `frontend` Vitest tests, and checks/tests `desktop-app`. If any check fails, the `deploy` job is blocked.
2. **Backend API + PostgreSQL (`render.yaml`):**
   - Defined as a Render Blueprint (`render.yaml`) using `docker/backend.Dockerfile`, managed PostgreSQL (`silent-vpn-db`), healthcheck `/api/v1/health`, and `autoDeploy: true` from `main`.
   - `backend/app/core/database.py` normalizes Render's `postgres://` / `postgresql://` connection string automatically to `postgresql+psycopg://`.

## 2. One-Time Cloud Backend Setup (Do This Once)

1. Sign in to Render (`https://dashboard.render.com`) -> **Blueprints** -> **New Blueprint Instance** -> connect `arka1m/Silent-VPN` (`main` branch).
2. Enter your secret SMTP environment variables in Render (`SMTP_HOST`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `SMTP_FROM_EMAIL`) — Render auto-generates `JWT_SECRET_KEY` and `NODE_AGENT_SHARED_SECRET`.
3. Once Render gives your API URL (for example `https://silent-vpn-api.onrender.com`), open GitHub repository **Settings -> Secrets and variables -> Actions -> Variables**, and add:
   - `VITE_API_BASE_URL` = `https://<your-render-service>.onrender.com/api/v1`
4. Trigger **Deploy GitHub Pages** (or push a change to `main`) so `https://arka1m.github.io/Silent-VPN/` bakes your live cloud API URL into every public page instead of `127.0.0.1:8000`.

## 3. Automated Verification & Safe Git Push

Run before committing or pushing any project update:

```powershell
# Inspect git status, run all backend/frontend/desktop tests + secret checks (DryRun):
powershell -ExecutionPolicy Bypass -File scripts\safe_git_deploy.ps1 -DryRun

# Commit & push explicitly approved files only after verification passes:
powershell -ExecutionPolicy Bypass -File scripts\safe_git_deploy.ps1 `
  -Files @("path/to/file1", "path/to/file2") `
  -CommitMessage "feat: describe change" `
  -Push
```

Safety guarantees enforced by `scripts/safe_git_deploy.ps1`:
- Verifies remote is `arka1m/Silent-VPN` and branch is `main`.
- Refuses to stage `.env`, `backend/.env`, `*.db`, `*.sqlite*`, `*.key`, `*.pem`, `*.crt`, `*.pfx`, private keys, or non-empty `SMTP_PASSWORD` literals.
- Never uses `git push --force`, never overwrites unrelated changes, and aborts on any failing test or build.
