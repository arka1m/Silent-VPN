@echo off
setlocal
title SILENT VPN Launcher
set "ROOT=%~dp0"
set "PATH=%LOCALAPPDATA%\Programs\nodejs;%PATH%"

echo Starting SILENT VPN Control Plane (:8000)...
start "SILENT VPN API" cmd /k "cd /d "%ROOT%backend" && .venv\Scripts\uvicorn.exe app.main:app --host 127.0.0.1 --port 8000"

echo Starting SILENT VPN Local Engine (:41990)...
start "SILENT VPN Engine" cmd /k "cd /d "%ROOT%desktop" && ..\backend\.venv\Scripts\python.exe silent_vpn_daemon.py"

echo Starting SILENT VPN Local Xray Exit Node (local-dev-01)...
start "SILENT VPN Local Node" cmd /k "cd /d "%ROOT%desktop" && ..\backend\.venv\Scripts\python.exe local_exit_node.py"

echo Starting SILENT VPN Web UI (:5173)...
start "SILENT VPN Web" cmd /k "cd /d "%ROOT%frontend" && set PATH=%LOCALAPPDATA%\Programs\nodejs;%PATH% && npm.cmd run dev"

timeout /t 3 /nobreak >nul
start "" "http://127.0.0.1:5173/dashboard"
echo SILENT VPN launched. You can close this launcher window.
