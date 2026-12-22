import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Cpu,
  Download,
  Eye,
  EyeOff,
  Globe,
  HardDrive,
  KeyRound,
  Lock,
  LogOut,
  Power,
  RefreshCw,
  Search,
  Server,
  Settings,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Trash2,
  UserCheck,
  UserPlus,
  Wifi,
  Zap,
} from 'lucide-react';
import { SilentLogo } from '@web/components/SilentLogo';
import {
  ForgotPasswordFlow,
  type OtpDispatchResponse,
  type OtpVerifyResponse,
} from '@web/components/ForgotPasswordFlow';
import { WorldMap } from '@web/components/WorldMap';
import { PLANNED_SERVER_LOCATIONS } from '@web/data/vpnCatalog';
import type {
  AdminOverview,
  AuthSession,
  DeviceRecord,
  DnsProtectionMode,
  ServerLocation,
  SubscriptionStatus,
  TransportMode,
  UserProfile,
} from '@web/types/vpn';

declare const __SILENT_DEFAULT_API__: string;

interface DesktopEngineStatus {
  daemon_online: boolean;
  platform: string;
  is_admin: boolean;
  tunnel_state: 'disconnected' | 'connected';
  tun_active: boolean;
  tun_interface_connected: boolean;
  tun_available: boolean;
  conflicting_vpns: string[];
  active_device_id: number | null;
  active_server_id: string | null;
  active_transport: TransportMode | null;
  endpoint: string | null;
  assigned_ip: string | null;
  uptime_seconds: number;
  socks_proxy: string | null;
  http_proxy: string | null;
  system_proxy_enabled: boolean;
  wireguard_active?: boolean;
  kill_switch_enabled?: boolean;
  kill_switch_engaged?: boolean;
  auto_reconnect?: boolean;
  reconnecting?: boolean;
  reconnect_attempt?: number;
  mtu?: number;
  ipv6_mode?: 'block_leak' | 'dual';
  installed_binaries: {
    xray: string | null;
    singbox: string | null;
    wintun: boolean;
    sslocal: string | null;
    wg: string | null;
  };
  installer: {
    state: 'idle' | 'downloading' | 'extracting' | 'ready' | 'error';
    percent: number;
    message: string;
  };
  tun_installer: {
    state: 'idle' | 'downloading' | 'extracting' | 'ready' | 'error';
    percent: number;
    message: string;
  };
  last_error: string | null;
  recent_logs: string[];
}

interface VaultAccount {
  fullName: string;
  email: string;
  planTier: string;
  password: string;
}

interface DesktopVault {
  autoLogin: boolean;
  lastEmail: string;
  accounts: VaultAccount[];
}

interface NetworkDiagnosticsIssue {
  code: string;
  severity: 'blocker' | 'warning' | 'info';
  title: string;
  detail: string;
}

interface ApplicationCompatItem {
  id: string;
  name: string;
  category: string;
  via: 'tunnel' | 'tun' | 'direct';
  latency_ms: number;
  status: 'ok' | 'degraded' | 'blocked_or_unreachable';
  root_cause: string;
  detail: string;
}

interface NetworkDiagnosticsReport {
  timestamp: string;
  tunnel_context: {
    tunnel_state: string;
    mode: 'tun' | 'proxy' | 'direct';
    mtu: number;
    ipv6_mode: string;
  };
  issues: NetworkDiagnosticsIssue[];
  checks: {
    captive_portal: { status: string; detected: boolean; latency_ms: number; portal_url?: string; detail: string };
    dns: { status: string; latency_ms: number; resolver_mode: string; detail: string };
    control_plane: { status: string; latency_ms?: number; detail: string };
    vpn_endpoint: { status: string; latency_ms?: number; detail: string };
    tcp_baseline: { ok: boolean; latency_ms: number; error: string | null };
    udp: { status: string; udp_supported: boolean; server: string; latency_ms: number; detail: string };
    mtu: { status: string; recommended_mtu: number; packet_loss_percent: number | null; avg_rtt_ms: number | null; detail: string };
    ipv4_ipv6: { status: string; host_global_ipv6_count: number; tunnel_ipv6_shield: boolean; detail: string };
  };
  applications: ApplicationCompatItem[];
}

interface SilentDesktopBridge {
  getStatus: () => Promise<DesktopEngineStatus>;
  keygen: () => Promise<string>;
  hasKey: (pubKey: string) => Promise<boolean>;
  installXray: () => Promise<DesktopEngineStatus>;
  installTun: () => Promise<DesktopEngineStatus>;
  relaunchAdmin: () => Promise<boolean>;
  connect: (payload: {
    apiBaseUrl: string;
    accessToken: string;
    deviceId: number;
    devicePublicKey: string;
    transportMode: TransportMode;
    dnsMode: DnsProtectionMode;
    routeSystemProxy: boolean;
    tunnelMode: 'tun' | 'proxy';
    mtu?: number;
    ipv6Mode?: 'block_leak' | 'dual';
    killSwitch?: boolean;
    autoReconnect?: boolean;
  }) => Promise<DesktopEngineStatus>;
  disconnect: () => Promise<DesktopEngineStatus>;
  publicIp: () => Promise<{ public_ip: string; via_tunnel: boolean }>;
  diagnose: (payload: {
    apiBaseUrl: string;
    accessToken?: string;
    serverEndpointHost?: string | null;
    serverPort?: number;
    serverStatus?: string;
    serverId?: string;
  }) => Promise<NetworkDiagnosticsReport>;
  loadVault: () => Promise<DesktopVault>;
  saveVault: (payload: {
    email: string;
    password?: string;
    fullName?: string;
    planTier?: string;
    autoLogin?: boolean;
  }) => Promise<DesktopVault>;
  setAutoLogin: (enabled: boolean) => Promise<DesktopVault>;
  removeVaultAccount: (email: string) => Promise<DesktopVault>;
  onStatus: (cb: (data: DesktopEngineStatus) => void) => () => void;
}

declare global {
  interface Window {
    silentDesktop?: SilentDesktopBridge;
  }
}

const TOKEN_STORAGE_KEY = 'silent_desktop_auth_v1';
const API_URL_STORAGE_KEY = 'silent_desktop_api_url_v1';

type DesktopServerLocation = ServerLocation & {
  realityPort?: number;
  shadowsocksPort?: number;
};

function normalizeServer(raw: Record<string, unknown>): DesktopServerLocation {
  return {
    id: String(raw.id ?? ''),
    country: String(raw.country ?? ''),
    city: String(raw.city ?? ''),
    countryCode: String(raw.countryCode ?? raw.country_code ?? 'XX'),
    regionLabel: String(raw.regionLabel ?? raw.region_label ?? 'Global'),
    tier: raw.tier === 'premium' ? 'premium' : 'free',
    status: (raw.status as ServerLocation['status']) ?? 'planned',
    protocol: 'WireGuard',
    endpointHost: (raw.endpointHost ?? raw.endpoint_host ?? null) as string | null,
    listenPort: typeof raw.listenPort === 'number' ? raw.listenPort : typeof raw.listen_port === 'number' ? raw.listen_port : undefined,
    realityPort: typeof raw.realityPort === 'number' ? raw.realityPort : typeof raw.reality_port === 'number' ? raw.reality_port : undefined,
    shadowsocksPort: typeof raw.shadowsocksPort === 'number' ? raw.shadowsocksPort : typeof raw.shadowsocks_port === 'number' ? raw.shadowsocks_port : undefined,
    latencyMs: typeof raw.latencyMs === 'number' ? raw.latencyMs : typeof raw.latency_ms === 'number' ? raw.latency_ms : null,
    loadPercent: typeof raw.loadPercent === 'number' ? raw.loadPercent : typeof raw.load_percent === 'number' ? raw.load_percent : null,
    activePeers: typeof raw.activePeers === 'number' ? raw.activePeers : typeof raw.active_peers === 'number' ? raw.active_peers : undefined,
    mapX: typeof raw.mapX === 'number' ? raw.mapX : typeof raw.map_x === 'number' ? raw.map_x : 500,
    mapY: typeof raw.mapY === 'number' ? raw.mapY : typeof raw.map_y === 'number' ? raw.map_y : 220,
    notes: String(raw.notes ?? ''),
  };
}

function formatDuration(totalSec: number): string {
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function parseJwtExpMs(token: string | null | undefined): number | null {
  if (!token) return null;
  try {
    const parts = token.split('.');
    if (parts.length < 2) return null;
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = JSON.parse(atob(b64)) as { exp?: number };
    return typeof json.exp === 'number' ? json.exp * 1000 : null;
  } catch {
    return null;
  }
}

async function apiJson<T>(
  baseUrl: string,
  path: string,
  options: RequestInit = {},
  token?: string | null
): Promise<T> {
  const headers = new Headers(options.headers || {});
  headers.set('Accept', 'application/json');
  if (options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  const url = `${baseUrl.replace(/\/+$/, '')}${path}`;
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 15000);
  let res: Response;
  try {
    res = await fetch(url, { ...options, headers, signal: controller.signal });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ApiError(0, `Request to ${baseUrl} timed out.`);
    }
    throw new ApiError(0, `Unable to reach Control Plane at ${baseUrl}.`);
  } finally {
    window.clearTimeout(timer);
  }
  const text = await res.text();
  let parsed: Record<string, unknown> = {};
  try {
    parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    parsed = {};
  }
  if (!res.ok) {
    const firstDetail =
      Array.isArray(parsed.detail) &&
      parsed.detail[0] &&
      typeof (parsed.detail[0] as { msg?: unknown }).msg === 'string'
        ? String((parsed.detail[0] as { msg: string }).msg).replace(/^Value error,\s*/i, '')
        : null;
    const msg =
      (typeof parsed.detail === 'string' && parsed.detail) ||
      firstDetail ||
      `Request failed (HTTP ${res.status})`;
    throw new ApiError(res.status, msg);
  }
  return parsed as T;
}

