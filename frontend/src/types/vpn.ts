export type ServerDeploymentStatus = 'planned' | 'offline' | 'online';

export type TransportMode =
  | 'vless-reality'
  | 'shadowsocks-2022'
  | 'wireguard'
  | 'wireguard-over-tls443';

export type DnsProtectionMode = 'standard' | 'malware' | 'adblock';

export interface ServerLocation {
  id: string;
  country: string;
  city: string;
  countryCode: string;
  regionLabel: string;
  tier: 'free' | 'premium';
  status: ServerDeploymentStatus;
  protocol: 'WireGuard';
  endpointHost?: string | null;
  listenPort?: number;
  latencyMs: number | null;
  loadPercent: number | null;
  cpuPercent?: number | null;
  ramPercent?: number | null;
  activePeers?: number;
  /** Percentage coordinates on the 1000x460 SVG world map */
  mapX: number;
  mapY: number;
  notes: string;
}

export interface SubscriptionPlan {
  id: 'free' | 'premium';
  name: string;
  monthlyUsd: string;
  annualUsd: string;
  tagline: string;
  maxDevices: string;
  serverAccess: string;
  highlighted?: boolean;
  features: string[];
  limitations?: string[];
}

export interface BackendHealthState {
  status: 'unknown' | 'checking' | 'unreachable' | 'online';
  checkedAt: string | null;
  endpoint: string;
  detail: string;
  serversTotal?: number;
  serversOnline?: number;
}

export interface FeatureSpec {
  id: string;
  title: string;
  category: 'Protocol' | 'Leak Defense' | 'Infrastructure' | 'Clients';
  summary: string;
  technicalDetail: string;
  implementationPhase: string;
}

export interface UserProfile {
  id: number;
  full_name: string;
  email: string;
  role: 'user' | 'admin';
  plan_tier: 'free' | 'premium';
  is_active: boolean;
  created_at: string;
  active_sessions?: number;
  device_count?: number;
  last_login_at?: string | null;
}

export interface AuthSession {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  user: UserProfile;
}

export interface DeviceRecord {
  id: number;
  user_id: number;
  server_id: string;
  device_name: string;
  platform: 'linux' | 'windows' | 'android' | 'macos' | 'other';
  transport_mode: TransportMode;
  public_key: string;
  assigned_ip: string;
  is_revoked: boolean;
  last_handshake_at: string | null;
  rx_bytes: number;
  tx_bytes: number;
  created_at: string;
}

export interface WireGuardConfigPayload {
  device_id: number;
  server_id: string;
  server_status: string;
  transport_mode: TransportMode;
  endpoint: string | null;
  server_public_key: string | null;
  assigned_address: string;
  dns: string;
  allowed_ips: string;
  config_text: string;
  share_uri?: string | null;
  deployment_ready: boolean;
  notice: string;
}

export interface SubscriptionStatus {
  plan_tier: 'free' | 'premium';
  max_devices: number;
  registered_devices: number;
  allowed_server_tiers: string[];
  payment_gateway_active: boolean;
  notice: string;
}

export interface SupportTicketRecord {
  id: number;
  email: string;
  topic: string;
  message: string;
  status: string;
  created_at: string;
}

export interface AdminOverview {
  total_users: number;
  admin_users: number;
  pro_users: number;
  free_users: number;
  active_devices: number;
  online_servers: number;
  total_servers: number;
  avg_cpu_percent: number | null;
  avg_ram_percent: number | null;
  total_rx_bytes: number;
  total_tx_bytes: number;
  open_tickets: number;
  total_downloads: number;
  downloads_by_platform: Record<string, number>;
}

export interface AuditLogRecord {
  id: number;
  actor_user_id: number | null;
  actor_email: string;
  action: string;
  target_type: string;
  target_id: string;
  detail: string;
  ip_address: string;
  created_at: string;
}

export interface LocalDaemonStatus {
  daemon_online: boolean;
  platform: string;
  tunnel_state: 'disconnected' | 'connecting' | 'connected' | 'error';
  active_device_id: number | null;
  active_server_id: string | null;
  active_transport: TransportMode | null;
  endpoint: string | null;
  assigned_ip: string | null;
  uptime_seconds: number;
  socks_proxy: string | null;
  http_proxy: string | null;
  installed_binaries: {
    xray: string | null;
    sslocal: string | null;
    wg: string | null;
    wg_quick: string | null;
    wireguard_exe: string | null;
  };
  installer?: {
    state: 'idle' | 'downloading' | 'extracting' | 'ready' | 'error';
    bytes_downloaded: number;
    total_bytes: number;
    percent: number;
    message: string;
  };
  last_error: string | null;
  recent_logs: string[];
}
