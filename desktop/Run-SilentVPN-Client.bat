@echo off
title SILENT VPN Client Engine
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" (
  echo [SILENT VPN] Creating isolated Python environment...
  python -m venv .venv
  if errorlevel 1 (
    echo [ERROR] Python 3.10+ is required on PATH. Download from https://python.org/
    pause
    exit /b 1
  )
  ".venv\Scripts\python.exe" -m pip install --upgrade pip
  ".venv\Scripts\pip.exe" install -r requirements.txt
)
echo [SILENT VPN] Starting Local Client Engine on 127.0.0.1:41990 ...
echo [SILENT VPN] Keep this window open and click Connect on your SILENT VPN Dashboard.
".venv\Scripts\python.exe" silent_vpn_daemon.py
