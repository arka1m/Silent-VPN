import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Clock,
  Cpu,
  Globe,
  Laptop,
  Power,
  RefreshCw,
  Server,
  ShieldCheck,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { DashboardLayout } from '../components/DashboardLayout';
import { StatusBadge } from '../components/StatusBadge';
import { WorldMap } from '../components/WorldMap';
import { useAuth } from '../context/AuthContext';
import { PLANNED_SERVER_LOCATIONS } from '../data/vpnCatalog';
import {
  API_BASE_URL,
  fetchFastestServer,
  fetchMyDevices,
  fetchServers,
  probeBackendHealth,
  registerNewDevice,
  revokeMyDevice,
} from '../services/apiClient';
import {
  checkPublicIpViaLocalDaemon,
  connectViaLocalDaemon,
  disconnectViaLocalDaemon,
  generateKeyViaLocalDaemon,
  installXrayViaLocalDaemon,
  probeLocalDaemon,
} from '../services/localDaemonClient';
import type {
  BackendHealthState,
  DeviceRecord,
  DnsProtectionMode,
  LocalDaemonStatus,
  ServerLocation,
  TransportMode,
} from '../types/vpn';

function getSavedDnsMode(hasProAccess: boolean): DnsProtectionMode {
  try {
    const saved = typeof window !== 'undefined' ? window.localStorage?.getItem?.('silentvpn_dns_mode') : null;
    if (saved === 'malware') return 'malware';
    if (saved === 'adblock' && hasProAccess) return 'adblock';
  } catch {
    // Ignore storage access errors in headless test environments
  }
  return 'standard';
}

function formatDuration(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return [h, m, s].map((n) => String(n).padStart(2, '0')).join(':');
}

