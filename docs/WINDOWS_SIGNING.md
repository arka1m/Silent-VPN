# SILENT VPN — Windows Code Signing & Release Setup

Windows Defender SmartScreen displays *"Windows protected your PC"* for unsigned installers (`Status: NotSigned`) or binaries whose publisher identity lacks Microsoft Authenticode reputation. SILENT VPN never uses self-signed certificates or SmartScreen bypasses; instead, use one of the two legitimate signing paths below before publishing public releases.

---

## Option 1 (Recommended): Microsoft Artifact Signing (Trusted Signing)

Microsoft Artifact Signing is Microsoft's managed signing service with short-lived, hardware-backed Authenticode certificates and immediate trust in Windows without purchasing or shipping a physical EV USB token.

### Prerequisites You Must Provide
1. An **Azure subscription** with **Identity Validation** completed for your legal/individual developer publisher identity (`Artifact Signing Certificate Profile`).
2. A **Microsoft Entra ID App Registration** granted the `Artifact Signing Certificate Profile Signer` role on that profile.

### GitHub Repository Configuration
Configure these in **GitHub Repository Settings → Secrets and variables → Actions**:
- **Secrets**:
  - `AZURE_TENANT_ID`
  - `AZURE_CLIENT_ID`
  - `AZURE_CLIENT_SECRET`
- **Variables**:
  - `AZURE_PUBLISHER_NAME` (exact subject `CN=...` shown on your certificate profile)
  - `AZURE_CODE_SIGNING_ACCOUNT`
  - `AZURE_CERT_PROFILE`
  - `AZURE_SIGNING_ENDPOINT` (e.g. `https://eus.codesigning.azure.net`)
  - `REQUIRE_SIGNING` = `true` (enforces rejection of unsigned production releases)

---

## Option 2: OV / EV Authenticode Certificate (`.pfx`)

If you hold a commercial OV or EV code-signing certificate issued by DigiCert, Sectigo, GlobalSign, or SSL.com:
- **Secrets**:
  - `WIN_CSC_LINK`: Base64-encoded `.pfx` archive (`[Convert]::ToBase64String([IO.File]::ReadAllBytes("cert.pfx"))`)
  - `WIN_CSC_KEY_PASSWORD`: Certificate passphrase
- **Variables**:
  - `REQUIRE_SIGNING` = `true`

The build pipeline automatically applies **SHA-256** digests (`/fd SHA256`) and **RFC 3161 timestamping** (`http://timestamp.digicert.com` or `http://timestamp.acs.microsoft.com`), signs executables, DLLs, NSIS (`.exe`), and MSI (`.msi`) installers, verifies signatures with `scripts/verify_win_signature.ps1`, and publishes `SHA256SUMS.txt`.

---

## Local Signing & Verification Commands

```powershell
# Sign locally (never commit .pfx files or passwords to Git)
.\scripts\sign_windows.ps1 -TargetPaths @("desktop-app\release\Silent-VPN-Windows.exe", "desktop-app\release\Silent-VPN-Windows.msi") -RequireSigning

# Verify Authenticode validity, SHA-256 digest, RFC 3161 timestamp, and generate SHA256SUMS.txt
.\scripts\verify_win_signature.ps1 -TargetPaths @("desktop-app\release\Silent-VPN-Windows.exe", "desktop-app\release\Silent-VPN-Windows.msi") -ChecksumOut "desktop-app\release\SHA256SUMS.txt" -RequireSignature
```

---

## Microsoft Store (MSIX) Notes

- MSIX (`npm run pack:win:store`) is supported for Store-hosted proxy-only profiles where restricted driver capabilities are approved in Partner Center.
- Because full system-wide Wi-Fi TUN (`wintun.dll`), kernel WireGuard adapters, and Windows Firewall Kill Switch rules require Win32 service/driver access outside unprivileged AppContainer sandboxes, standard desktop releases distribute **signed MSI + NSIS (`asInvoker` with on-demand elevation for TUN/WireGuard/Kill Switch)**.

---

## Note on SmartScreen Reputation

Even with a valid OV/Microsoft Artifact Signing certificate, SmartScreen reputation accrues across downloads and consistent publisher identity (`AZURE_PUBLISHER_NAME`). Keep the same certificate identity across every release and never disable Defender or SmartScreen.
