import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  KeyRound,
  Laptop,
  Plus,
  QrCode,
  ShieldCheck,
  Smartphone,
  Trash2,
  Zap,
} from 'lucide-react';
import QRCode from 'qrcode';
import { DashboardLayout } from '../components/DashboardLayout';
import { StatusBadge } from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { PLANNED_SERVER_LOCATIONS } from '../data/vpnCatalog';
import {
  fetchDeviceConfig,
  fetchFastestServer,
  fetchMyDevices,
  fetchServers,
  registerNewDevice,
  revokeMyDevice,
} from '../services/apiClient';
import { generateKeyViaLocalDaemon } from '../services/localDaemonClient';
import type {
  DeviceRecord,
  ServerLocation,
  TransportMode,
  WireGuardConfigPayload,
} from '../types/vpn';
import { generateWireGuardKeyPair } from '../utils/wireguardKeys';

const TRANSPORT_OPTIONS: Array<{ value: TransportMode; label: string; hint: string }> = [
  {
    value: 'vless-reality',
    label: 'VLESS + REALITY (TCP 443 · Anti-DPI)',
    hint: 'Mimics Chrome TLS 1.3 on TCP 443 with xtls-rprx-vision to resist DPI/SNI blocking.',
  },
  {
    value: 'shadowsocks-2022',
    label: 'Shadowsocks-2022 (2022-blake3-aes-256-gcm)',
    hint: 'AEAD replay-resistant encrypted stream with per-device PSK.',
  },
  {
    value: 'wireguard-over-tls443',
    label: 'WireGuard over TCP 443 REALITY',
    hint: 'Encapsulates WireGuard tunnel packets inside a TCP 443 REALITY carrier.',
  },
  {
    value: 'wireguard',
    label: 'WireGuard Native (UDP 51820)',
    hint: 'Lowest latency in-kernel UDP tunnel for open networks.',
  },
];