export default function App() {
  const bridge = window.silentDesktop;

  const [apiBaseUrl, setApiBaseUrl] = useState<string>(() => {
    const saved = localStorage.getItem(API_URL_STORAGE_KEY);
    return saved || (typeof __SILENT_DEFAULT_API__ !== 'undefined' ? __SILENT_DEFAULT_API__ : 'http://127.0.0.1:8000/api/v1');
  });
  const [session, setSession] = useState<AuthSession | null>(() => {
    try {
      const raw = localStorage.getItem(TOKEN_STORAGE_KEY);
      return raw ? (JSON.parse(raw) as AuthSession) : null;
    } catch {
      return null;
    }
  });

  // Auth form & OS-vault remembered credentials (blank until user logs in on this device)
  const [authMode, setAuthMode] = useState<'register' | 'login' | 'forgot'>('register');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [acceptedLegal, setAcceptedLegal] = useState(false);
  const [rememberCredentials, setRememberCredentials] = useState(true);
  const [vaultAccounts, setVaultAccounts] = useState<VaultAccount[]>([]);
  const [manualSignedOut, setManualSignedOut] = useState(false);
  const [showApiConfig, setShowApiConfig] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authSuccess, setAuthSuccess] = useState<string | null>(null);

  // App state
  const [backendOnline, setBackendOnline] = useState<boolean | null>(null);
  const [servers, setServers] = useState<DesktopServerLocation[]>(PLANNED_SERVER_LOCATIONS);
  const [selectedServerId, setSelectedServerId] = useState<string>('local-dev-01');
  const [serverQuery, setServerQuery] = useState('');
  const [devices, setDevices] = useState<DeviceRecord[]>([]);
  const [subscription, setSubscription] = useState<SubscriptionStatus | null>(null);
  const [adminOverview, setAdminOverview] = useState<AdminOverview | null>(null);
  const [adminUsers, setAdminUsers] = useState<UserProfile[]>([]);

  // Tunnel & engine preferences
  const [engine, setEngine] = useState<DesktopEngineStatus | null>(null);
  const [transportMode, setTransportMode] = useState<TransportMode>('vless-reality');
  const [dnsMode, setDnsMode] = useState<DnsProtectionMode>('malware');
  const [tunnelMode, setTunnelMode] = useState<'tun' | 'proxy'>('tun');
  const [routeSystemProxy, setRouteSystemProxy] = useState(true);
  const [mtuSetting, setMtuSetting] = useState<number>(1280);
  const [ipv6Mode, setIpv6Mode] = useState<'block_leak' | 'dual'>('block_leak');
  const [killSwitchEnabled, setKillSwitchEnabled] = useState(false);
  const [autoReconnectEnabled, setAutoReconnectEnabled] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [actionErr, setActionErr] = useState<string | null>(null);
  const [publicIpInfo, setPublicIpInfo] = useState<{ public_ip: string; via_tunnel: boolean } | null>(null);
  const [checkingIp, setCheckingIp] = useState(false);
  const [diagReport, setDiagReport] = useState<NetworkDiagnosticsReport | null>(null);
  const [runningDiag, setRunningDiag] = useState(false);
  const [diagError, setDiagError] = useState<string | null>(null);
  const [railTab, setRailTab] = useState<'locations' | 'devices' | 'diagnostics' | 'account' | 'admin'>('locations');

  const saveApiBase = (val: string) => {
    const clean = val.trim().replace(/\/+$/, '');
    setApiBaseUrl(clean);
    localStorage.setItem(API_URL_STORAGE_KEY, clean);
  };

  const sessionRef = useRef<AuthSession | null>(session);
  const inflightRefreshRef = useRef<Promise<AuthSession | null> | null>(null);

  const persistSession = useCallback((next: AuthSession | null) => {
    sessionRef.current = next;
    setSession(next);
    if (next) {
      localStorage.setItem(TOKEN_STORAGE_KEY, JSON.stringify(next));
    } else {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  }, []);

  const refreshSessionSingleFlight = useCallback(async (): Promise<AuthSession | null> => {
    if (inflightRefreshRef.current) return inflightRefreshRef.current;

    inflightRefreshRef.current = (async () => {
      const cur = sessionRef.current;
      if (!cur) return null;

      // 1. Try single-use refresh token rotation first
      if (cur.refresh_token) {
        try {
          const rotated = await apiJson<AuthSession>(apiBaseUrl, '/auth/refresh', {
            method: 'POST',
            body: JSON.stringify({ refresh_token: cur.refresh_token }),
          });
          persistSession(rotated);
          return rotated;
        } catch (err) {
          // Only fall through on explicit 401/403 (revoked/expired); keep session intact on offline backend
          if (!(err instanceof ApiError) || (err.status !== 401 && err.status !== 403)) {
            return null;
          }
        }
      }

      // 2. Fallback to DPAPI-protected local vault credentials when user enabled auto-login
      if (bridge) {
        try {
          const vault = await bridge.loadVault();
          const saved = vault.accounts?.find(
            (a) => a.email.toLowerCase() === cur.user.email.toLowerCase()
          );
          if (vault.autoLogin && saved?.password) {
            const relogged = await apiJson<AuthSession>(apiBaseUrl, '/auth/login', {
              method: 'POST',
              body: JSON.stringify({ email: saved.email, password: saved.password }),
            });
            persistSession(relogged);
            return relogged;
          }
        } catch {
          // Fall through to expire cleanly
        }
      }

      persistSession(null);
      setAuthMode('login');
      setAuthError('Your session expired. Please sign in again.');
      return null;
    })().finally(() => {
      inflightRefreshRef.current = null;
    });

    return inflightRefreshRef.current;
  }, [apiBaseUrl, bridge, persistSession]);

  const ensureValidToken = useCallback(async (): Promise<string | null> => {
    const cur = sessionRef.current;
    if (!cur?.access_token) return null;
    const expMs = parseJwtExpMs(cur.access_token);
    if (expMs !== null && expMs <= Date.now() + 60000) {
      const refreshed = await refreshSessionSingleFlight();
      return refreshed?.access_token ?? null;
    }
    return cur.access_token;
  }, [refreshSessionSingleFlight]);

  const authApiJson = useCallback(
    async <T,>(path: string, options: RequestInit = {}, _retried: boolean = false): Promise<T> => {
      const token = await ensureValidToken();
      if (!token) {
        throw new ApiError(401, 'Session expired. Please sign in again.');
      }
      try {
        return await apiJson<T>(apiBaseUrl, path, options, token);
      } catch (err) {
        if (err instanceof ApiError && err.status === 401 && !_retried) {
          const refreshed = await refreshSessionSingleFlight();
          if (refreshed?.access_token) {
            return authApiJson<T>(path, options, true);
          }
        }
        throw err;
      }
    },
    [apiBaseUrl, ensureValidToken, refreshSessionSingleFlight]
  );

  const refreshEngine = useCallback(async () => {
    if (!bridge) return;
    try {
      const st = await bridge.getStatus();
      setEngine(st);
    } catch {
      // ignore initial IPC race
    }
  }, [bridge]);

  const refreshControlPlane = useCallback(async () => {
    try {
      const rawServers = await apiJson<Array<Record<string, unknown>>>(apiBaseUrl, '/servers');
      const normalized = rawServers.map(normalizeServer);
      if (normalized.length > 0) {
        setServers(normalized);
        setSelectedServerId((prev) => {
          if (normalized.some((s) => s.id === prev)) return prev;
          const online = normalized.find((s) => s.status === 'online');
          return online ? online.id : normalized[0].id;
        });
      }
      setBackendOnline(true);
    } catch {
      setBackendOnline(false);
    }

    if (!sessionRef.current?.access_token) return;
    try {
      const [me, sub, devs] = await Promise.all([
        authApiJson<UserProfile>('/users/me'),
        authApiJson<SubscriptionStatus>('/users/me/subscription'),
        authApiJson<DeviceRecord[]>('/devices'),
      ]);
      setDevices(devs);
      setSubscription(sub);
      const curSess = sessionRef.current;
      if (
        curSess &&
        (me.role !== curSess.user.role ||
          me.plan_tier !== curSess.user.plan_tier ||
          me.full_name !== curSess.user.full_name)
      ) {
        persistSession({ ...curSess, user: me });
      }
      if (me.role === 'admin') {
        const [ov, users] = await Promise.all([
          authApiJson<AdminOverview>('/admin/overview'),
          authApiJson<UserProfile[]>('/admin/users'),
        ]);
        setAdminOverview(ov);
        setAdminUsers(users);
      } else {
        setAdminOverview(null);
        setAdminUsers([]);
      }
    } catch {
      // authApiJson already handles 401 refresh + session expiry cleanly
    }
  }, [apiBaseUrl, authApiJson, persistSession]);

  useEffect(() => {
    refreshEngine();
    if (!bridge) return;
    const unsub = bridge.onStatus((st) => setEngine(st));
    const interval = setInterval(refreshEngine, 1500);
    return () => {
      unsub();
      clearInterval(interval);
    };
  }, [bridge, refreshEngine]);

  useEffect(() => {
    refreshControlPlane();
    const timer = setInterval(refreshControlPlane, 12000);
    return () => clearInterval(timer);
  }, [refreshControlPlane]);

  // Proactive background token renewal 2 minutes prior to expiration
  useEffect(() => {
    if (!session?.access_token || !session?.refresh_token) return;
    const expMs = parseJwtExpMs(session.access_token);
    if (!expMs) return;
    const delayMs = Math.max(15000, expMs - Date.now() - 120000);
    const timer = window.setTimeout(() => {
      void refreshSessionSingleFlight();
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [session?.access_token, session?.refresh_token, refreshSessionSingleFlight]);

  // Load locally remembered accounts from Windows DPAPI / OS Keychain vault and auto-login if enabled
  useEffect(() => {
    if (!bridge || manualSignedOut) return;
    let cancelled = false;
    bridge
      .loadVault()
      .then(async (vault) => {
        if (cancelled) return;
        setVaultAccounts(vault.accounts || []);
        setRememberCredentials(vault.autoLogin);
        if (vault.accounts && vault.accounts.length > 0 && !session) {
          const preferred =
            vault.accounts.find((a) => a.email === vault.lastEmail) || vault.accounts[0];
          setAuthMode('login');
          setEmail(preferred.email);
          setPassword(preferred.password || '');
          if (vault.autoLogin && preferred.email && preferred.password) {
            setAuthBusy(true);
            try {
              const data = await apiJson<AuthSession>(apiBaseUrl, '/auth/login', {
                method: 'POST',
                body: JSON.stringify({ email: preferred.email, password: preferred.password }),
              });
              if (!cancelled) {
                persistSession(data);
                setActionMsg(
                  `Auto-logged in as ${data.user.email} (${data.user.plan_tier.toUpperCase()}).`
                );
              }
            } catch {
              // Keep prefilled credentials ready for one-click retry
            } finally {
              if (!cancelled) setAuthBusy(false);
            }
          }
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
    // Run once on launch / API base change unless user explicitly signed out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bridge, manualSignedOut]);

  const handleSelectSavedAccount = (acc: VaultAccount) => {
    setAuthMode('login');
    setAuthError(null);
    setEmail(acc.email);
    setPassword(acc.password || '');
  };

  const handleAuthSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthSuccess(null);

    const cleanEmail = email.trim().toLowerCase();
    const cleanName = fullName.trim();

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      setAuthError('Enter a valid email address.');
      return;
    }

    if (authMode === 'register') {
      if (cleanName.length < 2) {
        setAuthError('Account Name / Alias must be at least 2 characters.');
        return;
      }
      if (password.length < 12) {
        setAuthError('For security, passwords must be at least 12 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setAuthError('Passwords do not match.');
        return;
      }
      if (!acceptedLegal) {
        setAuthError('Please accept the Terms & Conditions and Privacy Policy.');
        return;
      }
    } else if (password.length < 8) {
      setAuthError('Password must be at least 8 characters.');
      return;
    }

    setAuthBusy(true);
    try {
      if (authMode === 'register') {
        await apiJson<AuthSession>(apiBaseUrl, '/auth/register', {
          method: 'POST',
          body: JSON.stringify({
            full_name: cleanName,
            email: cleanEmail,
            password,
            confirm_password: confirmPassword,
            accepted_terms: true,
          }),
        });
        setPassword('');
        setConfirmPassword('');
        setAuthMode('login');
        setEmail(cleanEmail);
        setAuthSuccess('Account created successfully! Sign in with your new password.');
        return;
      }

      const data = await apiJson<AuthSession>(apiBaseUrl, '/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: cleanEmail, password }),
      });
      setManualSignedOut(false);
      persistSession(data);
      if (bridge && rememberCredentials) {
        const updated = await bridge.saveVault({
          email: data.user.email,
          password,
          fullName: data.user.full_name,
          planTier: data.user.plan_tier,
          autoLogin: true,
        });
        setVaultAccounts(updated.accounts);
      } else if (bridge) {
        await bridge.setAutoLogin(false);
      }
      setActionMsg(`Welcome, ${data.user.full_name}. Account synced on ${data.user.plan_tier.toUpperCase()} tier.`);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSignOut = async () => {
    if (bridge && engine?.tunnel_state === 'connected') {
      await bridge.disconnect();
    }
    const cur = sessionRef.current;
    if (cur?.refresh_token) {
      await apiJson(
        apiBaseUrl,
        '/auth/logout',
        { method: 'POST', body: JSON.stringify({ refresh_token: cur.refresh_token }) },
        cur.access_token
      ).catch(() => {});
    }
    setManualSignedOut(true);
    persistSession(null);
    setDevices([]);
    setSubscription(null);
    setPublicIpInfo(null);
    setActionMsg(null);
    setActionErr(null);
    if (bridge) {
      try {
        const vault = await bridge.loadVault();
        setVaultAccounts(vault.accounts || []);
        const preferred =
          vault.accounts.find((a) => a.email === vault.lastEmail) || vault.accounts[0];
        if (preferred) {
          setAuthMode('login');
          setEmail(preferred.email);
          setPassword(preferred.password || '');
        }
      } catch {}
    }
  };

  const handleInstallXray = async () => {
    if (!bridge) return;
    setActionErr(null);
    setActionMsg('Downloading verified Xray-core binary...');
    try {
      const st = await bridge.installXray();
      setEngine(st);
      setActionMsg('Xray-core installed cleanly inside ~/.silentvpn/bin.');
    } catch (err) {
      setActionErr(err instanceof Error ? err.message : 'Failed to install Xray.');
    }
  };

  const handleInstallTun = async () => {
    if (!bridge) return;
    setActionErr(null);
    setActionMsg('Downloading sing-box + Wintun adapter driver...');
    try {
      const st = await bridge.installTun();
      setEngine(st);
      setActionMsg('Windows Wi-Fi TUN engine installed inside ~/.silentvpn/bin.');
    } catch (err) {
      setActionErr(err instanceof Error ? err.message : 'Failed to install TUN engine.');
    }
  };

  const handleRelaunchAdmin = async () => {
    if (!bridge) return;
    setActionErr(null);
    await bridge.relaunchAdmin();
  };

  const handleConnect = async (overrideServerId?: string) => {
    if (!bridge || !session) return;
    setActionErr(null);
    setActionMsg(null);
    setConnecting(true);

    try {
      // 1. Ensure Xray binary (+ TUN engine if selected) exists
      const curStatus = await bridge.getStatus();
      if (!curStatus.installed_binaries.xray) {
        setActionMsg('First-time setup: downloading Xray-core encryption engine...');
        await bridge.installXray();
      }

      const activeMode: 'tun' | 'proxy' =
        tunnelMode === 'tun' && curStatus.is_admin ? 'tun' : 'proxy';
      if (tunnelMode === 'tun' && !curStatus.is_admin) {
        setActionMsg('Running without Admin rights — connecting in Browser System Proxy mode (click "Enable Admin Wi-Fi TUN" for full Wi-Fi adapter)...');
      } else if (activeMode === 'tun' && (!curStatus.installed_binaries.singbox || !curStatus.installed_binaries.wintun)) {
        setActionMsg('Downloading Wi-Fi TUN virtual adapter engine (sing-box + Wintun)...');
        await bridge.installTun();
      }

      // 2. Pick target server
      let targetServer = servers.find((s) => s.id === (overrideServerId || selectedServerId));
      if (!overrideServerId || !targetServer || targetServer.status !== 'online') {
        try {
          const fastest = await authApiJson<Record<string, unknown>>('/servers/fastest');
          targetServer = normalizeServer(fastest);
        } catch {
          const onlineFallback = servers.find(
            (s) => s.status === 'online' && (session.user.plan_tier === 'premium' || s.tier === 'free')
          );
          if (onlineFallback) targetServer = onlineFallback;
        }
      }

      if (!targetServer) {
        throw new Error('No VPN server available.');
      }
      if (targetServer.status !== 'online') {
        throw new Error(
          `${targetServer.city} (${targetServer.id}) is currently ${targetServer.status.toUpperCase()}. Select an ONLINE node like local-dev-01 or deploy a cloud exit node.`
        );
      }
      if (targetServer.tier === 'premium' && session.user.plan_tier !== 'premium') {
        throw new Error(
          `${targetServer.city} requires a Pro Plan. Choose a Free server or ask Admin to unlock Pro on your account.`
        );
      }

      setSelectedServerId(targetServer.id);
      const effectiveDns: DnsProtectionMode =
        session.user.plan_tier !== 'premium' && dnsMode === 'adblock' ? 'malware' : dnsMode;
      const effectiveTransport: TransportMode =
        session.user.plan_tier !== 'premium' && transportMode === 'wireguard-over-tls443'
          ? 'vless-reality'
          : transportMode;

      setActionMsg(`Provisioning encrypted key for ${targetServer.city}...`);

      // 3. Reuse matching local key device or provision fresh one (free plan auto-rotation)
      const currentDevs = await authApiJson<DeviceRecord[]>('/devices');
      let activeDev: DeviceRecord | undefined;
      for (const dev of currentDevs) {
        if (!dev.is_revoked && dev.server_id === targetServer.id) {
          const hasLocal = await bridge.hasKey(dev.public_key);
          if (hasLocal) {
            activeDev = dev;
            break;
          }
        }
      }

      if (!activeDev) {
        const subInfo = await authApiJson<SubscriptionStatus>('/users/me/subscription');
        if (currentDevs.length >= subInfo.max_devices && currentDevs.length > 0) {
          await authApiJson(`/devices/${currentDevs[0].id}`, { method: 'DELETE' });
        }
        const pubKey = await bridge.keygen();
        const osLabel =
          curStatus.platform === 'darwin'
            ? 'macos'
            : curStatus.platform === 'linux'
              ? 'linux'
              : 'windows';
        activeDev = await authApiJson<DeviceRecord>('/devices', {
          method: 'POST',
          body: JSON.stringify({
            server_id: targetServer.id,
            device_name: `Desktop-${targetServer.countryCode}`,
            platform: osLabel,
            transport_mode: effectiveTransport,
            public_key: pubKey,
          }),
        });
        setActionMsg(`Syncing key with ${targetServer.city} exit node...`);
        await new Promise((r) => setTimeout(r, 2500));
      }

      const freshAccessToken = await ensureValidToken();
      if (!freshAccessToken) {
        throw new Error('Authentication session expired. Please sign in again.');
      }

      setActionMsg(`Establishing ${effectiveTransport.toUpperCase()} (${activeMode === 'tun' ? 'Wi-Fi TUN' : 'Proxy'}) to ${targetServer.city}...`);
      let nextStatus: DesktopEngineStatus;
      try {
        nextStatus = await bridge.connect({
          apiBaseUrl,
          accessToken: freshAccessToken,
          deviceId: activeDev.id,
          devicePublicKey: activeDev.public_key,
          transportMode: effectiveTransport,
          dnsMode: effectiveDns,
          routeSystemProxy,
          tunnelMode: activeMode,
          mtu: mtuSetting,
          ipv6Mode,
          killSwitch: killSwitchEnabled,
          autoReconnect: autoReconnectEnabled,
        });
      } catch (connErr) {
        if (connErr instanceof Error && /expired|invalid.*access token|401/i.test(connErr.message)) {
          const renewed = await refreshSessionSingleFlight();
          if (!renewed?.access_token) {
            throw new Error('Session expired. Please sign in again.');
          }
          nextStatus = await bridge.connect({
            apiBaseUrl,
            accessToken: renewed.access_token,
            deviceId: activeDev.id,
            devicePublicKey: activeDev.public_key,
            transportMode: effectiveTransport,
            dnsMode: effectiveDns,
            routeSystemProxy,
            tunnelMode: activeMode,
            mtu: mtuSetting,
            ipv6Mode,
            killSwitch: killSwitchEnabled,
            autoReconnect: autoReconnectEnabled,
          });
        } else {
          throw connErr;
        }
      }
      setEngine(nextStatus);
      setActionMsg(
        nextStatus.tun_active
          ? `Protected via ${targetServer.city} (${targetServer.id}) • SilentVPN Wi-Fi TUN Active!`
          : `Protected via ${targetServer.city} (${targetServer.id}) • Browser System Proxy Active`
      );
      refreshControlPlane();
    } catch (err) {
      setActionErr(err instanceof Error ? err.message : 'Connection failed.');
    } finally {
      setConnecting(false);
    }
  };

  const handleDisconnect = async () => {
    if (!bridge) return;
    setActionErr(null);
    const st = await bridge.disconnect();
    setEngine(st);
    setPublicIpInfo(null);
    setActionMsg('Tunnel disconnected and system proxy restored.');
  };

  const handleCheckIp = async () => {
    if (!bridge) return;
    setCheckingIp(true);
    setActionErr(null);
    try {
      const info = await bridge.publicIp();
      setPublicIpInfo(info);
    } catch (err) {
      setActionErr(err instanceof Error ? err.message : 'Public IP lookup failed.');
    } finally {
      setCheckingIp(false);
    }
  };

  const handleRunDiagnostics = async () => {
    if (!bridge) return;
    setRailTab('diagnostics');
    setRunningDiag(true);
    setDiagError(null);
    try {
      const token = (await ensureValidToken()) || session?.access_token;
      const targetSrv = servers.find((s) => s.id === (engine?.active_server_id || selectedServerId)) || servers[0];
      const probePort =
        transportMode === 'shadowsocks-2022'
          ? targetSrv?.shadowsocksPort || 8443
          : targetSrv?.realityPort || targetSrv?.listenPort || 443;
      const report = await bridge.diagnose({
        apiBaseUrl,
        accessToken: token,
        serverEndpointHost: targetSrv?.endpointHost,
        serverPort: probePort,
        serverStatus: targetSrv?.status,
        serverId: targetSrv?.id,
      });
      setDiagReport(report);
      if (report.checks.mtu?.recommended_mtu && !isConnected) {
        setMtuSetting(report.checks.mtu.recommended_mtu);
      }
    } catch (err) {
      setDiagError(err instanceof Error ? err.message : 'Network diagnostics failed.');
    } finally {
      setRunningDiag(false);
    }
  };

  const handleDeleteDevice = async (id: number) => {
    if (!session) return;
    try {
      await authApiJson(`/devices/${id}`, { method: 'DELETE' });
      setActionMsg(`Device #${id} removed.`);
      refreshControlPlane();
    } catch (err) {
      setActionErr(err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  const handleAdminPlanToggle = async (u: UserProfile) => {
    if (!session) return;
    const nextPlan = u.plan_tier === 'premium' ? 'free' : 'premium';
    try {
      await authApiJson(`/admin/users/${u.id}/plan?plan_tier=${nextPlan}`, { method: 'POST' });
      refreshControlPlane();
    } catch (err) {
      setActionErr(err instanceof Error ? err.message : 'Plan update failed.');
    }
  };

  const handleAdminRoleToggle = async (u: UserProfile) => {
    if (!session) return;
    const nextRole = u.role === 'admin' ? 'user' : 'admin';
    try {
      await authApiJson(`/admin/users/${u.id}/role?role=${nextRole}`, { method: 'POST' });
      refreshControlPlane();
    } catch (err) {
      setActionErr(err instanceof Error ? err.message : 'Role update failed.');
    }
  };

  const handleAdminDeleteUser = async (u: UserProfile) => {
    if (!session || u.id === session.user.id) return;
    try {
      await authApiJson(`/admin/users/${u.id}`, { method: 'DELETE' });
      setActionMsg(`Removed account ${u.email}.`);
      refreshControlPlane();
    } catch (err) {
      setActionErr(err instanceof Error ? err.message : 'Failed to remove user.');
    }
  };

  const handleAdminCleanupTests = async () => {
    if (!session) return;
    try {
      const res = await authApiJson<{ deleted_users: number }>(
        '/admin/users/cleanup-test-accounts',
        { method: 'POST' }
      );
      setActionMsg(`Cleaned up ${res.deleted_users} test account(s).`);
      refreshControlPlane();
    } catch (err) {
      setActionErr(err instanceof Error ? err.message : 'Cleanup failed.');
    }
  };

  const selectedServer = useMemo(
    () => servers.find((s) => s.id === selectedServerId) ?? servers[0],
    [servers, selectedServerId]
  );

  const filteredServers = useMemo(() => {
    const q = serverQuery.trim().toLowerCase();
    return servers.filter(
      (s) =>
        !q ||
        s.city.toLowerCase().includes(q) ||
        s.country.toLowerCase().includes(q) ||
        s.id.toLowerCase().includes(q)
    );
  }, [servers, serverQuery]);

  const isConnected = engine?.tunnel_state === 'connected';
  const connectedServer = useMemo(
    () => servers.find((s) => s.id === engine?.active_server_id) ?? null,
    [servers, engine?.active_server_id]
  );

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#040706] text-zinc-100">
      {/* Top Window Bar */}
      <header className="flex h-14 shrink-0 items-center justify-between border-b border-emerald-950/60 bg-[#050a08]/95 px-4">
        <div className="flex items-center gap-3">
          <SilentLogo size={30} showText subtitle />
          <div className="hidden h-5 w-px bg-emerald-950/80 sm:block" />
          <div
            className={`flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium ${
              isConnected
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                : 'border-zinc-800 bg-zinc-900/80 text-zinc-400'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                isConnected ? 'animate-pulse bg-emerald-400' : 'bg-zinc-500'
              }`}
            />
            {isConnected
              ? `PROTECTED • ${connectedServer?.city || engine?.active_server_id}`
              : 'UNPROTECTED'}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div
            className={`hidden items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] sm:flex ${
              backendOnline
                ? 'border-emerald-900/70 bg-emerald-950/30 text-emerald-300'
                : 'border-amber-900/60 bg-amber-950/20 text-amber-300'
            }`}
          >
            <span className={`h-1.5 w-1.5 rounded-full ${backendOnline ? 'bg-emerald-400' : 'bg-amber-400'}`} />
            {backendOnline ? 'Control Plane Online' : 'Control Plane Offline'}
          </div>

          {session && (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-950/70 bg-[#08100d] px-2.5 py-1 text-xs">
              <span className="max-w-[140px] truncate text-zinc-200">{session.user.full_name}</span>
              <span
                className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                  session.user.plan_tier === 'premium'
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'bg-zinc-800 text-zinc-300'
                }`}
              >
                {session.user.role === 'admin' ? 'ADMIN · ' : ''}
                {session.user.plan_tier === 'premium' ? 'PRO' : 'FREE'}
              </span>
              <button
                onClick={handleSignOut}
                title="Sign out"
                className="ml-1 rounded p-1 text-zinc-400 transition hover:bg-zinc-800 hover:text-zinc-100"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Main Content */}
      {!session ? (
        /* Unauthenticated First-Time User View (ProtonVPN / NordVPN clean gate) */
        <div className="relative flex flex-1 items-center justify-center overflow-y-auto p-6">
          <div className="pointer-events-none absolute inset-0 opacity-20">
            <WorldMap locations={servers} />
          </div>

          <div className="glow-card relative z-10 w-full max-w-md rounded-2xl border border-emerald-900/50 bg-[#070d0b]/95 p-6 backdrop-blur-xl">
            {authMode === 'forgot' ? (
              <ForgotPasswordFlow
                initialEmail={email}
                onRequestOtp={async (targetEmail) =>
                  apiJson<OtpDispatchResponse>(
                    apiBaseUrl,
                    '/auth/forgot-password',
                    {
                      method: 'POST',
                      body: JSON.stringify({ email: targetEmail }),
                    }
                  )
                }
                onVerifyOtp={async (targetEmail, otpCode) =>
                  apiJson<OtpVerifyResponse>(
                    apiBaseUrl,
                    '/auth/verify-reset-otp',
                    {
                      method: 'POST',
                      body: JSON.stringify({ email: targetEmail, otp: otpCode }),
                    }
                  )
                }
                onResetPassword={async (resetToken, nextPassword, confirmNextPassword) =>
                  apiJson<{ status: string }>(
                    apiBaseUrl,
                    '/auth/reset-password',
                    {
                      method: 'POST',
                      body: JSON.stringify({
                        reset_token: resetToken,
                        new_password: nextPassword,
                        confirm_password: confirmNextPassword,
                      }),
                    }
                  )
                }
                onPasswordUpdated={async () => {
                  setPassword('');
                  if (bridge) {
                    await bridge.setAutoLogin(false);
                  }
                }}
                onNavigateToLogin={() => {
                  setAuthError(null);
                  setAuthMode('login');
                }}
                loginLinkLabel="Back to Sign In"
              />
            ) : (
              <>
            <div className="mb-5 text-center">
              <div className="mx-auto mb-3 flex justify-center">
                <SilentLogo size={42} showText={false} />
              </div>
              <h1 className="text-xl font-bold tracking-tight text-white">
                {authMode === 'register' ? 'Create Your Free SILENT Account' : 'Sign In to SILENT VPN'}
              </h1>
              <p className="mt-1 text-xs text-zinc-400">
                Every user starts with their own private Free account (1 device). Upgraded plans unlock automatically.
              </p>
            </div>

            <div className="mb-4 grid grid-cols-2 gap-1 rounded-xl border border-emerald-950/70 bg-[#040706] p-1">
              <button
                type="button"
                onClick={() => {
                  setAuthMode('register');
                  setAuthError(null);
                  setAuthSuccess(null);
                }}
                className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition ${
                  authMode === 'register'
                    ? 'bg-emerald-500 text-zinc-950'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <UserPlus className="h-3.5 w-3.5" />
                Create Account
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthMode('login');
                  setAuthError(null);
                  setAuthSuccess(null);
                }}
                className={`flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition ${
                  authMode === 'login'
                    ? 'bg-emerald-500 text-zinc-950'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <UserCheck className="h-3.5 w-3.5" />
                Sign In
              </button>
            </div>

            {vaultAccounts.length > 0 && (
              <div className="mb-3 rounded-xl border border-emerald-950/70 bg-[#040706]/90 p-2.5">
                <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                  Saved Accounts (1-Click Fill)
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {vaultAccounts.map((acc) => (
                    <button
                      key={acc.email}
                      type="button"
                      onClick={() => handleSelectSavedAccount(acc)}
                      className={`rounded-lg border px-2 py-1 text-[11px] font-mono transition ${
                        email === acc.email
                          ? 'border-emerald-500/70 bg-emerald-500/15 text-emerald-300'
                          : 'border-emerald-950/80 bg-[#070d0b] text-zinc-300 hover:border-emerald-700'
                      }`}
                    >
                      {acc.email}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <form onSubmit={handleAuthSubmit} className="space-y-3">
              {authMode === 'register' && (
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-zinc-400">Full Name</label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Alex Mercer"
                    className="w-full rounded-xl border border-emerald-950/80 bg-[#040706] px-3 py-2 text-sm text-white placeholder-zinc-600 focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              )}

              <div>
                <label className="mb-1 block text-[11px] font-medium text-zinc-400">Email Address</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full rounded-xl border border-emerald-950/80 bg-[#040706] px-3 py-2 text-sm text-white placeholder-zinc-600 focus:border-emerald-500 focus:outline-none"
                />
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label className="block text-[11px] font-medium text-zinc-400">Password</label>
                  {authMode === 'login' && (
                    <button
                      type="button"
                      onClick={() => {
                        setAuthError(null);
                        setAuthMode('forgot');
                      }}
                      className="text-[11px] font-medium text-[#00ff88] hover:underline"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={authMode === 'register' ? 12 : 8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={authMode === 'register' ? 'Minimum 12 characters' : 'Enter password'}
                    className="w-full rounded-xl border border-emerald-950/80 bg-[#040706] px-3 py-2 pr-9 text-sm text-white placeholder-zinc-600 focus:border-emerald-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    title={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute inset-y-0 right-2.5 flex items-center text-zinc-400 hover:text-zinc-200"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              {authMode === 'register' && (
                <>
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-zinc-400">
                      Confirm Password
                    </label>
                    <div className="relative">
                      <input
                        type={showConfirmPassword ? 'text' : 'password'}
                        required
                        minLength={12}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Re-enter password"
                        className="w-full rounded-xl border border-emerald-950/80 bg-[#040706] px-3 py-2 pr-9 text-sm text-white placeholder-zinc-600 focus:border-emerald-500 focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPassword((v) => !v)}
                        title={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                        className="absolute inset-y-0 right-2.5 flex items-center text-zinc-400 hover:text-zinc-200"
                      >
                        {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                    {confirmPassword.length > 0 && (
                      <p
                        className={`mt-1 text-[11px] ${
                          password === confirmPassword ? 'text-[#00ff88]' : 'text-rose-400'
                        }`}
                      >
                        {password === confirmPassword ? 'Passwords match' : 'Passwords do not match.'}
                      </p>
                    )}
                  </div>

                  <label className="flex cursor-pointer items-start gap-2 text-[11px] text-zinc-400">
                    <input
                      type="checkbox"
                      checked={acceptedLegal}
                      onChange={(e) => setAcceptedLegal(e.target.checked)}
                      className="mt-0.5 accent-emerald-500"
                    />
                    <span>I accept the SILENT VPN Terms &amp; Conditions and Privacy Policy.</span>
                  </label>
                </>
              )}

              <label className="flex cursor-pointer items-center justify-between text-[11px] text-zinc-400">
                <span>Save encrypted login &amp; auto-login next time</span>
                <input
                  type="checkbox"
                  checked={rememberCredentials}
                  onChange={(e) => setRememberCredentials(e.target.checked)}
                  className="h-3.5 w-3.5 accent-emerald-500"
                />
              </label>

              {authSuccess && (
                <div className="rounded-xl border border-[#00ff88]/40 bg-[#00ff88]/10 px-3 py-2 text-xs text-emerald-200">
                  {authSuccess}
                </div>
              )}

              {authError && (
                <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                  {authError}
                </div>
              )}

              <button
                type="submit"
                disabled={authBusy}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 py-2.5 text-sm font-bold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-60"
              >
                <Shield className="h-4 w-4" />
                {authBusy
                  ? 'Connecting...'
                  : authMode === 'register'
                    ? 'Create Free Account'
                    : 'Sign In to SILENT VPN'}
              </button>
            </form>
              </>
            )}

            <div className="mt-4 border-t border-emerald-950/70 pt-3">
              <button
                type="button"
                onClick={() => setShowApiConfig((v) => !v)}
                className="flex items-center gap-1.5 text-[11px] text-zinc-400 hover:text-emerald-300"
              >
                <Settings className="h-3.5 w-3.5" />
                {showApiConfig ? 'Hide Control Plane API URL' : `Control Plane: ${apiBaseUrl}`}
              </button>

              {showApiConfig && (
                <div className="mt-2 flex gap-2">
                  <input
                    type="text"
                    value={apiBaseUrl}
                    onChange={(e) => saveApiBase(e.target.value)}
                    className="flex-1 rounded-lg border border-emerald-950/80 bg-[#040706] px-2.5 py-1.5 font-mono text-[11px] text-zinc-200 focus:border-emerald-500 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={refreshControlPlane}
                    className="rounded-lg border border-emerald-900/70 bg-emerald-950/40 px-2.5 py-1 text-[11px] font-medium text-emerald-300 hover:bg-emerald-900/50"
                  >
                    Test
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        /* Authenticated ProtonVPN / NordVPN Desktop Workspace */
        <div className="flex flex-1 overflow-hidden">
          {/* Left Connection & Control Rail */}
          <aside className="flex w-[370px] shrink-0 flex-col border-r border-emerald-950/60 bg-[#060b09]">
            {/* Hero Quick-Connect Card */}
            <div className="border-b border-emerald-950/60 p-4">
              <div
                className={`rounded-2xl border p-4 transition ${
                  isConnected
                    ? 'border-emerald-500/45 bg-gradient-to-b from-emerald-950/50 to-[#050a08]'
                    : 'border-emerald-950/70 bg-[#080f0c]'
                }`}
              >
                <div className="flex items-start justify-between">
                  <div>
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                      {isConnected ? (
                        <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                      ) : (
                        <ShieldAlert className="h-3.5 w-3.5 text-zinc-500" />
                      )}
                      {isConnected ? 'Tunnel Active' : 'Ready to Protect'}
                    </div>
                    <h2 className="mt-1 text-lg font-bold text-white">
                      {isConnected
                        ? `${connectedServer?.city || engine?.active_server_id}`
                        : selectedServer
                          ? `${selectedServer.city}, ${selectedServer.countryCode}`
                          : 'Fastest Server'}
                    </h2>
                    <p className="text-xs text-zinc-400">
                      {isConnected
                        ? `${engine?.active_transport?.toUpperCase()} • ${engine?.endpoint || 'Verified Exit'}`
                        : selectedServer?.status === 'online'
                          ? `Online Node • ${selectedServer.tier.toUpperCase()} Tier`
                          : 'Auto-picks fastest online server'}
                    </p>
                  </div>

                  {isConnected && (
                    <span className="rounded-lg bg-emerald-500/15 px-2 py-1 font-mono text-xs font-semibold text-emerald-300">
                      {formatDuration(engine?.uptime_seconds || 0)}
                    </span>
                  )}
                </div>

                <div className="mt-4">
                  {isConnected ? (
                    <button
                      onClick={handleDisconnect}
                      className="flex w-full items-center justify-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/15 py-2.5 text-sm font-bold text-rose-200 transition hover:bg-rose-500/25"
                    >
                      <Power className="h-4 w-4" />
                      Disconnect Tunnel
                    </button>
                  ) : (
                    <button
                      onClick={() => handleConnect()}
                      disabled={connecting}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-500 py-2.5 text-sm font-bold text-zinc-950 shadow-lg shadow-emerald-500/20 transition hover:bg-emerald-400 disabled:opacity-60"
                    >
                      <Zap className="h-4 w-4" />
                      {connecting ? 'Securing Tunnel...' : 'Quick Connect'}
                    </button>
                  )}
                </div>

                {/* Live Tunnel Metrics */}
                {isConnected && (
                  <div className="mt-3 grid grid-cols-2 gap-2 border-t border-emerald-950/70 pt-3 text-[11px]">
                    <div className="rounded-lg bg-[#040706]/80 px-2.5 py-1.5">
                      <span className="block text-zinc-500">Assigned IP</span>
                      <span className="font-mono font-semibold text-emerald-300">{engine?.assigned_ip}</span>
                    </div>
                    <div className="rounded-lg bg-[#040706]/80 px-2.5 py-1.5">
                      <span className="block text-zinc-500">Adapter / Route</span>
                      <span className="font-mono font-semibold text-emerald-300">
                        {engine?.wireguard_active
                          ? 'WireGuard Kernel'
                          : engine?.tun_active
                            ? engine?.tun_interface_connected
                              ? 'Wi-Fi TUN: SilentVPN'
                              : 'TUN Starting...'
                            : engine?.system_proxy_enabled
                              ? 'Proxy 127.0.0.1:10809'
                              : 'Manual SOCKS5'}
                        {engine?.kill_switch_engaged ? ' • KS' : ''}
                      </span>
                    </div>
                    {engine?.reconnecting && (
                      <div className="col-span-2 rounded-lg border border-amber-500/35 bg-amber-500/10 px-2.5 py-1.5 text-[10px] text-amber-200">
                        Reconnecting encrypted tunnel (attempt {engine.reconnect_attempt || 1}/3)...
                      </div>
                    )}
                    {engine?.active_server_id === 'local-dev-01' && (
                      <div className="col-span-2 rounded-lg border border-cyan-500/25 bg-cyan-500/10 px-2.5 py-1.5 text-[10px] text-cyan-200">
                        <strong>Self-Test Loopback (127.0.0.1):</strong> Traffic still exits via your current Wi-Fi. Apps/games restricted by your campus network require a remote authorized VPS exit node (open <strong>Diag</strong> tab to inspect).
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Conflicting Third-Party VPN Warning (e.g. AmneziaVPN) */}
              {engine && engine.conflicting_vpns.length > 0 && (
                <div className="mt-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
                  <strong>Conflicting VPN Active:</strong> {engine.conflicting_vpns.join(', ')} is currently connected in Windows Wi-Fi and may intercept routes. Disconnect it before connecting SilentVPN TUN.
                </div>
              )}

              {/* Xray Engine One-Click Auto Installer Banner if Missing */}
              {engine && !engine.installed_binaries.xray && (
                <div className="mt-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold text-amber-200">Xray Encryption Engine Missing</p>
                      <p className="text-[11px] text-amber-300/80">
                        One-click download installs standalone Xray binary locally.
                      </p>
                    </div>
                    <button
                      onClick={handleInstallXray}
                      disabled={engine.installer.state === 'downloading' || engine.installer.state === 'extracting'}
                      className="flex shrink-0 items-center gap-1 rounded-lg bg-amber-400 px-2.5 py-1.5 text-[11px] font-bold text-zinc-950 hover:bg-amber-300 disabled:opacity-60"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Install
                    </button>
                  </div>
                  {engine.installer.state !== 'idle' && (
                    <div className="mt-2">
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-900">
                        <div
                          className="h-full bg-amber-400 transition-all"
                          style={{ width: `${engine.installer.percent || 10}%` }}
                        />
                      </div>
                      <p className="mt-1 text-[10px] text-amber-200">{engine.installer.message}</p>
                    </div>
                  )}
                </div>
              )}

              {/* Wi-Fi TUN Virtual Adapter Banner (Elevation + Driver Check) */}
              {engine && tunnelMode === 'tun' && (!engine.is_admin || !engine.installed_binaries.singbox || !engine.installed_binaries.wintun) && (
                <div className="mt-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold text-emerald-200">
                        {!engine.is_admin ? 'Admin Required for Wi-Fi TUN Adapter' : 'Wi-Fi TUN Driver Setup'}
                      </p>
                      <p className="text-[10px] text-zinc-300">
                        {!engine.is_admin
                          ? 'Enables "SilentVPN Connected" in Windows Wi-Fi & routes all apps.'
                          : 'Installs sing-box + Wintun driver into ~/.silentvpn/bin.'}
                      </p>
                    </div>
                    {!engine.is_admin ? (
                      <button
                        onClick={handleRelaunchAdmin}
                        className="shrink-0 rounded-lg bg-emerald-400 px-2.5 py-1.5 text-[11px] font-bold text-zinc-950 hover:bg-emerald-300"
                      >
                        Enable Admin
                      </button>
                    ) : (
                      <button
                        onClick={handleInstallTun}
                        disabled={engine.tun_installer.state === 'downloading' || engine.tun_installer.state === 'extracting'}
                        className="flex shrink-0 items-center gap-1 rounded-lg bg-emerald-400 px-2.5 py-1.5 text-[11px] font-bold text-zinc-950 hover:bg-emerald-300 disabled:opacity-60"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Install TUN
                      </button>
                    )}
                  </div>
                  {engine.tun_installer.state !== 'idle' && (
                    <div className="mt-2">
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-900">
                        <div
                          className="h-full bg-emerald-400 transition-all"
                          style={{ width: `${engine.tun_installer.percent || 10}%` }}
                        />
                      </div>
                      <p className="mt-1 text-[10px] text-emerald-200">{engine.tun_installer.message}</p>
                    </div>
                  )}
                </div>
              )}

              {/* Quick Options Bar (Mode, Protocol, DNS) */}
              <div className="mt-3 grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                    Stealth Protocol
                  </label>
                  <select
                    value={transportMode}
                    onChange={(e) => setTransportMode(e.target.value as TransportMode)}
                    disabled={isConnected}
                    className="w-full rounded-lg border border-emerald-950/70 bg-[#040706] px-2 py-1.5 text-xs text-zinc-200 focus:border-emerald-500 focus:outline-none disabled:opacity-50"
                  >
                    <option value="vless-reality">VLESS-REALITY (TCP 443)</option>
                    <option value="wireguard-over-tls443">
                      WireGuard-TLS 443 {session.user.plan_tier !== 'premium' ? '(Pro)' : ''}
                    </option>
                    <option value="shadowsocks-2022">Shadowsocks 2022</option>
                    <option value="wireguard">Native WireGuard (.conf)</option>
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                    Threat Shield DNS
                  </label>
                  <select
                    value={dnsMode}
                    onChange={(e) => setDnsMode(e.target.value as DnsProtectionMode)}
                    disabled={isConnected}
                    className="w-full rounded-lg border border-emerald-950/70 bg-[#040706] px-2 py-1.5 text-xs text-zinc-200 focus:border-emerald-500 focus:outline-none disabled:opacity-50"
                  >
                    <option value="malware">Malware Guard (Free)</option>
                    <option value="standard">Standard Zero-Log</option>
                    <option value="adblock">
                      Ad + Tracker {session.user.plan_tier !== 'premium' ? '(Pro)' : ''}
                    </option>
                  </select>
                </div>
              </div>

              <div className="mt-2.5 grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  disabled={isConnected}
                  onClick={() => setTunnelMode('tun')}
                  className={`rounded-lg border px-2 py-1.5 text-[11px] font-semibold transition disabled:opacity-50 ${
                    tunnelMode === 'tun'
                      ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                      : 'border-emerald-950/60 bg-[#040706] text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Wi-Fi TUN Adapter
                </button>
                <button
                  type="button"
                  disabled={isConnected}
                  onClick={() => setTunnelMode('proxy')}
                  className={`rounded-lg border px-2 py-1.5 text-[11px] font-semibold transition disabled:opacity-50 ${
                    tunnelMode === 'proxy'
                      ? 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300'
                      : 'border-emerald-950/60 bg-[#040706] text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  Browser System Proxy
                </button>
              </div>

              {tunnelMode === 'proxy' && (
                <label className="mt-2 flex cursor-pointer items-center justify-between rounded-lg border border-emerald-950/60 bg-[#040706]/80 px-2.5 py-1.5 text-xs">
                  <span className="text-zinc-300">Route OS browser traffic automatically</span>
                  <input
                    type="checkbox"
                    checked={routeSystemProxy}
                    onChange={(e) => setRouteSystemProxy(e.target.checked)}
                    disabled={isConnected}
                    className="h-3.5 w-3.5 accent-emerald-500"
                  />
                </label>
              )}

              {actionErr && (
                <div className="mt-2 rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-300">
                  {actionErr}
                </div>
              )}
              {actionMsg && !actionErr && (
                <div className="mt-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] text-emerald-300">
                  {actionMsg}
                </div>
              )}
            </div>

            {/* Rail Navigation Tabs */}
            <div className="flex shrink-0 items-stretch border-b border-emerald-950/60 bg-[#040706] text-[11px] font-semibold">
              <button
                onClick={() => setRailTab('locations')}
                className={`flex flex-1 items-center justify-center gap-1 py-2.5 transition ${
                  railTab === 'locations'
                    ? 'border-b-2 border-emerald-400 text-emerald-300'
                    : 'text-zinc-500 hover:text-zinc-200'
                }`}
              >
                <Globe className="h-3.5 w-3.5" />
                Nodes
              </button>
              <button
                onClick={() => setRailTab('devices')}
                className={`flex flex-1 items-center justify-center gap-1 py-2.5 transition ${
                  railTab === 'devices'
                    ? 'border-b-2 border-emerald-400 text-emerald-300'
                    : 'text-zinc-500 hover:text-zinc-200'
                }`}
              >
                <HardDrive className="h-3.5 w-3.5" />
                Keys ({devices.length})
              </button>
              <button
                onClick={() => setRailTab('diagnostics')}
                className={`flex flex-1 items-center justify-center gap-1 py-2.5 transition ${
                  railTab === 'diagnostics'
                    ? 'border-b-2 border-emerald-400 text-emerald-300'
                    : 'text-zinc-500 hover:text-zinc-200'
                }`}
              >
                <Activity className="h-3.5 w-3.5" />
                Diag
              </button>
              <button
                onClick={() => setRailTab('account')}
                className={`flex flex-1 items-center justify-center gap-1 py-2.5 transition ${
                  railTab === 'account'
                    ? 'border-b-2 border-emerald-400 text-emerald-300'
                    : 'text-zinc-500 hover:text-zinc-200'
                }`}
              >
                <Settings className="h-3.5 w-3.5" />
                Logs
              </button>
              {session.user.role === 'admin' && (
                <button
                  onClick={() => setRailTab('admin')}
                  className={`flex flex-1 items-center justify-center gap-1 py-2.5 transition ${
                    railTab === 'admin'
                      ? 'border-b-2 border-emerald-400 text-emerald-300'
                      : 'text-zinc-500 hover:text-zinc-200'
                  }`}
                >
                  <Cpu className="h-3.5 w-3.5" />
                  Admin
                </button>
              )}
            </div>

            {/* Rail Tab Body */}
            <div className="flex-1 overflow-y-auto p-3">
              {railTab === 'locations' && (
                <div className="space-y-2">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-zinc-500" />
                    <input
                      type="text"
                      value={serverQuery}
                      onChange={(e) => setServerQuery(e.target.value)}
                      placeholder="Search country, city, or node..."
                      className="w-full rounded-lg border border-emerald-950/70 bg-[#040706] py-1.5 pl-8 pr-3 text-xs text-zinc-200 placeholder-zinc-600 focus:border-emerald-500 focus:outline-none"
                    />
                  </div>

                  {filteredServers.map((srv) => {
                    const selected = selectedServer?.id === srv.id;
                    const active = engine?.active_server_id === srv.id && isConnected;
                    const locked = srv.tier === 'premium' && session.user.plan_tier !== 'premium';
                    return (
                      <div
                        key={srv.id}
                        onClick={() => setSelectedServerId(srv.id)}
                        className={`cursor-pointer rounded-xl border p-2.5 transition ${
                          active
                            ? 'border-emerald-400/70 bg-emerald-500/15'
                            : selected
                              ? 'border-emerald-600/60 bg-[#0b1511]'
                              : 'border-emerald-950/60 bg-[#070d0b] hover:border-emerald-800/70'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5">
                            <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-emerald-900/60 bg-[#040706] font-mono text-[10px] font-bold text-emerald-300">
                              {srv.countryCode}
                            </span>
                            <div>
                              <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                                {srv.city}
                                {locked && <Lock className="h-3 w-3 text-amber-400" />}
                              </div>
                              <div className="text-[10px] text-zinc-400">
                                {srv.country} • <span className="font-mono">{srv.id}</span>
                              </div>
                            </div>
                          </div>

                          <div className="text-right">
                            <span
                              className={`inline-block rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                                srv.status === 'online'
                                  ? 'bg-emerald-500/20 text-emerald-300'
                                  : srv.status === 'offline'
                                    ? 'bg-rose-500/15 text-rose-300'
                                    : 'bg-zinc-800 text-zinc-400'
                              }`}
                            >
                              {srv.status}
                            </span>
                            <div className="mt-0.5 text-[10px] text-zinc-500">
                              {srv.tier === 'premium' ? 'PRO' : 'FREE'}
                              {srv.latencyMs !== null ? ` • ${srv.latencyMs}ms` : ''}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {railTab === 'devices' && (
                <div className="space-y-2.5">
                  <div className="rounded-xl border border-emerald-950/70 bg-[#040706] p-3 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-zinc-400">Plan Device Slots</span>
                      <span className="font-mono font-bold text-emerald-300">
                        {subscription?.registered_devices ?? devices.length} / {subscription?.max_devices ?? 1}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] text-zinc-500">
                      Private keys are generated locally using Curve25519 in Node crypto and never touch any server.
                    </p>
                  </div>

                  {devices.length === 0 ? (
                    <div className="rounded-xl border border-emerald-950/50 bg-[#040706]/50 p-4 text-center text-xs text-zinc-500">
                      No devices registered yet. Click Quick Connect to provision your first device automatically.
                    </div>
                  ) : (
                    devices.map((dev) => (
                      <div
                        key={dev.id}
                        className="flex items-center justify-between rounded-xl border border-emerald-950/60 bg-[#070d0b] p-2.5 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 font-semibold text-white">
                            <KeyRound className="h-3.5 w-3.5 text-emerald-400" />
                            <span className="truncate">{dev.device_name}</span>
                          </div>
                          <div className="mt-0.5 font-mono text-[10px] text-zinc-400">
                            {dev.server_id} • {dev.assigned_ip} • {dev.transport_mode}
                          </div>
                        </div>
                        <button
                          onClick={() => handleDeleteDevice(dev.id)}
                          title="Revoke device"
                          className="rounded-lg p-1.5 text-zinc-500 transition hover:bg-rose-500/15 hover:text-rose-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              )}

              {railTab === 'diagnostics' && (
                <div className="space-y-2.5 text-xs">
                  <div className="flex items-center justify-between rounded-xl border border-emerald-950/70 bg-[#040706] p-2.5">
                    <div>
                      <div className="font-semibold text-white">Network &amp; App Diagnostics</div>
                      <div className="text-[10px] text-zinc-500">
                        Captive portal, DNS, UDP/TCP, MTU &amp; 10 app probes
                      </div>
                    </div>
                    <button
                      onClick={handleRunDiagnostics}
                      disabled={runningDiag}
                      className="rounded-lg bg-emerald-500 px-2.5 py-1.5 text-[11px] font-bold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-60"
                    >
                      {runningDiag ? 'Testing...' : 'Run Audit'}
                    </button>
                  </div>

                  {diagError && (
                    <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-2.5 text-[11px] text-rose-300">
                      {diagError}
                    </div>
                  )}

                  {!diagReport && !runningDiag && (
                    <div className="rounded-xl border border-emerald-950/50 bg-[#040706]/50 p-4 text-center text-[11px] text-zinc-400">
                      Click <strong className="text-emerald-300">Run Audit</strong> to inspect Wi-Fi captive portals, DNS resolution, MTU, UDP STUN, firewall policy restrictions, and app compatibility.
                    </div>
                  )}

                  {diagReport && (
                    <>
                      {diagReport.issues.length === 0 ? (
                        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-2.5 text-[11px] text-emerald-300">
                          No network blockers detected. Tunnel context: {diagReport.tunnel_context.mode.toUpperCase()} • MTU {diagReport.tunnel_context.mtu}.
                        </div>
                      ) : (
                        <div className="space-y-1.5">
                          {diagReport.issues.map((issue) => (
                            <div
                              key={issue.code}
                              className={`rounded-xl border p-2.5 text-[11px] ${
                                issue.severity === 'blocker'
                                  ? 'border-rose-500/40 bg-rose-500/10 text-rose-200'
                                  : 'border-amber-500/40 bg-amber-500/10 text-amber-200'
                              }`}
                            >
                              <div className="font-bold">{issue.title}</div>
                              <div className="mt-0.5 text-[10px] opacity-90">{issue.detail}</div>
                            </div>
                          ))}
                        </div>
                      )}

                      <div className="rounded-xl border border-emerald-950/70 bg-[#040706] p-2.5 space-y-1.5">
                        <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                          Infrastructure Checks
                        </div>
                        {[
                          ['Captive Portal', diagReport.checks.captive_portal.status, diagReport.checks.captive_portal.detail],
                          ['DNS', diagReport.checks.dns.status, `${diagReport.checks.dns.resolver_mode} (${diagReport.checks.dns.latency_ms}ms)`],
                          ['Control Plane', diagReport.checks.control_plane.status, diagReport.checks.control_plane.detail],
                          ['VPN Endpoint', diagReport.checks.vpn_endpoint.status, diagReport.checks.vpn_endpoint.detail],
                          ['UDP / STUN', diagReport.checks.udp.status, diagReport.checks.udp.detail],
                          ['MTU / Loss', diagReport.checks.mtu.status, diagReport.checks.mtu.detail],
                          ['IPv4 / IPv6', diagReport.checks.ipv4_ipv6.status, diagReport.checks.ipv4_ipv6.detail],
                        ].map(([label, st, detail]) => (
                          <div key={String(label)} className="border-t border-emerald-950/50 pt-1.5 first:border-t-0 first:pt-0">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="font-semibold text-zinc-200">{label}</span>
                              <span
                                className={`rounded px-1.5 py-0.5 font-mono text-[9px] uppercase ${
                                  st === 'ok' || st === 'clear' || st === 'shielded' || st === 'ipv4_only'
                                    ? 'bg-emerald-500/20 text-emerald-300'
                                    : st === 'captive_portal' || st === 'policy_blocked' || st === 'dns_failure' || st === 'auth_failure' || st === 'tcp_failure' || st === 'packet_loss'
                                      ? 'bg-rose-500/20 text-rose-300'
                                      : 'bg-amber-500/20 text-amber-300'
                                }`}
                              >
                                {st}
                              </span>
                            </div>
                            <div className="mt-0.5 text-[10px] text-zinc-400">{detail}</div>
                          </div>
                        ))}
                      </div>

                      <div className="rounded-xl border border-emerald-950/70 bg-[#040706] p-2.5 space-y-1.5">
                        <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                          Application Compatibility ({diagReport.applications.filter((a) => a.status === 'ok').length}/{diagReport.applications.length} OK)
                        </div>
                        {diagReport.applications.map((appItem) => (
                          <div key={appItem.id} className="border-t border-emerald-950/50 pt-1.5 first:border-t-0 first:pt-0">
                            <div className="flex items-center justify-between text-[11px]">
                              <span className="font-semibold text-white">{appItem.name}</span>
                              <span
                                className={`rounded px-1.5 py-0.5 font-mono text-[9px] uppercase ${
                                  appItem.status === 'ok'
                                    ? 'bg-emerald-500/20 text-emerald-300'
                                    : appItem.status === 'degraded'
                                      ? 'bg-amber-500/20 text-amber-300'
                                      : 'bg-rose-500/20 text-rose-300'
                                }`}
                              >
                                {appItem.status === 'ok' ? `OK · ${appItem.latency_ms}ms` : appItem.root_cause}
                              </span>
                            </div>
                            <div className="mt-0.5 text-[10px] text-zinc-400">{appItem.detail}</div>
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              )}

              {railTab === 'account' && (
                <div className="space-y-3 text-xs">
                  <div className="rounded-xl border border-emerald-950/70 bg-[#040706] p-3 space-y-2">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                      Network Compatibility Profile
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="mb-1 block text-[10px] text-zinc-400">TUN MTU</label>
                        <select
                          value={mtuSetting}
                          disabled={isConnected}
                          onChange={(e) => setMtuSetting(Number(e.target.value))}
                          className="w-full rounded-lg border border-emerald-950/80 bg-[#070d0b] px-2 py-1 text-[11px] text-zinc-200 disabled:opacity-50"
                        >
                          <option value={1280}>1280 (Campus Safe)</option>
                          <option value={1360}>1360 (Balanced)</option>
                          <option value={1420}>1420 (Standard)</option>
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block text-[10px] text-zinc-400">IPv6 Handling</label>
                        <select
                          value={ipv6Mode}
                          disabled={isConnected}
                          onChange={(e) => setIpv6Mode(e.target.value as 'block_leak' | 'dual')}
                          className="w-full rounded-lg border border-emerald-950/80 bg-[#070d0b] px-2 py-1 text-[11px] text-zinc-200 disabled:opacity-50"
                        >
                          <option value="block_leak">Block IPv6 Leaks</option>
                          <option value="dual">Dual-Stack Pass</option>
                        </select>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 gap-1.5 pt-1 text-[11px] text-zinc-300">
                      <label className="flex cursor-pointer items-center justify-between rounded-lg border border-emerald-950/60 bg-[#070d0b] px-2.5 py-1.5">
                        <span>Kill Switch (Block leaks if TUN drops)</span>
                        <input
                          type="checkbox"
                          checked={killSwitchEnabled}
                          disabled={isConnected}
                          onChange={(e) => setKillSwitchEnabled(e.target.checked)}
                          className="h-3.5 w-3.5 accent-emerald-500"
                        />
                      </label>
                      <label className="flex cursor-pointer items-center justify-between rounded-lg border border-emerald-950/60 bg-[#070d0b] px-2.5 py-1.5">
                        <span>Auto-Reconnect on Drop / Wi-Fi Switch</span>
                        <input
                          type="checkbox"
                          checked={autoReconnectEnabled}
                          disabled={isConnected}
                          onChange={(e) => setAutoReconnectEnabled(e.target.checked)}
                          className="h-3.5 w-3.5 accent-emerald-500"
                        />
                      </label>
                    </div>
                  </div>
                  <div className="rounded-xl border border-emerald-950/70 bg-[#040706] p-3 space-y-1.5">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                      Control Plane API Endpoint
                    </div>
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        value={apiBaseUrl}
                        onChange={(e) => saveApiBase(e.target.value)}
                        className="flex-1 rounded-lg border border-emerald-950/80 bg-[#070d0b] px-2 py-1 font-mono text-[11px] text-zinc-200 focus:border-emerald-500 focus:outline-none"
                      />
                      <button
                        onClick={refreshControlPlane}
                        className="rounded-lg border border-emerald-900/70 bg-emerald-950/40 px-2 py-1 text-emerald-300 hover:bg-emerald-900/50"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="rounded-xl border border-emerald-950/70 bg-[#040706] p-3">
                    <div className="mb-1.5 flex items-center justify-between">
                      <span className="flex items-center gap-1.5 font-semibold text-zinc-300">
                        <Terminal className="h-3.5 w-3.5 text-emerald-400" />
                        Engine Telemetry
                      </span>
                      <span className="text-[10px] text-zinc-500">
                        {engine?.installed_binaries.xray ? 'Xray Ready' : 'Xray Missing'}
                      </span>
                    </div>
                    <div className="max-h-48 overflow-y-auto rounded-lg bg-black/70 p-2 font-mono text-[10px] text-emerald-300/90 space-y-0.5">
                      {(engine?.recent_logs || []).length === 0 ? (
                        <div className="text-zinc-600">No engine events yet.</div>
                      ) : (
                        engine?.recent_logs.map((line, i) => <div key={i}>{line}</div>)
                      )}
                    </div>
                  </div>
                </div>
              )}

              {railTab === 'admin' && session.user.role === 'admin' && (
                <div className="space-y-3 text-xs">
                  {adminOverview && (
                    <div className="grid grid-cols-3 gap-2">
                      <div className="rounded-xl border border-emerald-950/70 bg-[#040706] p-2.5 text-center">
                        <div className="text-base font-bold text-white">{adminOverview.total_users}</div>
                        <div className="text-[10px] text-zinc-500">Users</div>
                      </div>
                      <div className="rounded-xl border border-emerald-950/70 bg-[#040706] p-2.5 text-center">
                        <div className="text-base font-bold text-emerald-400">{adminOverview.pro_users}</div>
                        <div className="text-[10px] text-zinc-500">Pro Plan</div>
                      </div>
                      <div className="rounded-xl border border-emerald-950/70 bg-[#040706] p-2.5 text-center">
                        <div className="text-base font-bold text-cyan-300">{adminOverview.total_downloads}</div>
                        <div className="text-[10px] text-zinc-500">Downloads</div>
                      </div>
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                        User Plan, Sessions &amp; Admin
                      </span>
                      {adminUsers.some((u) => /^(e2e_|tunnel_)[^@]*@example\.com$/i.test(u.email)) && (
                        <button
                          onClick={handleAdminCleanupTests}
                          className="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-300 hover:border-amber-400"
                        >
                          Clean Test Users
                        </button>
                      )}
                    </div>
                    {adminUsers.map((u) => (
                      <div
                        key={u.id}
                        className="rounded-xl border border-emerald-950/60 bg-[#070d0b] p-2.5 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 truncate font-semibold text-white">
                              <span className="truncate">{u.full_name}</span>
                              {(u.active_sessions ?? 0) > 0 && (
                                <span className="rounded bg-cyan-500/20 px-1 py-0.5 font-mono text-[9px] text-cyan-300">
                                  LOGGED IN
                                </span>
                              )}
                            </div>
                            <div className="truncate text-[10px] text-zinc-400">
                              {u.email} • dev={u.device_count ?? 0}
                            </div>
                          </div>
                          <span className="shrink-0 rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] font-bold uppercase text-emerald-300">
                            {u.role} · {u.plan_tier}
                          </span>
                        </div>
                        <div className="flex gap-1.5">
                          <button
                            onClick={() => handleAdminPlanToggle(u)}
                            className="flex-1 rounded-lg border border-emerald-800/70 bg-emerald-950/30 py-1 text-[10px] font-semibold text-emerald-300 hover:bg-emerald-900/40"
                          >
                            {u.plan_tier === 'premium' ? 'Set Free' : 'Grant Pro'}
                          </button>
                          <button
                            onClick={() => handleAdminRoleToggle(u)}
                            disabled={u.id === session.user.id}
                            className="flex-1 rounded-lg border border-zinc-700 bg-zinc-900 py-1 text-[10px] font-semibold text-zinc-200 hover:bg-zinc-800 disabled:opacity-40"
                          >
                            {u.role === 'admin' ? 'Revoke Admin' : 'Make Admin (+Pro)'}
                          </button>
                          {u.id !== session.user.id && (
                            <button
                              onClick={() => handleAdminDeleteUser(u)}
                              title={`Delete ${u.email}`}
                              className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-2 py-1 text-[10px] font-semibold text-rose-300 hover:bg-rose-500/20"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </aside>

          {/* Right World Map Stage */}
          <main className="relative flex flex-1 flex-col overflow-y-auto bg-[#040706] p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold tracking-tight text-white">Global Stealth Exit Mesh</h2>
                <p className="text-[11px] text-zinc-400">
                  Click any regional beacon on the Natural Earth map to inspect or route encrypted VLESS-REALITY traffic.
                </p>
              </div>

              <div className="flex items-center gap-2">
                {publicIpInfo && (
                  <div className="flex items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                    <span className="font-mono font-semibold text-white">{publicIpInfo.public_ip}</span>
                    <span className="text-[10px] text-emerald-300">
                      {publicIpInfo.via_tunnel ? '(Via Tunnel)' : '(Direct)'}
                    </span>
                  </div>
                )}
                <button
                  onClick={handleRunDiagnostics}
                  disabled={runningDiag}
                  className="flex items-center gap-1.5 rounded-xl border border-emerald-900/70 bg-[#08100d] px-3 py-1.5 text-xs font-medium text-emerald-300 transition hover:border-emerald-500/50 hover:bg-emerald-950/40 disabled:opacity-60"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  {runningDiag ? 'Diagnosing...' : 'Run Diagnostics'}
                </button>
                <button
                  onClick={handleCheckIp}
                  disabled={checkingIp}
                  className="flex items-center gap-1.5 rounded-xl border border-emerald-900/70 bg-[#08100d] px-3 py-1.5 text-xs font-medium text-emerald-300 transition hover:border-emerald-500/50 hover:bg-emerald-950/40"
                >
                  <Activity className="h-3.5 w-3.5" />
                  {checkingIp ? 'Checking...' : 'Verify Public IP'}
                </button>
              </div>
            </div>

            {/* Interactive WorldMap Canvas */}
            <div className="relative flex-1 min-h-0">
              <WorldMap
                locations={servers}
                selectedId={selectedServer?.id}
                onSelect={(loc) => setSelectedServerId(loc.id)}
              />

              {/* Floating Selected Server Card */}
              {selectedServer && (
                <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-900/60 bg-[#070d0b]/95 px-4 py-3 backdrop-blur-md">
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/10">
                      <Server className="h-5 w-5 text-emerald-400" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-white">
                          {selectedServer.city}, {selectedServer.country}
                        </span>
                        <span className="rounded border border-emerald-900/70 bg-[#040706] px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">
                          {selectedServer.id}
                        </span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                            selectedServer.tier === 'premium'
                              ? 'bg-amber-500/15 text-amber-300'
                              : 'bg-emerald-500/15 text-emerald-300'
                          }`}
                        >
                          {selectedServer.tier === 'premium' ? 'Pro' : 'Free'}
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-zinc-400">{selectedServer.notes}</p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <div className="flex items-center gap-1.5 rounded-lg border border-emerald-950/80 bg-[#040706] px-2.5 py-1.5 text-[11px] text-zinc-300">
                      <Wifi className="h-3.5 w-3.5 text-emerald-400" />
                      <span>
                        {selectedServer.status.toUpperCase()}
                        {selectedServer.loadPercent !== null ? ` • Load ${selectedServer.loadPercent}%` : ''}
                      </span>
                    </div>

                    {selectedServer.status === 'online' ? (
                      <button
                        onClick={() => handleConnect(selectedServer.id)}
                        disabled={connecting}
                        className="flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-zinc-950 transition hover:bg-emerald-400 disabled:opacity-60"
                      >
                        <Zap className="h-3.5 w-3.5" />
                        {isConnected && engine?.active_server_id === selectedServer.id
                          ? 'Reconnect'
                          : `Connect ${selectedServer.city}`}
                      </button>
                    ) : (
                      <span className="rounded-xl border border-zinc-800 bg-zinc-900 px-3 py-2 text-xs font-medium text-zinc-400">
                        Deploy Node to Activate
                      </span>
                    )}
                  </div>
                </div>
              )}
            </div>
          </main>
        </div>
      )}
    </div>
  );
}
