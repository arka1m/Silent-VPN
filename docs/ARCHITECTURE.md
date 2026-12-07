# SILENT VPN — System Architecture, Requirements & Roadmap

## 1. High-Level System Architecture

SILENT VPN uses a **decoupled Control Plane / Data Plane** architecture, the same industry pattern used by Proton VPN, Mullvad, and Cloudflare WARP.

- **Control Plane (Central Management):** Handles user accounts, subscriptions, device public-key registration, IP address allocation (IPAM), server health aggregation, and admin visibility. It **never** routes user VPN traffic.
- **Data Plane (Global VPN Exit Nodes):** Hardened Ubuntu Linux servers running the in-kernel **WireGuard** module (`wg0`), NAT/nftables, local recursive/filtering DNS (`Unbound`), and a lightweight **Node Agent** that receives signed peer updates (`add`/`remove` public key + assigned tunnel IP) and reports live anonymous health metrics (CPU, RAM, bandwidth, connected peer count).

```text
+-----------------------------------------------------------------------------+
|                              CLIENT DEVICES                                 |
|   [Linux Client]   [Windows Client]   [Android Client]   [Web Dashboard]    |
|   - Generates local WireGuard Private/Public Keypair                        |
|   - Private key NEVER leaves device                                         |
+-----------------+---------------------------------------+-------------------+
                  | 1. HTTPS REST (JWT Auth)              | 2. Encrypted UDP
                  |    Register Public Key,               |    WireGuard Tunnel
                  |    Pick Best Server,                  |    (ChaCha20-Poly1305)
                  v    Fetch Endpoint + AllowedIPs        |
+-----------------------------------------+               |
|         CONTROL PLANE (VPS / Cloud)     |               |
|  +-----------------------------------+  |               |
|  | Nginx (TLS 1.3 + Rate Limiting)   |  |               |
|  +-----------------+-----------------+  |               |
|                    v                    |               |
|  +-----------------------------------+  |               |
|  | FastAPI Backend (Python 3.12+)    |  |               |
|  | - JWT Auth + Argon2id Passwords   |  |               |
|  | - IPAM (/16 or /24 per node)      |  |               |
|  | - Server Scoring (Latency/Load)   |  |               |
|  +--------+----------------+---------+  |               |
|           |                |            |               |
|           v                v            |               |
|  +--------------+  +-----------------+  |               |
|  | PostgreSQL   |  | Redis           |  |               |
|  | Users/Devices|  | Live Telemetry  |  |               |
|  | Nodes/Plans  |  | Rate Limits/JWT |  |               |
|  +--------------+  +-----------------+  |               |
+--------------------+--------------------+               |
                     | 3. mTLS / Signed gRPC or HTTPS     |
                     |    (Peer Sync & Health Heartbeat)  |
                     v                                    v
+-----------------------------------------------------------------------------+
|                    DATA PLANE — REGIONAL VPN EXIT NODES                     |
|   [India]    [Singapore]    [Germany]    [United States]    [United Kingdom]|
|  +-----------------------------------------------------------------------+  |
|  | Ubuntu 24.04 LTS + Kernel WireGuard (wg0)                             |  |
|  | - Node Agent (Python/FastAPI or Go daemon via local wg CLI / netlink) |  |
|  | - nftables / ufw: NAT Masquerade, Kill-switch isolation, Anti-spoof   |  |
|  | - Unbound DNS (10.66.0.1:53): Prevents ISP DNS leaks                  |  |
|  +-----------------------------------------------------------------------+  |
|                                    |                                        |
|                                    v                                        |
|                          [ Open Internet / Exit IP ]                        |
+-----------------------------------------------------------------------------+
```

### Traffic & Cryptographic Flow

1. **Key Generation (On Device):** The client generates a Curve25519 private/public keypair locally. The private key stays in OS secure storage (Keychain / DPAPI / Android Keystore / root-only `0600` file).
2. **Peer Registration:** The authenticated client calls `POST /api/v1/devices` with its **public key**.
3. **IP Allocation & Config:** FastAPI allocates a unique tunnel IP (e.g., `10.66.x.y/32` per node subnet) from PostgreSQL IPAM, instructs the target node's Node Agent to run `wg set wg0 peer <PUBKEY> allowed-ips 10.66.x.y/32`, and returns `{server_public_key, endpoint_ip:51820, assigned_ip, dns: 10.66.0.1}`.
4. **Tunnel Establishment:** The client establishes a direct UDP session on port `51820` using Noise_IKpsk2 handshake + ChaCha20-Poly1305 encryption.
5. **Egress & Privacy:** All user packets exit via the regional VPS NIC (`eth0`/`ens3`) using `MASQUERADE` NAT. DNS queries go strictly through the tunnel to `Unbound` (`10.66.0.1`) on the VPN node—never to the user's ISP DNS.

---

## 2. Server & Infrastructure Requirements

### A. Control Plane Server (1x Central Server)
- **OS:** Ubuntu 24.04 LTS (64-bit)
- **Specs (MVP -> Production):**
  - *Phase 1–7 (Dev/Staging):* 2 vCPU, 2–4 GB RAM, 40 GB NVMe SSD
  - *Production (up to ~10,000 users):* 4 vCPU, 8 GB RAM, 80 GB NVMe SSD