export const DevicesPage: React.FC = () => {
  const { user, accessToken, isAuthenticated } = useAuth();
  const hasProAccess = Boolean(user && (user.role === 'admin' || user.plan_tier === 'premium'));
  const [devices, setDevices] = useState<DeviceRecord[]>([]);
  const [servers, setServers] = useState<ServerLocation[]>(PLANNED_SERVER_LOCATIONS);
  const [deviceName, setDeviceName] = useState('');
  const [platform, setPlatform] = useState<'linux' | 'windows' | 'android' | 'macos' | 'other'>('linux');
  const [transportMode, setTransportMode] = useState<TransportMode>('vless-reality');
  const [serverId, setServerId] = useState('in-bom-01');
  const [localPrivateKeys, setLocalPrivateKeys] = useState<Record<number, string>>({});
  const [activeConfig, setActiveConfig] = useState<WireGuardConfigPayload | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [copiedUri, setCopiedUri] = useState(false);
  const [searchParams] = useSearchParams();
  const isAndroidQuickFocus = searchParams.get('quick') === 'android';
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!activeConfig) {
      setQrDataUrl(null);
      return;
    }
    const textForQr = activeConfig.share_uri || activeConfig.config_text;
    if (!textForQr) {
      setQrDataUrl(null);
      return;
    }
    let cancelled = false;
    QRCode.toDataURL(textForQr, {
      width: 220,
      margin: 2,
      color: { dark: '#040706', light: '#ffffff' },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [activeConfig]);

  const loadData = async () => {
    if (!accessToken) return;
    try {
      const [devs, srvs] = await Promise.all([fetchMyDevices(accessToken), fetchServers()]);
      setDevices(devs);
      if (srvs.length > 0) {
        setServers(srvs);
        const onlineNode = srvs.find((s) => s.status === 'online');
        if (onlineNode) setServerId(onlineNode.id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load devices.');
    }
  };

  useEffect(() => {
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken]);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessToken) return;
    setError(null);
    setNotice(null);

    if (deviceName.trim().length < 2) {
      setError('Enter a device name (e.g., Ubuntu ThinkPad or Pixel 9).');
      return;
    }

    setBusy(true);
    try {
      const daemonPub = await generateKeyViaLocalDaemon();
      const kp = daemonPub ? null : generateWireGuardKeyPair();
      const publicKey = daemonPub ?? kp!.publicKey;

      const created = await registerNewDevice(accessToken, {
        device_name: deviceName.trim(),
        platform,
        transport_mode: transportMode,
        server_id: serverId,
        public_key: publicKey,
      });
      if (kp) {
        setLocalPrivateKeys((prev) => ({ ...prev, [created.id]: kp.privateKey }));
      }
      setDeviceName('');
      setNotice(
        daemonPub
          ? `Registered '${created.device_name}' (${created.transport_mode}) with IP ${created.assigned_ip}. Private key saved securely inside ~/.silentvpn/keys/ for one-click Connect.`
          : `Registered '${created.device_name}' (${created.transport_mode}) with IP ${created.assigned_ip}. Private key stayed strictly in browser memory.`
      );
      await loadData();
      const cfg = await fetchDeviceConfig(accessToken, created.id, created.transport_mode);
      setActiveConfig(cfg);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Device registration failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleInspectConfig = async (deviceId: number, mode?: TransportMode) => {
    if (!accessToken) return;
    setError(null);
    try {
      const cfg = await fetchDeviceConfig(accessToken, deviceId, mode);
      setActiveConfig(cfg);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not fetch device configuration.');
    }
  };

  const handleRevoke = async (deviceId: number) => {
    if (!accessToken) return;
    setError(null);
    try {
      await revokeMyDevice(accessToken, deviceId);
      setNotice(`Device #${deviceId} revoked across WireGuard, VLESS-REALITY, and Shadowsocks-2022.`);
      if (activeConfig?.device_id === deviceId) setActiveConfig(null);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revoke device.');
    }
  };

  const renderDownloadConfigText = (cfg: WireGuardConfigPayload): string => {
    const priv = localPrivateKeys[cfg.device_id];
    if (!priv) return cfg.config_text;
    return cfg.config_text.replace('<INSERT_LOCAL_DEVICE_PRIVATE_KEY>', priv);
  };

  const handleAndroidQuickConnect = async (mode: 'vless-reality' | 'shadowsocks-2022' | 'wireguard' = 'vless-reality') => {
    if (!accessToken) return;
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const targetNode = await fetchFastestServer(accessToken);
      const activeDevs = devices.filter((d) => !d.is_revoked);
      if (!hasProAccess && activeDevs.length >= 1) {
        await revokeMyDevice(accessToken, activeDevs[0].id);
      }
      const kp = generateWireGuardKeyPair();
      const created = await registerNewDevice(accessToken, {
        device_name: `Android-Quick (${targetNode.countryCode})`,
        platform: 'android',
        transport_mode: mode,
        server_id: targetNode.id,
        public_key: kp.publicKey,
      });
      setLocalPrivateKeys((prev) => ({ ...prev, [created.id]: kp.privateKey }));
      const cfg = await fetchDeviceConfig(accessToken, created.id, mode);
      setActiveConfig(cfg);
      setNotice(
        `Android ready on ${targetNode.country} (${targetNode.city}) using ${mode}. Scan the QR code or tap Open in v2rayNG / Download Config.`
      );
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Android quick connect failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleCopyConfig = async (cfg: WireGuardConfigPayload) => {
    const val = cfg.share_uri || renderDownloadConfigText(cfg);
    try {
      await navigator.clipboard.writeText(val);
      setCopiedUri(true);
      window.setTimeout(() => setCopiedUri(false), 2000);
    } catch {
      setError('Clipboard permission unavailable; copy the config text below manually.');
    }
  };

  const downloadConfFile = (cfg: WireGuardConfigPayload) => {
    const text = renderDownloadConfigText(cfg);
    const ext =
      cfg.transport_mode === 'vless-reality' || cfg.transport_mode === 'shadowsocks-2022'
        ? 'json'
        : 'conf';
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `silentvpn-${cfg.server_id}-${cfg.transport_mode}-dev${cfg.device_id}.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <DashboardLayout
      title="Connected Devices & Stealth Transport Keys"
      subtitle="Generate Curve25519 keys locally, pick an Anti-DPI transport (REALITY TCP-443 / SS2022 / WireGuard), and manage devices."
      apiOnline={isAuthenticated}
    >
      {!isAuthenticated ? (
        <div className="glow-card rounded-2xl border border-emerald-500/20 bg-[#08120e] p-10 text-center">
          <KeyRound className="mx-auto h-10 w-10 text-[#00ff88]" />
          <h2 className="mt-4 text-xl font-bold text-white">Sign In Required to Manage Device Keys</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-zinc-400">
            Authenticate with your SILENT VPN account to register Curve25519 public keys and
            generate VLESS-REALITY / Shadowsocks-2022 / WireGuard configs.
          </p>
          <div className="mt-6 flex justify-center gap-3">
            <Link
              to="/login"
              className="rounded-xl bg-[#00ff88] px-5 py-2.5 text-sm font-bold text-[#040706] hover:bg-emerald-300"
            >
              Sign In
            </Link>
            <Link
              to="/register"
              className="rounded-xl border border-emerald-500/35 px-5 py-2.5 text-sm font-semibold text-white"
            >
              Create Account
            </Link>
          </div>
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          <div className="space-y-6 lg:col-span-7">
            {/* 1-Tap Android Quick Connect & QR Provisioning */}
            <div
              className={`glow-card rounded-2xl border p-6 ${
                isAndroidQuickFocus
                  ? 'border-[#00ff88] bg-[#0a1c14]'
                  : 'border-emerald-500/25 bg-[#08120e]'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-base font-bold text-white">
                  <Smartphone className="h-5 w-5 text-[#00ff88]" />
                  Android 1-Tap Connect &amp; QR Setup
                </h2>
                <StatusBadge tone="online" label="Instant Mobile Provisioning" />
              </div>
              <p className="mt-2 text-xs leading-relaxed text-zinc-300">
                Automatically picks your fastest allowed server, generates a local Curve25519 key,
                and renders a scannable QR code + direct URI for <strong>v2rayNG</strong>,{' '}
                <strong>NekoBox</strong>, or <strong>WireGuard Android</strong>.
              </p>
              <div className="mt-4 flex flex-wrap gap-2.5">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleAndroidQuickConnect('vless-reality')}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#00ff88] px-4 py-2 text-xs font-bold text-[#040706] hover:bg-emerald-300 disabled:opacity-60"
                >
                  <Zap className="h-3.5 w-3.5" />
                  1-Tap Android QR (VLESS + REALITY)
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleAndroidQuickConnect('shadowsocks-2022')}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/35 bg-[#040706] px-3.5 py-2 text-xs font-semibold text-emerald-200 hover:border-[#00ff88] disabled:opacity-60"
                >
                  <QrCode className="h-3.5 w-3.5" />
                  Shadowsocks-2022 QR
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleAndroidQuickConnect('wireguard')}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/35 bg-[#040706] px-3.5 py-2 text-xs font-semibold text-zinc-200 hover:border-[#00ff88] disabled:opacity-60"
                >
                  WireGuard Android (.conf)
                </button>
              </div>
            </div>

            <form
              onSubmit={(e) => void handleRegister(e)}
              className="glow-card space-y-4 rounded-2xl border border-emerald-500/25 bg-[#08120e] p-6"
            >
              <h2 className="flex items-center gap-2 text-base font-bold text-white">
                <Plus className="h-4 w-4 text-[#00ff88]" />
                Generate Local Keypair &amp; Register Device
              </h2>

              <div className="grid gap-3 sm:grid-cols-2">
                <input
                  type="text"
                  value={deviceName}
                  onChange={(e) => setDeviceName(e.target.value)}
                  placeholder="Device Name (e.g. ThinkPad)"
                  className="rounded-xl border border-emerald-500/25 bg-[#040706] px-3.5 py-2.5 text-sm text-white placeholder-zinc-600 focus:border-[#00ff88] focus:outline-none"
                />
                <select
                  value={platform}
                  onChange={(e) =>
                    setPlatform(e.target.value as 'linux' | 'windows' | 'android' | 'macos' | 'other')
                  }
                  className="rounded-xl border border-emerald-500/25 bg-[#040706] px-3.5 py-2.5 text-sm text-white focus:border-[#00ff88] focus:outline-none"
                >
                  <option value="linux">Linux</option>
                  <option value="windows">Windows</option>
                  <option value="android">Android</option>
                  <option value="macos">macOS</option>
                </select>
                <select
                  value={serverId}
                  onChange={(e) => setServerId(e.target.value)}
                  className="rounded-xl border border-emerald-500/25 bg-[#040706] px-3.5 py-2.5 text-sm text-white focus:border-[#00ff88] focus:outline-none"
                >
                  {servers.map((srv) => {
                    const locked = srv.tier === 'premium' && !hasProAccess;
                    return (
                      <option key={srv.id} value={srv.id} disabled={locked}>
                        {srv.country} ({srv.tier.toUpperCase()}
                        {locked ? ' · Pro Required' : ''})
                      </option>
                    );
                  })}
                </select>
                <select
                  value={transportMode}
                  onChange={(e) => setTransportMode(e.target.value as TransportMode)}
                  className="rounded-xl border border-emerald-500/25 bg-[#040706] px-3.5 py-2.5 text-sm text-white focus:border-[#00ff88] focus:outline-none"
                >
                  {TRANSPORT_OPTIONS.map((opt) => {
                    const locked = opt.value === 'wireguard-over-tls443' && !hasProAccess;
                    return (
                      <option key={opt.value} value={opt.value} disabled={locked}>
                        {opt.label}
                        {locked ? ' (Pro Required)' : ''}
                      </option>
                    );
                  })}
                </select>
              </div>

              <p className="font-mono text-[11px] text-zinc-400">
                {TRANSPORT_OPTIONS.find((o) => o.value === transportMode)?.hint}
              </p>

              {error && (
                <div className="flex items-start gap-2 rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-300">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              {notice && (
                <div className="flex items-start gap-2 rounded-xl border border-[#00ff88]/35 bg-[#00ff88]/10 p-3 text-xs text-emerald-200">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#00ff88]" />
                  <span>{notice}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center gap-2 rounded-xl bg-[#00ff88] px-5 py-2.5 text-xs font-bold uppercase tracking-wider text-[#040706] hover:bg-emerald-300 disabled:opacity-60"
              >
                <KeyRound className="h-4 w-4" />
                {busy ? 'Generating & Registering...' : 'Generate Keypair & Register'}
              </button>
            </form>

            <div className="glow-card rounded-2xl border border-emerald-500/20 bg-[#08120e] p-6">
              <div className="mb-4 flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-base font-bold text-white">
                  <Laptop className="h-5 w-5 text-[#00ff88]" />
                  Registered Devices ({devices.length})
                </h2>
                <StatusBadge tone="guarded" label="Multi-Transport IPAM" />
              </div>

              {devices.length === 0 ? (
                <p className="py-6 text-center text-sm text-zinc-400">
                  No devices registered yet. Generate a local keypair above to assign credentials.
                </p>
              ) : (
                <div className="space-y-3">
                  {devices.map((dev) => (
                    <div
                      key={dev.id}
                      className="flex flex-col justify-between gap-3 rounded-xl border border-emerald-500/15 bg-[#040706] p-4 sm:flex-row sm:items-center"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-white">{dev.device_name}</span>
                          <StatusBadge
                            tone={dev.is_revoked ? 'offline' : 'online'}
                            label={dev.is_revoked ? 'Revoked' : dev.transport_mode}
                          />
                        </div>
                        <div className="mt-1 font-mono text-xs text-zinc-400">
                          IP: <span className="text-[#00ff88]">{dev.assigned_ip}</span> · Node:{' '}
                          {dev.server_id} · {dev.platform}
                        </div>
                        <div className="truncate font-mono text-[11px] text-zinc-500">
                          PubKey: {dev.public_key}
                        </div>
                      </div>

                      {!dev.is_revoked && (
                        <div className="flex shrink-0 flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => void handleInspectConfig(dev.id, 'vless-reality')}
                            className="rounded-lg border border-emerald-500/30 px-2.5 py-1.5 font-mono text-[11px] text-[#00ff88] hover:border-[#00ff88]"
                          >
                            REALITY
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleInspectConfig(dev.id, 'shadowsocks-2022')}
                            className="rounded-lg border border-emerald-500/30 px-2.5 py-1.5 font-mono text-[11px] text-emerald-300 hover:border-[#00ff88]"
                          >
                            SS2022
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleInspectConfig(dev.id, 'wireguard')}
                            className="rounded-lg border border-emerald-500/30 px-2.5 py-1.5 font-mono text-[11px] text-zinc-300 hover:border-[#00ff88]"
                          >
                            WG
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleRevoke(dev.id)}
                            className="inline-flex items-center gap-1 rounded-lg border border-red-500/35 px-2.5 py-1.5 font-mono text-[11px] text-red-300 hover:bg-red-500/10"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Revoke
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="space-y-6 lg:col-span-5">
            {activeConfig ? (
              <div className="glow-card rounded-2xl border border-[#00ff88]/35 bg-[#08120e] p-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-mono text-xs font-bold uppercase tracking-wider text-[#00ff88]">
                    {activeConfig.transport_mode} Config
                  </h2>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void handleCopyConfig(activeConfig)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/35 bg-[#040706] px-3 py-1.5 text-xs font-semibold text-emerald-200 hover:border-[#00ff88]"
                    >
                      {copiedUri ? <Check className="h-3.5 w-3.5 text-[#00ff88]" /> : <Copy className="h-3.5 w-3.5" />}
                      {copiedUri ? 'Copied!' : activeConfig.share_uri ? 'Copy URI' : 'Copy'}
                    </button>
                    <button
                      type="button"
                      onClick={() => downloadConfFile(activeConfig)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#00ff88] px-3 py-1.5 text-xs font-bold text-[#040706] hover:bg-emerald-300"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Download
                    </button>
                  </div>
                </div>
                <p className="mt-2 text-xs text-amber-300">{activeConfig.notice}</p>
                {qrDataUrl && (
                  <div className="mt-4 flex flex-col items-center rounded-xl border border-emerald-500/25 bg-white p-3">
                    <img
                      src={qrDataUrl}
                      alt="Scannable Android VPN Config QR Code"
                      className="h-44 w-44"
                    />
                    <span className="mt-1 font-mono text-[10px] font-semibold text-zinc-700">
                      Scan with v2rayNG / NekoBox / WireGuard Android
                    </span>
                  </div>
                )}
                {activeConfig.share_uri && (
                  <div className="mt-3 space-y-2">
                    <div className="rounded-xl border border-emerald-500/20 bg-[#040706] p-3 font-mono text-[11px] break-all text-emerald-300">
                      {activeConfig.share_uri}
                    </div>
                    <a
                      href={`v2rayng://install-config?url=${encodeURIComponent(activeConfig.share_uri)}`}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#00ff88]/40 bg-[#00ff88]/10 px-3 py-1.5 font-mono text-[11px] font-semibold text-[#00ff88] hover:bg-[#00ff88]/20"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      Open Directly in v2rayNG (Android)
                    </a>
                  </div>
                )}
                <pre className="mt-4 max-h-96 overflow-auto rounded-xl border border-emerald-500/20 bg-[#040706] p-4 font-mono text-xs leading-relaxed text-emerald-200">
                  {renderDownloadConfigText(activeConfig)}
                </pre>
              </div>
            ) : (
              <div className="rounded-2xl border border-emerald-500/20 bg-[#08120e] p-6">
                <div className="flex items-center gap-2 font-mono text-xs uppercase tracking-wider text-[#00ff88]">
                  <ShieldCheck className="h-4 w-4" />
                  Anti-DPI Multi-Transport Flow
                </div>
                <ol className="mt-4 space-y-3 text-xs leading-relaxed text-zinc-300">
                  <li>
                    <strong className="text-white">1. VLESS + REALITY (TCP 443):</strong> Uses Chrome
                    uTLS handshake mimicry + xtls-rprx-vision with zero server TLS certificate.
                  </li>
                  <li>
                    <strong className="text-white">2. Shadowsocks-2022:</strong> AEAD 256-bit key
                    per device with strict replay protection.
                  </li>
                  <li>
                    <strong className="text-white">3. WireGuard / WG-over-TLS443:</strong> Private
                    keys remain strictly on your device.
                  </li>
                </ol>
              </div>
            )}
          </div>
        </div>
      )}
    </DashboardLayout>
  );
};
