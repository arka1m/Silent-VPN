import type {
  AdminOverview,
  AuditLogRecord,
  AuthSession,
  BackendHealthState,
  DeviceRecord,
  ServerLocation,
  SubscriptionStatus,
  SupportTicketRecord,
  TransportMode,
  UserProfile,
  WireGuardConfigPayload,
} from '../types/vpn';

export const API_BASE_URL: string =
  import.meta.env.VITE_API_BASE_URL || 'http://127.0.0.1:8000/api/v1';

interface AuthTokenHandlers {
  refreshAccessToken: () => Promise<string | null>;
  onAuthFailure?: () => void;
}

let tokenHandlers: AuthTokenHandlers | null = null;
let inflightRefresh: Promise<string | null> | null = null;

export function setAuthTokenHandlers(handlers: AuthTokenHandlers | null): void {
  tokenHandlers = handlers;
}

async function runSingleFlightRefresh(): Promise<string | null> {
  if (!tokenHandlers) return null;
  if (!inflightRefresh) {
    inflightRefresh = tokenHandlers
      .refreshAccessToken()
      .catch(() => null)
      .finally(() => {
        inflightRefresh = null;
      });
  }
  return inflightRefresh;
}

interface ApiServerRow {
  id: string;
  country: string;
  city: string;
  country_code: string;
  region_label: string;
  tier: 'free' | 'premium';
  status: 'planned' | 'offline' | 'online';
  protocol: 'WireGuard';
  endpoint_host: string | null;
  listen_port: number;
  latency_ms: number | null;
  load_percent: number | null;
  cpu_percent: number | null;
  ram_percent: number | null;
  active_peers: number;
  map_x: number;
  map_y: number;
  notes: string;
}

async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
  accessToken?: string | null,
  _retried: boolean = false
): Promise<T> {
  const headers = new Headers(options.headers);
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  headers.set('Accept', 'application/json');
  if (accessToken) {
    headers.set('Authorization', `Bearer ${accessToken}`);
  }

  let controller: AbortController | null = null;
  let timer: number | undefined;
  if (!options.signal && typeof AbortController !== 'undefined') {
    controller = new AbortController();
    timer = window.setTimeout(() => controller?.abort(), 15000);
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...options,
      headers,
      signal: options.signal ?? controller?.signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error(`Request to SILENT VPN server (${API_BASE_URL}) timed out. Please try again.`);
    }
    if (
      err instanceof TypeError ||
      (err instanceof Error &&
        /failed to fetch|networkerror|load failed|network request failed/i.test(err.message))
    ) {
      throw new Error(
        `Unable to reach SILENT VPN backend server (${API_BASE_URL}). Verify the backend service is running.`
      );
    }
    throw err;
  } finally {
    if (timer !== undefined) window.clearTimeout(timer);
  }

  // Automatic single-flight access-token renewal on 401 (never infinite loops)
  if (
    response.status === 401 &&
    accessToken &&
    !_retried &&
    path !== '/auth/refresh' &&
    path !== '/auth/login' &&
    path !== '/auth/register' &&
    tokenHandlers
  ) {
    const freshToken = await runSingleFlightRefresh();
    if (freshToken) {
      return apiRequest<T>(path, options, freshToken, true);
    }
    tokenHandlers.onAuthFailure?.();
  }

  const isJson = response.headers.get('content-type')?.includes('application/json');
  const body = isJson ? await response.json() : null;

  if (!response.ok) {
    const rawArrayMsg =
      body && Array.isArray(body.detail) && typeof body.detail[0]?.msg === 'string'
        ? String(body.detail[0].msg).replace(/^Value error,\s*/i, '')
        : null;
    const detail =
      (body && typeof body.detail === 'string' && body.detail) ||
      rawArrayMsg ||
      `Request failed (HTTP ${response.status})`;
    throw new Error(detail);
  }
  return body as T;
}

export async function probeBackendHealth(): Promise<BackendHealthState> {
  const endpoint = `${API_BASE_URL}/health`;
  const checkedAt = new Date().toISOString();

  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 3500);
    const response = await fetch(endpoint, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    window.clearTimeout(timer);

    if (!response.ok) {
      return {
        status: 'unreachable',
        checkedAt,
        endpoint,
        detail: `API responded with HTTP ${response.status}`,
      };
    }

    const data = (await response.json()) as {
      servers_total?: number;
      servers_online?: number;
      database?: string;
    };

    return {
      status: 'online',
      checkedAt,
      endpoint,
      serversTotal: data.servers_total ?? 0,
      serversOnline: data.servers_online ?? 0,
      detail: `Control Plane online · DB: ${data.database ?? 'connected'} · Nodes online: ${data.servers_online ?? 0}/${data.servers_total ?? 0}`,
    };
  } catch {
    return {
      status: 'unreachable',
      checkedAt,
      endpoint,
      detail: `Control Plane unreachable at ${endpoint}. Start FastAPI backend on port 8000.`,
    };
  }
}

