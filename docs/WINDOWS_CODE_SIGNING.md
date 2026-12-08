# Eliminating "Windows protected your PC" (SmartScreen) Permanently

## Why SmartScreen Appears Today
Microsoft Defender SmartScreen evaluates executables downloaded from the internet (`Mark-of-the-Web`) on Microsoft's cloud reputation servers. Any newly compiled `.exe` built without a **Microsoft-trusted Code Signing signature** or **Microsoft Store MSIX packaging** displays `"Windows protected your PC — Unknown publisher"` on other people's Windows 10/11 computers.

No local script, manifest flag, or self-signed certificate inside the repository can bypass SmartScreen on external users' machines. Removing it permanently for all downloaders requires one of the verified distribution paths below.

---

## Path 1 (Recommended Best UX & Lowest Long-Term Cost): Microsoft Store (MSIX / `.appx`)
When distributed through the **Microsoft Store**, Microsoft signs the app package directly with Microsoft's own root certificate. **Windows never shows a SmartScreen warning** to any downloader.

1. Register a Microsoft Partner Center developer account (`partner.microsoft.com`, reserves your publisher identity `CN=...`).
2. Update `"appx"` fields (`identityName`, `publisher`, `publisherDisplayName`) in `desktop-app/package.json`.
3. Build the Store package:
   ```bash
   cd desktop-app
   npm run pack:win:store
   ```
4. Upload the generated `.appx` / `.msix` bundle in Microsoft Partner Center and link your Microsoft Store badge on the Download page.

---

## Path 2: Direct `.exe` Signing via Microsoft Azure Trusted Signing (~$9.99/month)
[.github/workflows/desktop-apps.yml](../.github/workflows/desktop-apps.yml) already wires Authenticode signing hooks automatically when you add these repository Secrets & Variables:

- **GitHub Secrets (`Settings -> Secrets and variables -> Actions -> Secrets`):**
  - `AZURE_TENANT_ID`
  - `AZURE_CLIENT_ID`
  - `AZURE_CLIENT_SECRET`
- **GitHub Variables (`Settings -> Secrets and variables -> Actions -> Variables`):**
  - `AZURE_PUBLISHER_NAME` (Certificate Common Name `CN`)
  - `AZURE_CODE_SIGNING_ACCOUNT`
  - `AZURE_CERT_PROFILE`
  - `AZURE_SIGNING_ENDPOINT` (e.g. `https://eus.codesigning.azure.net/`)

On the next build, `electron-builder` signs both inner `SILENT VPN.exe` and outer `Silent-VPN-Windows.exe` NSIS installer automatically.

---

## Path 3: `.pfx` Authenticode Certificate (`WIN_CSC_LINK`) or SignPath.io (Free for Qualifying OSS)
If you obtain an OV/EV `.pfx` code-signing certificate (DigiCert, Sectigo, SSL.com, GlobalSign) or qualify for open-source signing via **SignPath.io**:

1. Encode your `.pfx` as base64 in PowerShell:
   ```powershell
   [Convert]::ToBase64String([IO.File]::ReadAllBytes("certificate.pfx"))
   ```
2. Add two GitHub Repository **Secrets**:
   - `WIN_CSC_LINK` — base64 `.pfx` string
   - `WIN_CSC_KEY_PASSWORD` — `.pfx` export password
3. Push to `main` (or trigger `Build Desktop Apps`) — [.github/workflows/desktop-apps.yml](../.github/workflows/desktop-apps.yml) automatically detects `WIN_CSC_LINK` and signs `Silent-VPN-Windows.exe`.

---

## Optional Step: Submit Signed/Clean Builds to Microsoft Security Intelligence
For false positives or new clean releases, software publishers can also submit the executable hash at:
- https://www.microsoft.com/en-us/wdsi/filesubmission (select **Software developer**)

Every CI release also publishes `SHA256SUMS.txt` + GitHub Build Provenance Attestation so users can verify download integrity independently:
```powershell
Get-FileHash .\Silent-VPN-Windows.exe -Algorithm SHA256
```