- **Services:** Nginx (TLS 1.3), FastAPI (Uvicorn/Gunicorn), PostgreSQL 16, Redis 7, Prometheus/Grafana (optional monitoring).

### B. Regional VPN Exit Nodes (Start with 1 Node, Scale to 5 Regions)
Target regions: **India (Mumbai/Bengaluru), Singapore, Germany (Frankfurt), United States (New York/Ashburn), United Kingdom (London)**.
- **OS:** Ubuntu 24.04 LTS (Kernel 6.8+, native WireGuard module)
- **Specs per Exit Node:**
  - *Minimum (Phase 1–3 testing):* 1 vCPU, 1 GB RAM, 20 GB SSD, 1 Gbps port, 1 TB transfer
  - *Production Node:* 2–4 dedicated vCPUs (AES/AVX2/NEON helps, though ChaCha20 runs well even without AES-NI), 2–4 GB RAM, 25+ GB SSD, **1–10 Gbps unmetered or high-bandwidth port** (5–20 TB/month)
- **Network Requirements:**
  - Dedicated static public IPv4 (and optionally `/64` IPv6 if supporting dual-stack egress, or explicit IPv6 block/drop to prevent IPv6 leaks).
  - KVM virtualization (avoid OpenVZ/LXC containers where kernel modules or `wg` netlink may be restricted).

### C. Recommended Cloud VPS Providers (with Global Footprint)
| Provider | Regions Covered | Notes |
|---|---|---|
| **DigitalOcean** | IN (BLR), SG, DE (FRA), US (NYC/SFO), UK (LON) | Beginner-friendly UI, clean KVM, 1 TB–5 TB included bandwidth |
| **Vultr** | IN (BOM/DEL), SG, DE (FRA), US, UK (LON) | Strong global coverage including Mumbai & Delhi |
| **Linode (Akamai)** | IN (BOM), SG, DE (FRA), US, UK (LON) | Predictable bandwidth pooling across nodes |
| **Hetzner** | DE (FSN/NBG), US (ASH/HIL), SG | Best price/performance (20 TB traffic in EU!), though no IN/UK |

---

## 3. Estimated Monthly Infrastructure Costs

### Stage 1: Learning & MVP Build (Phases 1–8)
*1 Control Plane + 1 VPN Exit Node + Domain*
- 1x VPN Exit Node (1 vCPU, 1 GB RAM, 1 TB transfer): **\$4 – \$6 / month**
- 1x Control Plane VPS (2 vCPU, 2 GB RAM): **\$12 – \$18 / month** (or combine locally with Docker during dev for \$0)
- Domain Name (`.com` / `.io` / `.net`): **~\$12 / year (\$1 / month)**
- TLS Certificates (Let's Encrypt): **\$0**
- **Stage 1 Total: ~\$5 – \$25 / month**

### Stage 2: 5-Region Global Beta (Phases 4–12)
*Control Plane + 5 Exit Nodes (IN, SG, DE, US, UK)*
- 1x Control Plane (2 vCPU, 4 GB RAM + managed/backup storage): **\$24 / month**
- 5x Regional Exit Nodes (1–2 vCPU, 1–2 GB RAM each @ \$6–\$12/node): **\$30 – \$60 / month**
- Offsite DB Backups + Domain + Monitoring: **\$5 – \$10 / month**
- **Stage 2 Total: ~\$60 – \$95 / month**

### Stage 3: Production Scale (1,000+ Active Concurrent Users)
- High-bandwidth nodes (10 Gbps / 20+ TB egress per region): **\$25 – \$80 / node/month**
- Managed PostgreSQL + Redis HA: **\$30 – \$60 / month**
- **Stage 3 Total: ~\$200 – \$500+ / month** (scales linearly with egress bandwidth)

---

## 4. Security & Privacy Architecture (Zero-Fluff Engineering)

1. **Key Ownership:** Private keys are generated on client devices. Compromise of the Control Plane DB does **not** expose user private keys or allow decryption of past/future traffic.
2. **Data Minimization Policy:**
   - **Never log:** User browsing destinations, DNS query contents, packet payloads, or historical source-IP timestamps beyond active session diagnostics.
   - **What IS stored (and disclosed honestly):** Account email/ID, subscription tier, device public key, assigned internal tunnel IP (`10.66.x.y`), and live active connection count (in Redis, ephemeral).
   - **Never claim "No-Logs"** in marketing unless an independent third-party audit verifies ephemeral RAM-only operation and disabled system/kernel connection logs.
3. **Firewall & Anti-Leak Controls:**
   - Default-deny inbound `ufw`/`nftables` on every node (only `22/tcp` SSH key-only + `51820/udp` WireGuard + private/mTLS management port).
   - Client-side **Kill Switch** (`nftables` / Windows Filtering Platform / Android `VpnService` lockdown) drops all non-tunnel traffic if the WireGuard handshake drops.
   - Client-side **IPv6 Leak Protection** blocks IPv6 outside the tunnel when using an IPv4-only VPN tunnel.