export const DashboardPage: React.FC = () => {
  const { user, accessToken, isAuthenticated } = useAuth();
  const hasProAccess = Boolean(user && (user.role === 'admin' || user.plan_tier === 'premium'));
  const [servers, setServers] = useState<ServerLocation[]>(PLANNED_SERVER_LOCATIONS);
  const [selectedNode, setSelectedNode] = useState<ServerLocation>(PLANNED_SERVER_LOCATIONS[0]);
  const [devices, setDevices] = useState<DeviceRecord[]>([]);
  const [selectedTransport, setSelectedTransport] = useState<TransportMode>('vless-reality');
  const [daemon, setDaemon] = useState<LocalDaemonStatus | null>(null);
  const [publicIpInfo, setPublicIpInfo] = useState<{ ip: string; viaTunnel: boolean } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [installingXray, setInstallingXray] = useState(false);
  const [busy, setBusy] = useState(false);

  const [health, setHealth] = useState<BackendHealthState>({
    status: 'checking',
    checkedAt: null,
    endpoint: '',
    detail: 'Checking Control Plane API...',
  });

  const refreshAll = async () => {
    setHealth((prev) => ({ ...prev, status: 'checking' }));
    const [res, localStatus] = await Promise.all([probeBackendHealth(), probeLocalDaemon()]);
    setHealth(res);
    setDaemon(localStatus);

    let loadedServers = servers;
    try {
      const apiServers = await fetchServers();
      if (apiServers.length > 0) {
        loadedServers = apiServers;
        setServers(apiServers);
      }
    } catch {
      // Keep fallback planned blueprint list when API offline
    }

    let activeDevices: DeviceRecord[] = [];
    if (accessToken) {
      try {
        const myDevices = await fetchMyDevices(accessToken);
        activeDevices = myDevices.filter((d) => !d.is_revoked);
        setDevices(activeDevices);
      } catch {
        setDevices([]);
      }
    } else {
      setDevices([]);
    }

    // Prefer allowed online server or a server matching the user's registered device
    setSelectedNode((prev) => {
      const onlineMatch =
        loadedServers.find((s) => s.status === 'online' && (hasProAccess || s.tier === 'free')) ??
        loadedServers.find((s) => s.status === 'online');
      const devMatch = activeDevices.length
        ? loadedServers.find((s) => s.id === activeDevices[0].server_id)
        : undefined;
      return (
        onlineMatch ??
        devMatch ??
        loadedServers.find((s) => s.id === prev.id) ??
        loadedServers[0]
      );
    });
  };

  useEffect(() => {
    void refreshAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken]);

  // Poll local daemon live while Xray binary download/extraction is active
  useEffect(() => {
    const instState = daemon?.installer?.state;
    if (instState !== 'downloading' && instState !== 'extracting') {
      return;
    }
    const timer = window.setInterval(async () => {
      const updated = await probeLocalDaemon();
      if (updated) {
        setDaemon(updated);
        if (updated.installer?.state === 'ready') {
          setInstallingXray(false);
          setActionNotice(`Installed ${updated.installer.message} inside SILENT VPN.`);
        } else if (updated.installer?.state === 'error') {
          setInstallingXray(false);
          setActionError(updated.installer.message || 'Xray install failed.');
        }
      }
    }, 1200);
    return () => window.clearInterval(timer);
  }, [daemon?.installer?.state]);

  const activeDeviceForNode = devices.find((d) => d.server_id === selectedNode.id);
  const onlineCount = servers.filter((s) => s.status === 'online').length;
  const hasAllowedOnlineServer = servers.some(
    (s) => s.status === 'online' && (hasProAccess || s.tier === 'free')
  );
  const isTunnelConnected = daemon?.tunnel_state === 'connected';
  const canConnectLocally = Boolean(
    daemon?.daemon_online && isAuthenticated && accessToken && hasAllowedOnlineServer
  );

  const provisionAndConnectNode = async (
    token: string,
    targetNode: ServerLocation,
    currentDevices: DeviceRecord[],
    existingDeviceToReplace?: DeviceRecord
  ) => {
    setActionNotice(`Generating Curve25519 key & auto-registering ${targetNode.city} node...`);
    const pubKey = await generateKeyViaLocalDaemon();
    if (!pubKey) {
      throw new Error('Local Client Engine could not generate a Curve25519 key.');
    }

    if (existingDeviceToReplace) {
      await revokeMyDevice(token, existingDeviceToReplace.id);
    } else if (!hasProAccess && currentDevices.length >= 1) {
      await revokeMyDevice(token, currentDevices[0].id);
    }

    const platform = /mac/i.test(navigator.userAgent)
      ? 'macos'
      : /linux/i.test(navigator.userAgent)
        ? 'linux'
        : 'windows';
    const transportToUse: TransportMode =
      !hasProAccess && selectedTransport === 'wireguard-over-tls443'
        ? 'vless-reality'
        : selectedTransport;

    const created = await registerNewDevice(token, {
      device_name: `SILENT-Quick (${platform})`,
      platform,
      transport_mode: transportToUse,
      server_id: targetNode.id,
      public_key: pubKey,
    });

    const updated = await connectViaLocalDaemon({
      api_base_url: API_BASE_URL,
      access_token: token,
      device_id: created.id,
      device_public_key: created.public_key,
      transport_mode: transportToUse,
      dns_mode: getSavedDnsMode(hasProAccess),
    });
    setDaemon(updated);
    const refreshedDevices = await fetchMyDevices(token);
    setDevices(refreshedDevices.filter((d) => !d.is_revoked));
    setActionNotice(`Auto-configured device key & connected to ${targetNode.country} (${targetNode.city}).`);
  };

  const handleToggleTunnel = async () => {
    setActionError(null);
    setActionNotice(null);
    if (!daemon?.daemon_online) return;
    setBusy(true);
    try {
      if (isTunnelConnected) {
        const updated = await disconnectViaLocalDaemon();
        setDaemon(updated);
        setActionNotice('VPN tunnel disconnected.');
      } else if (accessToken) {
        let targetNode = selectedNode;
        if (targetNode.status !== 'online' || (!hasProAccess && targetNode.tier === 'premium')) {
          targetNode = await fetchFastestServer(accessToken);
          setSelectedNode(targetNode);
        }

        const matchedDevice = devices.find((d) => d.server_id === targetNode.id);
        const transportToUse: TransportMode =
          !hasProAccess && selectedTransport === 'wireguard-over-tls443'
            ? 'vless-reality'
            : selectedTransport;

        if (matchedDevice) {
          try {
            const updated = await connectViaLocalDaemon({
              api_base_url: API_BASE_URL,
              access_token: accessToken,
              device_id: matchedDevice.id,
              device_public_key: matchedDevice.public_key,
              transport_mode: transportToUse,
              dns_mode: getSavedDnsMode(hasProAccess),
            });
            setDaemon(updated);
            setActionNotice(`Connected to ${targetNode.country} (${targetNode.city}).`);
          } catch (connectErr) {
            const msg = connectErr instanceof Error ? connectErr.message : '';
            if (/private key not found/i.test(msg)) {
              await provisionAndConnectNode(accessToken, targetNode, devices, matchedDevice);
            } else {
              throw connectErr;
            }
          }
        } else {
          await provisionAndConnectNode(accessToken, targetNode, devices);
        }
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Tunnel action failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleCheckPublicIp = async () => {
    setActionError(null);
    try {
      const ipRes = await checkPublicIpViaLocalDaemon();
      setPublicIpInfo({ ip: ipRes.public_ip, viaTunnel: ipRes.via_tunnel });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Public IP lookup failed.');
    }
  };

  const handleInstallXray = async () => {
    setActionError(null);
    setActionNotice(null);
    setInstallingXray(true);
    try {
      const res = await installXrayViaLocalDaemon();
      setDaemon(res.local_status);
      if (res.local_status.installer?.state === 'ready') {
        setInstallingXray(false);
        setActionNotice(`Installed ${res.local_status.installer.message} inside SILENT VPN.`);
      }
    } catch (err) {
      setInstallingXray(false);
      setActionError(err instanceof Error ? err.message : 'Failed to install Xray.');
    }
  };

  return (
    <DashboardLayout
      title="VPN Tunnel Command Center"
      subtitle="Live Control Plane probe, regional VM/VPS node registry, and local anti-DPI transport engine."
      apiOnline={health.status === 'online'}
    >
      {/* Honest Non-Simulation Banner */}
      <div className="mb-6 flex flex-col justify-between gap-4 rounded-2xl border border-amber-500/30 bg-amber-500/5 p-4 sm:flex-row sm:items-center">
        <div className="flex items-start gap-3 text-xs text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <div>
            <strong>Real In-App Tunnel Policy:</strong> Connect activates only when the{' '}
            <code className="font-mono">silent_vpn_daemon</code> local engine (port 41990), an
            authenticated device key, and an <code className="font-mono">ONLINE</code> Ubuntu VM/VPS
            node are all verified.
          </div>
        </div>
        <button
          type="button"
          onClick={() => void refreshAll()}
          className="inline-flex shrink-0 items-center gap-2 rounded-xl border border-amber-500/35 bg-[#08120e] px-3.5 py-2 font-mono text-xs text-amber-200 hover:border-amber-400"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${health.status === 'checking' ? 'animate-spin' : ''}`} />
          Re-check API &amp; Engine
        </button>
      </div>

      {/* Main Grid */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left: Connect Card & Telemetry */}
        <div className="space-y-6 lg:col-span-5">
          <div className="glow-card rounded-2xl border border-emerald-500/25 bg-[#08120e] p-6">
            <div className="flex items-center justify-between">
              <span className="font-mono text-xs uppercase tracking-wider text-zinc-400">
                Tunnel State
              </span>
              <StatusBadge
                tone={isTunnelConnected ? 'online' : selectedNode.status === 'online' ? 'guarded' : 'offline'}
                label={
                  isTunnelConnected
                    ? `Connected · ${daemon?.active_transport}`
                    : selectedNode.status === 'online'
                      ? 'Node Online · Ready'
                      : 'Node Not Deployed'
                }
                pulse={isTunnelConnected}
              />
            </div>

            {/* Stealth Transport Mode Picker */}
            <div className="mt-4">
              <label htmlFor="dash-transport" className="block font-mono text-[11px] uppercase text-zinc-400">
                Anti-DPI Stealth Transport
              </label>
              <select
                id="dash-transport"
                value={selectedTransport}
                onChange={(e) => setSelectedTransport(e.target.value as TransportMode)}
                disabled={isTunnelConnected}
                className="mt-1.5 w-full rounded-xl border border-emerald-500/25 bg-[#040706] px-3 py-2 font-mono text-xs text-white focus:border-[#00ff88] focus:outline-none disabled:opacity-60"
              >
                <option value="vless-reality">VLESS + REALITY (TCP 443 · TLS Fragment)</option>
                <option value="shadowsocks-2022">Shadowsocks-2022 (2022-blake3-aes-256-gcm)</option>
                <option value="wireguard-over-tls443" disabled={!hasProAccess}>
                  WireGuard over TCP 443 REALITY{!hasProAccess ? ' (Pro Required)' : ''}
                </option>
                <option value="wireguard">WireGuard Native (UDP 51820)</option>
              </select>
            </div>

            {/* Real Connect / Disconnect Button */}
            <div className="my-7 flex flex-col items-center">
              <button
                type="button"
                disabled={busy || (!isTunnelConnected && !canConnectLocally)}
                onClick={() => void handleToggleTunnel()}
                title={
                  canConnectLocally || isTunnelConnected
                    ? '1-Click Connect: auto-selects fastest allowed server & generates key if needed'
                    : 'Requires running Local SILENT VPN Client + Signed-In Account + Online Server Node'
                }
                className={`flex h-36 w-36 flex-col items-center justify-center rounded-full border-2 transition ${isTunnelConnected
                  ? 'border-[#00ff88] bg-[#00ff88]/15 text-[#00ff88] shadow-[0_0_32px_rgba(0,255,136,0.3)] hover:bg-[#00ff88]/25'
                  : canConnectLocally
                    ? 'border-emerald-400 bg-[#0c1f16] text-white hover:border-[#00ff88] hover:text-[#00ff88]'
                    : 'cursor-not-allowed border-zinc-700 bg-[#040706] text-zinc-500 shadow-inner'
                  }`}
              >
                <Power className="h-9 w-9" />
                <span className="mt-2 font-mono text-xs font-bold uppercase tracking-wider">
                  {busy
                    ? 'Working'
                    : isTunnelConnected
                      ? 'Disconnect'
                      : canConnectLocally
                        ? 'Connect'
                        : 'Locked'}
                </span>
              </button>

              {actionError && (
                <p className="mt-3 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-center text-xs text-red-300">
                  {actionError}
                </p>
              )}

              {actionNotice && (
                <p className="mt-3 rounded-lg border border-[#00ff88]/40 bg-[#00ff88]/10 px-3 py-2 text-center text-xs text-emerald-200">
                  {actionNotice}
                </p>
              )}

              <p className="mt-4 text-center text-xs text-zinc-400">
                Target Node:{' '}
                <span className="font-semibold text-white">
                  {selectedNode.country} ({selectedNode.city})
                </span>{' '}
                —{' '}
                <span className="font-mono text-amber-300">
                  {selectedNode.status === 'online' ? 'Online' : 'Not Deployed'}
                </span>
              </p>

              {!isAuthenticated ? (
                <Link
                  to="/login"
                  className="mt-3 rounded-lg bg-[#00ff88]/15 px-3 py-1.5 font-mono text-xs text-[#00ff88] hover:bg-[#00ff88]/25"
                >
                  Sign in to register device keys →
                </Link>
              ) : (
                <Link
                  to="/dashboard/devices"
                  className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-[#00ff88]/15 px-3 py-1.5 font-mono text-xs text-[#00ff88] hover:bg-[#00ff88]/25"
                >
                  <Laptop className="h-3.5 w-3.5" />
                  {devices.length} Active Device Key(s) · Manage →
                </Link>
              )}
            </div>

            {/* Real Telemetry Readouts */}
            <div className="grid grid-cols-2 gap-3 font-mono text-xs">
              <div className="rounded-xl border border-emerald-500/15 bg-[#040706] p-3">
                <div className="flex items-center justify-between text-zinc-500">
                  <span className="inline-flex items-center gap-1.5">
                    <Globe className="h-3.5 w-3.5" />
                    Public IP
                  </span>
                  {daemon?.daemon_online && (
                    <button
                      type="button"
                      onClick={() => void handleCheckPublicIp()}
                      className="text-[10px] text-[#00ff88] hover:underline"
                    >
                      Verify
                    </button>
                  )}
                </div>
                <div className="mt-1 truncate text-sm font-semibold text-zinc-200">
                  {publicIpInfo
                    ? `${publicIpInfo.ip}${publicIpInfo.viaTunnel ? ' (VPN)' : ' (Direct)'}`
                    : activeDeviceForNode
                      ? activeDeviceForNode.assigned_ip
                      : 'Tunnel Inactive'}
                </div>
              </div>

              <div className="rounded-xl border border-emerald-500/15 bg-[#040706] p-3">
                <div className="flex items-center gap-1.5 text-zinc-500">
                  <Activity className="h-3.5 w-3.5" />
                  Node Load
                </div>
                <div className="mt-1 text-sm font-semibold text-zinc-200">
                  {selectedNode.loadPercent !== null ? `${selectedNode.loadPercent}%` : '-- ms'}
                </div>
              </div>

              <div className="rounded-xl border border-emerald-500/15 bg-[#040706] p-3">
                <div className="flex items-center gap-1.5 text-zinc-500">
                  <ArrowDown className="h-3.5 w-3.5 text-emerald-400" />
                  Download
                </div>
                <div className="mt-1 text-sm font-semibold text-zinc-200">
                  {activeDeviceForNode ? `${activeDeviceForNode.rx_bytes} B` : '0 B/s'}
                </div>
              </div>

              <div className="rounded-xl border border-emerald-500/15 bg-[#040706] p-3">
                <div className="flex items-center gap-1.5 text-zinc-500">
                  <ArrowUp className="h-3.5 w-3.5 text-[#00ff88]" />
                  Upload
                </div>
                <div className="mt-1 text-sm font-semibold text-zinc-200">
                  {activeDeviceForNode ? `${activeDeviceForNode.tx_bytes} B` : '0 B/s'}
                </div>
              </div>

              <div className="col-span-2 flex items-center justify-between rounded-xl border border-emerald-500/15 bg-[#040706] p-3">
                <span className="inline-flex items-center gap-1.5 text-zinc-500">
                  <Clock className="h-3.5 w-3.5" />
                  Connection Duration
                </span>
                <span className="text-sm font-semibold text-zinc-200">
                  {formatDuration(daemon?.uptime_seconds ?? 0)}
                </span>
              </div>
            </div>
          </div>

          {/* Real API & Local Engine Probes */}
          <div className="space-y-3 rounded-2xl border border-emerald-500/20 bg-[#08120e] p-5 font-mono text-xs">
            <div className="flex items-center justify-between text-zinc-300">
              <span className="inline-flex items-center gap-2 font-semibold">
                {health.status === 'online' ? (
                  <Wifi className="h-4 w-4 text-[#00ff88]" />
                ) : (
                  <WifiOff className="h-4 w-4 text-amber-400" />
                )}
                Control Plane API
              </span>
              <span className={health.status === 'online' ? 'text-[#00ff88]' : 'text-amber-300'}>
                {health.status.toUpperCase()}
              </span>
            </div>
            <p className="text-zinc-400">{health.detail}</p>

            <div className="border-t border-emerald-500/15 pt-3">
              <div className="flex items-center justify-between text-zinc-300">
                <span className="inline-flex items-center gap-2 font-semibold">
                  <Cpu className="h-4 w-4 text-[#00ff88]" />
                  Local App Engine (:41990)
                </span>
                <span className={daemon?.daemon_online ? 'text-[#00ff88]' : 'text-amber-300'}>
                  {daemon?.daemon_online ? 'RUNNING' : 'OFFLINE'}
                </span>
              </div>
              {daemon?.daemon_online ? (
                <div className="mt-1.5 space-y-2 text-[11px] text-zinc-400">
                  <div>
                    Binaries: xray={daemon.installed_binaries.xray ? 'ready' : 'missing'} · sslocal=
                    {daemon.installed_binaries.sslocal ? 'ready' : 'missing'} · wg=
                    {daemon.installed_binaries.wg ? 'ready' : 'missing'}
                  </div>
                  {!daemon.installed_binaries.xray && (
                    <div className="space-y-2">
                      <button
                        type="button"
                        disabled={
                          installingXray ||
                          daemon.installer?.state === 'downloading' ||
                          daemon.installer?.state === 'extracting'
                        }
                        onClick={() => void handleInstallXray()}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#00ff88] px-3 py-1.5 font-mono text-[11px] font-bold text-[#040706] transition hover:bg-emerald-300 disabled:opacity-60"
                      >
                        {daemon.installer?.state === 'downloading' ||
                          daemon.installer?.state === 'extracting'
                          ? `${daemon.installer.message} (${daemon.installer.percent}%)`
                          : installingXray
                            ? 'Starting Xray Installer...'
                            : 'Install Xray Engine (One-Click)'}
                      </button>
                      {(daemon.installer?.state === 'downloading' ||
                        daemon.installer?.state === 'extracting') && (
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
                            <div
                              className="h-full bg-[#00ff88] transition-all"
                              style={{ width: `${daemon.installer.percent}%` }}
                            />
                          </div>
                        )}
                    </div>
                  )}
                  {daemon.socks_proxy && (
                    <div className="inline-flex items-center gap-1 text-[#00ff88]">
                      <ShieldCheck className="h-3.5 w-3.5" />
                      Active Local Tunnel: SOCKS5 {daemon.socks_proxy} · HTTP {daemon.http_proxy}
                    </div>
                  )}
                </div>
              ) : (
                <div className="mt-1.5 space-y-2 text-[11px] text-zinc-400">
                  <p>
                    Download and run the <strong className="text-zinc-200">SILENT VPN Client</strong> to enable
                    1-click auto-connect, local keygen, and real IP checks.
                  </p>
                  <Link
                    to="/download"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#00ff88]/15 px-2.5 py-1 text-[11px] font-semibold text-[#00ff88] hover:bg-[#00ff88]/25"
                  >
                    Download SILENT VPN App →
                  </Link>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right: Map + Country Selector */}
        <div className="space-y-6 lg:col-span-7">
          <WorldMap
            locations={servers}
            selectedId={selectedNode.id}
            onSelect={(loc) => setSelectedNode(loc)}
          />

          <div className="rounded-2xl border border-emerald-500/20 bg-[#08120e] p-5">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-sm font-bold text-white">
                <Server className="h-4 w-4 text-[#00ff88]" />
                Exit Locations Registry (VM / Server Nodes)
              </h2>
              <span className="font-mono text-xs text-zinc-500">
                {onlineCount} / {servers.length} Online
              </span>
            </div>

            <div className="divide-y divide-emerald-500/10">
              {servers.map((loc) => {
                const active = loc.id === selectedNode.id;
                return (
                  <button
                    key={loc.id}
                    type="button"
                    onClick={() => setSelectedNode(loc)}
                    className={`flex w-full items-center justify-between px-3 py-3 text-left transition ${active ? 'rounded-xl bg-[#00ff88]/10' : 'hover:bg-[#0c1a14]'
                      }`}
                  >
                    <div>
                      <div className="text-sm font-semibold text-white">
                        {loc.country}{' '}
                        <span className="text-xs font-normal text-zinc-400">· {loc.city}</span>
                      </div>
                      <div className="font-mono text-[11px] text-zinc-500">
                        {loc.id} · Tier: {loc.tier.toUpperCase()} · TCP 443 REALITY / SS2022 / WG
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-mono text-xs text-zinc-500">
                        {loc.loadPercent !== null ? `${loc.loadPercent}% load` : '-- ms'}
                      </span>
                      <StatusBadge
                        tone={loc.status === 'online' ? 'online' : 'planned'}
                        label={loc.status === 'online' ? 'Online' : 'Planned'}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </DashboardLayout>
  );
};