export async function fetchServers(): Promise<ServerLocation[]> {
  const rows = await apiRequest<ApiServerRow[]>('/servers');
  return rows.map((r) => ({
    id: r.id,
    country: r.country,
    city: r.city,
    countryCode: r.country_code,
    regionLabel: r.region_label,
    tier: r.tier,
    status: r.status,
    protocol: r.protocol,
    endpointHost: r.endpoint_host,
    listenPort: r.listen_port,
    latencyMs: r.latency_ms,
    loadPercent: r.load_percent,
    cpuPercent: r.cpu_percent,
    ramPercent: r.ram_percent,
    activePeers: r.active_peers,
    mapX: r.map_x,
    mapY: r.map_y,
    notes: r.notes,
  }));
}

export function fetchFastestServer(accessToken?: string | null): Promise<ServerLocation> {
  return apiRequest<ApiServerRow>('/servers/fastest', {}, accessToken).then((r) => ({
    id: r.id,
    country: r.country,
    city: r.city,
    countryCode: r.country_code,
    regionLabel: r.region_label,
    tier: r.tier,
    status: r.status,
    protocol: r.protocol,
    endpointHost: r.endpoint_host,
    listenPort: r.listen_port,
    latencyMs: r.latency_ms,
    loadPercent: r.load_percent,
    cpuPercent: r.cpu_percent,
    ramPercent: r.ram_percent,
    activePeers: r.active_peers,
    mapX: r.map_x,
    mapY: r.map_y,
    notes: r.notes,
  }));
}

