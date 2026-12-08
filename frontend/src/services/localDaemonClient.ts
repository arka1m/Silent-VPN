import type { DnsProtectionMode, LocalDaemonStatus, TransportMode } from '../types/vpn';

export const LOCAL_DAEMON_URL: string =
  import.meta.env.VITE_LOCAL_DAEMON_URL || 'http://127.0.0.1:41990';

export async function probeLocalDaemon(): Promise<LocalDaemonStatus | null> {
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 1500);
    const res = await fetch(`${LOCAL_DAEMON_URL}/local/status`, {
      signal: controller.signal,
    });
    window.clearTimeout(timer);
    if (!res.ok) return null;
    return (await res.json()) as LocalDaemonStatus;
  } catch {
    return null;
  }
}

export async function connectViaLocalDaemon(payload: {
  api_base_url: string;
  access_token: string;
  device_id: number;
  device_public_key: string;
  transport_mode: TransportMode;
  dns_mode?: DnsProtectionMode;
}): Promise<LocalDaemonStatus> {
  const res = await fetch(`${LOCAL_DAEMON_URL}/local/connect`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(body.detail || `Local daemon error (${res.status})`);
  }
  return body as LocalDaemonStatus;
}

export async function disconnectViaLocalDaemon(): Promise<LocalDaemonStatus> {
  const res = await fetch(`${LOCAL_DAEMON_URL}/local/disconnect`, { method: 'POST' });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(body.detail || `Local daemon disconnect error (${res.status})`);
  }
  return body as LocalDaemonStatus;
}

export async function checkPublicIpViaLocalDaemon(): Promise<{ public_ip: string; via_tunnel: boolean }> {
  const res = await fetch(`${LOCAL_DAEMON_URL}/local/public-ip`, { method: 'POST' });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(body.detail || `Public IP check failed (${res.status})`);
  }
  return body as { public_ip: string; via_tunnel: boolean };
}

export async function generateKeyViaLocalDaemon(): Promise<string | null> {
  try {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 1200);
    const res = await fetch(`${LOCAL_DAEMON_URL}/local/keygen`, {
      method: 'POST',
      signal: controller.signal,
    });
    window.clearTimeout(timer);
    if (!res.ok) return null;
    const body = (await res.json()) as { public_key?: string };
    return body.public_key ?? null;
  } catch {
    return null;
  }
}

export async function installXrayViaLocalDaemon(): Promise<{
  status: string;
  local_status: LocalDaemonStatus;
}> {
  const res = await fetch(`${LOCAL_DAEMON_URL}/local/install-xray`, { method: 'POST' });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(body.detail || `Xray auto-install failed (${res.status})`);
  }
  return body as { status: string; local_status: LocalDaemonStatus };
}
