!macro customInit
  ; Ensure no duplicate SILENT VPN instances or desktop client cores lock files during install/upgrade
  nsExec::ExecToLog 'taskkill /F /IM "SILENT VPN.exe" /T'
  nsExec::ExecToLog 'powershell -NoProfile -WindowStyle Hidden -Command "Get-CimInstance Win32_Process | Where-Object { ($$_.Name -eq ''xray.exe'' -or $$_.Name -eq ''sing-box.exe'') -and ($$_.CommandLine -like ''*desktop-dev*'' -or $$_.CommandLine -like ''*.silentvpn*configs*'') } | ForEach-Object { Stop-Process -Id $$_.ProcessId -Force -ErrorAction SilentlyContinue }"'
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name=all group="SILENT VPN Kill Switch"'
  nsExec::ExecToLog 'powershell -NoProfile -WindowStyle Hidden -Command "$$k=''HKCU:\Software\Microsoft\Windows\CurrentVersion\Internet Settings''; $$s=(Get-ItemProperty -Path $$k -Name ProxyServer -ErrorAction SilentlyContinue).ProxyServer; if ($$s -eq ''127.0.0.1:10809'') { Set-ItemProperty -Path $$k -Name ProxyEnable -Value 0 }"'
!macroend

!macro customUnInstall
  ; Cleanly tear down processes, WireGuard tunnel service, firewall rules, proxy overrides, and temporary runtime directories on uninstall
  nsExec::ExecToLog 'taskkill /F /IM "SILENT VPN.exe" /T'
  nsExec::ExecToLog 'powershell -NoProfile -WindowStyle Hidden -Command "Get-CimInstance Win32_Process | Where-Object { ($$_.Name -eq ''xray.exe'' -or $$_.Name -eq ''sing-box.exe'') -and ($$_.CommandLine -like ''*desktop-dev*'' -or $$_.CommandLine -like ''*.silentvpn*configs*'') } | ForEach-Object { Stop-Process -Id $$_.ProcessId -Force -ErrorAction SilentlyContinue }"'
  nsExec::ExecToLog '"C:\Program Files\WireGuard\wireguard.exe" /uninstalltunnelservice SilentVPNWG'
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name=all group="SILENT VPN Kill Switch"'
  nsExec::ExecToLog 'powershell -NoProfile -WindowStyle Hidden -Command "$$k=''HKCU:\Software\Microsoft\Windows\CurrentVersion\Internet Settings''; $$s=(Get-ItemProperty -Path $$k -Name ProxyServer -ErrorAction SilentlyContinue).ProxyServer; if ($$s -eq ''127.0.0.1:10809'') { Set-ItemProperty -Path $$k -Name ProxyEnable -Value 0 }"'
  nsExec::ExecToLog 'powershell -NoProfile -WindowStyle Hidden -Command "$$base=Join-Path $$env:USERPROFILE ''.silentvpn''; foreach ($$sub in @(''configs'',''logs'',''bin'')) { $$p=Join-Path $$base $$sub; if (Test-Path $$p) { Remove-Item -Recurse -Force $$p -ErrorAction SilentlyContinue } }"'
  RMDir /r "$LOCALAPPDATA\silent-vpn-desktop-updater"
!macroend