export function registerAccount(payload: {
  full_name: string;
  email: string;
  password: string;
  confirm_password?: string;
  accepted_terms?: boolean;
}): Promise<AuthSession> {
  return apiRequest<AuthSession>('/auth/register', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function loginAccount(payload: {
  email: string;
  password: string;
}): Promise<AuthSession> {
  return apiRequest<AuthSession>('/auth/login', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function refreshSessionTokens(refreshToken: string): Promise<AuthSession> {
  return apiRequest<AuthSession>('/auth/refresh', {
    method: 'POST',
    body: JSON.stringify({ refresh_token: refreshToken }),
  });
}

export function logoutAccount(refreshToken: string, accessToken: string): Promise<{ status: string }> {
  return apiRequest<{ status: string }>(
    '/auth/logout',
    {
      method: 'POST',
      body: JSON.stringify({ refresh_token: refreshToken }),
    },
    accessToken
  );
}

export function requestPasswordReset(
  email: string
): Promise<{ message: string; cooldown_seconds: number; expires_in_seconds: number }> {
  return apiRequest<{ message: string; cooldown_seconds: number; expires_in_seconds: number }>(
    '/auth/forgot-password',
    {
      method: 'POST',
      body: JSON.stringify({ email }),
    }
  );
}

export function verifyPasswordResetOtp(
  email: string,
  otp: string
): Promise<{ verified: boolean; reset_token: string; expires_in_seconds: number }> {
  return apiRequest<{ verified: boolean; reset_token: string; expires_in_seconds: number }>(
    '/auth/verify-reset-otp',
    {
      method: 'POST',
      body: JSON.stringify({ email, otp }),
    }
  );
}

export function submitPasswordReset(
  resetToken: string,
  newPassword: string,
  confirmPassword: string
): Promise<{ status: string }> {
  return apiRequest<{ status: string }>('/auth/reset-password', {
    method: 'POST',
    body: JSON.stringify({
      reset_token: resetToken,
      new_password: newPassword,
      confirm_password: confirmPassword,
    }),
  });
}

export function fetchMe(accessToken: string): Promise<UserProfile> {
  return apiRequest<UserProfile>('/users/me', {}, accessToken);
}

export function fetchMySubscription(accessToken: string): Promise<SubscriptionStatus> {
  return apiRequest<SubscriptionStatus>('/users/me/subscription', {}, accessToken);
}

export function fetchMyDevices(accessToken: string): Promise<DeviceRecord[]> {
  return apiRequest<DeviceRecord[]>('/devices', {}, accessToken);
}

export function registerNewDevice(
  accessToken: string,
  payload: {
    device_name: string;
    platform: 'linux' | 'windows' | 'android' | 'macos' | 'other';
    transport_mode: TransportMode;
    server_id: string;
    public_key: string;
  }
): Promise<DeviceRecord> {
  return apiRequest<DeviceRecord>(
    '/devices',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
    accessToken
  );
}

export function fetchDeviceConfig(
  accessToken: string,
  deviceId: number,
  transport?: TransportMode
): Promise<WireGuardConfigPayload> {
  const qs = transport ? `?transport=${encodeURIComponent(transport)}` : '';
  return apiRequest<WireGuardConfigPayload>(`/devices/${deviceId}/config${qs}`, {}, accessToken);
}

export function revokeMyDevice(accessToken: string, deviceId: number): Promise<{ status: string }> {
  return apiRequest<{ status: string }>(`/devices/${deviceId}`, { method: 'DELETE' }, accessToken);
}

export function createSupportTicket(payload: {
  email: string;
  topic: string;
  message: string;
}): Promise<SupportTicketRecord> {
  return apiRequest<SupportTicketRecord>('/support/tickets', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchAdminOverview(accessToken: string): Promise<AdminOverview> {
  return apiRequest<AdminOverview>('/admin/overview', {}, accessToken);
}

export function fetchAdminUsers(accessToken: string): Promise<UserProfile[]> {
  return apiRequest<UserProfile[]>('/admin/users', {}, accessToken);
}

export function adminSetUserPlan(
  accessToken: string,
  userId: number,
  planTier: 'free' | 'premium'
): Promise<UserProfile> {
  return apiRequest<UserProfile>(
    `/admin/users/${userId}/plan?plan_tier=${planTier}`,
    { method: 'POST' },
    accessToken
  );
}

export function adminSetUserRole(
  accessToken: string,
  userId: number,
  role: 'user' | 'admin'
): Promise<UserProfile> {
  return apiRequest<UserProfile>(
    `/admin/users/${userId}/role?role=${role}`,
    { method: 'POST' },
    accessToken
  );
}

export function adminDeleteUser(
  accessToken: string,
  userId: number
): Promise<{ status: string; user_id: number; email: string }> {
  return apiRequest<{ status: string; user_id: number; email: string }>(
    `/admin/users/${userId}`,
    { method: 'DELETE' },
    accessToken
  );
}

export function adminCleanupTestAccounts(
  accessToken: string
): Promise<{ deleted_users: number }> {
  return apiRequest<{ deleted_users: number }>(
    '/admin/users/cleanup-test-accounts',
    { method: 'POST' },
    accessToken
  );
}

export function fetchAdminDevices(accessToken: string): Promise<DeviceRecord[]> {
  return apiRequest<DeviceRecord[]>('/admin/devices', {}, accessToken);
}

export function adminRevokeDevice(accessToken: string, deviceId: number): Promise<DeviceRecord> {
  return apiRequest<DeviceRecord>(`/admin/devices/${deviceId}/revoke`, { method: 'POST' }, accessToken);
}

export function fetchAdminAuditLogs(accessToken: string): Promise<AuditLogRecord[]> {
  return apiRequest<AuditLogRecord[]>('/admin/audit-logs?limit=50', {}, accessToken);
}

export function fetchAdminTickets(accessToken: string): Promise<SupportTicketRecord[]> {
  return apiRequest<SupportTicketRecord[]>('/admin/tickets', {}, accessToken);
}

export function adminUpdateTicketStatus(
  accessToken: string,
  ticketId: number,
  ticketStatus: 'open' | 'in_progress' | 'resolved'
): Promise<SupportTicketRecord> {
  return apiRequest<SupportTicketRecord>(
    `/admin/tickets/${ticketId}/status?ticket_status=${ticketStatus}`,
    { method: 'POST' },
    accessToken
  );
}

export function fetchAdminVmCommand(
  accessToken: string,
  serverId: string = 'sg-sin-01',
  controlPlaneHost: string = '192.168.56.1'
): Promise<{ server_id: string; command: string }> {
  return apiRequest<{ server_id: string; command: string }>(
    `/admin/vm-command?server_id=${encodeURIComponent(serverId)}&control_plane_host=${encodeURIComponent(controlPlaneHost)}`,
    {},
    accessToken
  );
}

export function trackClientDownload(
  platform: 'windows' | 'macos' | 'linux' | 'android' | 'all'
): void {
  fetch(`${API_BASE_URL}/downloads/track`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ platform }),
    keepalive: true,
  }).catch(() => undefined);
}
