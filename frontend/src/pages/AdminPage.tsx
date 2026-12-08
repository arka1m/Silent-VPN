import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Activity, Cpu, Database, Download, Lock, RefreshCw, Search, ShieldAlert, Trash2, Users } from 'lucide-react';
import { StatusBadge } from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import {
  adminCleanupTestAccounts,
  adminDeleteUser,
  adminRevokeDevice,
  adminSetUserPlan,
  adminSetUserRole,
  adminUpdateTicketStatus,
  fetchAdminAuditLogs,
  fetchAdminDevices,
  fetchAdminOverview,
  fetchAdminTickets,
  fetchAdminUsers,
  fetchAdminVmCommand,
} from '../services/apiClient';
import type {
  AdminOverview,
  AuditLogRecord,
  DeviceRecord,
  SupportTicketRecord,
  UserProfile,
} from '../types/vpn';

export const AdminPage: React.FC = () => {
  const { user, accessToken, isAuthenticated } = useAuth();
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [devices, setDevices] = useState<DeviceRecord[]>([]);
  const [logs, setLogs] = useState<AuditLogRecord[]>([]);
  const [tickets, setTickets] = useState<SupportTicketRecord[]>([]);
  const [vmCommand, setVmCommand] = useState<string>('');
  const [vmServerId, setVmServerId] = useState<string>('sg-sin-01');
  const [userSearch, setUserSearch] = useState<string>('');
  const [error, setError] = useState<string | null>(null);

  const isAdmin = Boolean(isAuthenticated && user?.role === 'admin' && accessToken);

  const loadAdminData = async () => {
    if (!accessToken || user?.role !== 'admin') return;
    setError(null);
    try {
      const [ov, usrList, devList, auditList, ticketList, vmCmd] = await Promise.all([
        fetchAdminOverview(accessToken),
        fetchAdminUsers(accessToken),
        fetchAdminDevices(accessToken),
        fetchAdminAuditLogs(accessToken),
        fetchAdminTickets(accessToken),
        fetchAdminVmCommand(accessToken, vmServerId),
      ]);
      setOverview(ov);
      setUsers(usrList);
      setDevices(devList);
      setLogs(auditList);
      setTickets(ticketList);
      setVmCommand(vmCmd.command);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load admin telemetry.');
    }
  };

  useEffect(() => {
    void loadAdminData();
    if (!accessToken || user?.role !== 'admin') return;
    const timer = window.setInterval(() => {
      void loadAdminData();
    }, 15000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accessToken, user?.role]);

  const handlePlanToggle = async (targetUser: UserProfile) => {
    if (!accessToken) return;
    setError(null);
    try {
      const nextPlan = targetUser.plan_tier === 'free' ? 'premium' : 'free';
      await adminSetUserPlan(accessToken, targetUser.id, nextPlan);
      await loadAdminData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update user plan.');
    }
  };

  const handleRoleToggle = async (targetUser: UserProfile) => {
    if (!accessToken) return;
    setError(null);
    try {
      const nextRole = targetUser.role === 'admin' ? 'user' : 'admin';
      await adminSetUserRole(accessToken, targetUser.id, nextRole);
      await loadAdminData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update user role.');
    }
  };

  const handleDeleteUser = async (targetUser: UserProfile) => {
    if (!accessToken || targetUser.id === user?.id) return;
    setError(null);
    try {
      await adminDeleteUser(accessToken, targetUser.id);
      await loadAdminData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to remove user.');
    }
  };

  const handleCleanupTestUsers = async () => {
    if (!accessToken) return;
    setError(null);
    try {
      await adminCleanupTestAccounts(accessToken);
      await loadAdminData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to clean up test accounts.');
    }
  };

  const handleRevoke = async (deviceId: number) => {
    if (!accessToken) return;
    await adminRevokeDevice(accessToken, deviceId);
    await loadAdminData();
  };

  const handleResolveTicket = async (ticketId: number) => {
    if (!accessToken) return;
    await adminUpdateTicketStatus(accessToken, ticketId, 'resolved');
    await loadAdminData();
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
      <div className="mb-8 flex flex-col justify-between gap-4 rounded-2xl border border-red-500/30 bg-[#12090a] p-6 sm:flex-row sm:items-center">
        <div className="flex items-start gap-3">
          <ShieldAlert className="mt-0.5 h-6 w-6 shrink-0 text-red-400" />
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-bold text-white">SILENT VPN Admin Console</h1>
              <StatusBadge
                tone={isAdmin ? 'online' : 'offline'}
                label={isAdmin ? 'RBAC Verified · Admin' : 'RBAC Locked · Auth Required'}
              />
            </div>
            <p className="mt-1 text-sm text-zinc-300">
              Administrative telemetry, user/device management, and immutable audit logs require a
              verified <code className="font-mono text-[#00ff88]">role: admin</code> JWT.
            </p>
          </div>
        </div>
        {isAdmin ? (
          <button
            type="button"
            onClick={() => void loadAdminData()}
            className="inline-flex shrink-0 items-center gap-2 rounded-xl border border-[#00ff88]/40 bg-[#08120e] px-4 py-2.5 text-xs font-mono uppercase text-[#00ff88]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh Telemetry
          </button>
        ) : (
          <Link
            to="/login"
            className="inline-flex shrink-0 items-center gap-2 rounded-xl border border-red-400/40 bg-[#08120e] px-4 py-2.5 text-xs font-mono uppercase text-red-200 hover:border-red-300"
          >
            <Lock className="h-3.5 w-3.5" />
            Admin Login
          </Link>
        )}
      </div>

      {error && (
        <div className="mb-6 rounded-xl border border-red-500/40 bg-red-500/10 p-4 text-xs text-red-300">
          {error}
        </div>
      )}

      {/* Telemetry Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          {
            label: 'Registered Users',
            icon: Users,
            value: overview ? String(overview.total_users) : '--',
            subtext: overview
              ? `Admins: ${overview.admin_users} · Pro: ${overview.pro_users} · Free: ${overview.free_users}`
              : 'Awaiting Admin JWT',
          },
          {
            label: 'Active Devices / Peers',
            icon: Activity,
            value: overview ? String(overview.active_devices) : '--',
            subtext: overview ? 'Live Backend Query' : 'Awaiting Admin JWT',
          },
          {
            label: 'Total Client Downloads',
            icon: Download,
            value: overview ? String(overview.total_downloads) : '--',
            subtext: overview
              ? `Win: ${overview.downloads_by_platform?.windows ?? 0} · Mac: ${overview.downloads_by_platform?.macos ?? 0} · Linux: ${overview.downloads_by_platform?.linux ?? 0} · Android: ${overview.downloads_by_platform?.android ?? 0}`
              : 'Awaiting Admin JWT',
          },
          {
            label: 'Cluster CPU / RAM',
            icon: Cpu,
            value:
              overview && overview.avg_cpu_percent !== null
                ? `${overview.avg_cpu_percent}% / ${overview.avg_ram_percent}%`
                : '-- / --',
            subtext: overview ? `Live Nodes: ${overview.online_servers}/${overview.total_servers}` : 'Awaiting Admin JWT',
          },
        ].map(({ label, icon: Icon, value, subtext }) => (
          <div key={label} className="rounded-2xl border border-emerald-500/15 bg-[#08120e] p-5">
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <span>{label}</span>
              <Icon className="h-4 w-4 text-zinc-500" />
            </div>
            <div className="mt-3 font-mono text-2xl font-bold text-zinc-200">{value}</div>
            <div className="mt-1 font-mono text-[11px] text-zinc-500">{subtext}</div>
          </div>
        ))}
      </div>

      {isAdmin ? (
        <div className="mt-8 grid gap-6 lg:grid-cols-2">
          {/* Users Management */}
          <div className="rounded-2xl border border-emerald-500/20 bg-[#08120e] p-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-base font-bold text-white">
                <Users className="h-4 w-4 text-[#00ff88]" />
                Users ({users.length})
              </h2>
              <div className="flex flex-wrap items-center gap-2">
                {users.some((u) => /^(e2e_|tunnel_)[^@]*@example\.com$/i.test(u.email)) && (
                  <button
                    type="button"
                    onClick={() => void handleCleanupTestUsers()}
                    className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 font-mono text-[11px] font-semibold text-amber-300 hover:border-amber-400"
                  >
                    Clean Test Users
                  </button>
                )}
                {overview && (
                  <span className="font-mono text-[11px] text-zinc-400">
                    {overview.admin_users} Admin(s) · Admins inherit Pro automatically
                  </span>
                )}
              </div>
            </div>
            <div className="relative mb-3">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-zinc-500" />
              <input
                type="search"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="Search user email to promote Admin, change plan, or delete..."
                aria-label="Search users"
                className="w-full rounded-xl border border-emerald-500/20 bg-[#040706] py-2 pl-8 pr-3 text-xs text-white placeholder:text-zinc-500 focus:border-[#00ff88] focus:outline-none"
              />
            </div>
            <div className="space-y-2.5">
              {users
                .filter((u) =>
                  !userSearch.trim() ? true : u.email.toLowerCase().includes(userSearch.trim().toLowerCase())
                )
                .map((u) => {
                const isSelf = u.id === user?.id;
                const activeSessions = u.active_sessions ?? 0;
                return (
                  <div
                    key={u.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#040706] px-4 py-3 text-xs"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-2 font-semibold text-white">
                        <span>{u.email}</span>
                        {u.role === 'admin' && (
                          <span className="rounded bg-[#00ff88]/15 px-1.5 py-0.5 font-mono text-[10px] uppercase text-[#00ff88]">
                            ADMIN + PRO
                          </span>
                        )}
                        {activeSessions > 0 && (
                          <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 font-mono text-[10px] text-cyan-300">
                            LOGGED IN ({activeSessions})
                          </span>
                        )}
                      </div>
                      <div className="font-mono text-[11px] text-zinc-500">
                        role={u.role} · plan={u.plan_tier} · devices={u.device_count ?? 0}
                        {u.last_login_at ? ` · seen=${new Date(u.last_login_at).toLocaleString()}` : ''}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handlePlanToggle(u)}
                        className="rounded-lg border border-emerald-500/30 px-2.5 py-1 font-mono text-[11px] text-[#00ff88] hover:border-[#00ff88]"
                      >
                        Switch to {u.plan_tier === 'free' ? 'PREMIUM' : 'FREE'}
                      </button>
                      <button
                        type="button"
                        disabled={isSelf}
                        title={
                          isSelf
                            ? 'You cannot demote your current signed-in admin account'
                            : u.role === 'admin'
                              ? 'Revoke admin role'
                              : 'Promote user to admin (grants Admin Console + Pro access)'
                        }
                        onClick={() => void handleRoleToggle(u)}
                        className={`rounded-lg border px-2.5 py-1 font-mono text-[11px] transition ${
                          isSelf
                            ? 'cursor-not-allowed border-zinc-700 text-zinc-500'
                            : u.role === 'admin'
                              ? 'border-amber-500/40 text-amber-300 hover:border-amber-400'
                              : 'border-cyan-500/40 text-cyan-300 hover:border-cyan-400'
                        }`}
                      >
                        {isSelf ? 'Current Admin' : u.role === 'admin' ? 'Revoke Admin' : 'Make Admin (+ Pro)'}
                      </button>
                      {!isSelf && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteUser(u)}
                          title={`Delete user ${u.email}`}
                          aria-label={`Delete user ${u.email}`}
                          className="inline-flex items-center gap-1 rounded-lg border border-red-500/40 bg-red-500/10 px-2 py-1 font-mono text-[11px] text-red-300 hover:border-red-400"
                        >
                          <Trash2 className="h-3 w-3" />
                          Delete
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Device Revocation & Audit Logs */}
          <div className="space-y-6">
            <div className="rounded-2xl border border-emerald-500/20 bg-[#08120e] p-6">
              <h2 className="mb-4 flex items-center gap-2 text-base font-bold text-white">
                <Database className="h-4 w-4 text-[#00ff88]" />
                Registered Devices ({devices.length})
              </h2>
              {devices.length === 0 ? (
                <p className="text-xs text-zinc-500">No devices registered.</p>
              ) : (
                <div className="space-y-2">
                  {devices.map((d) => (
                    <div
                      key={d.id}
                      className="flex items-center justify-between rounded-xl bg-[#040706] px-4 py-2.5 text-xs"
                    >
                      <div className="font-mono">
                        <span className="text-white">{d.device_name}</span> · {d.assigned_ip}
                      </div>
                      {d.is_revoked ? (
                        <StatusBadge tone="offline" label="Revoked" />
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handleRevoke(d.id)}
                          className="rounded-lg border border-red-500/40 px-2.5 py-1 font-mono text-[11px] text-red-300"
                        >
                          Revoke
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-emerald-500/20 bg-[#08120e] p-6">
              <h2 className="mb-3 font-mono text-xs uppercase tracking-wider text-[#00ff88]">
                Support Tickets ({tickets.length})
              </h2>
              {tickets.length === 0 ? (
                <p className="text-xs text-zinc-500">No support tickets submitted.</p>
              ) : (
                <div className="max-h-48 space-y-2 overflow-y-auto text-xs">
                  {tickets.map((t) => (
                    <div
                      key={t.id}
                      className="flex items-center justify-between gap-2 rounded-lg bg-[#040706] p-2.5"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-semibold text-white">
                          #{t.id} · {t.topic} ({t.email})
                        </div>
                        <div className="truncate text-zinc-400">{t.message}</div>
                      </div>
                      {t.status === 'resolved' ? (
                        <StatusBadge tone="online" label="Resolved" />
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handleResolveTicket(t.id)}
                          className="shrink-0 rounded-lg border border-emerald-500/35 px-2.5 py-1 font-mono text-[11px] text-[#00ff88]"
                        >
                          Resolve
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-emerald-500/20 bg-[#08120e] p-6">
              <h2 className="mb-3 font-mono text-xs uppercase tracking-wider text-[#00ff88]">
                Admin &amp; Security Audit Log ({logs.length})
              </h2>
              <div className="max-h-64 space-y-2 overflow-y-auto font-mono text-[11px] text-zinc-300">
                {logs.map((log) => (
                  <div key={log.id} className="rounded-lg bg-[#040706] p-2.5">
                    <span className="text-[#00ff88]">[{log.action}]</span> {log.actor_email} →{' '}
                    {log.target_type}:{log.target_id}{' '}
                    <span className="text-zinc-500">{log.detail}</span>
                  </div>
                ))}
              </div>
            </div>

            {vmCommand && (
              <div className="rounded-2xl border border-emerald-500/20 bg-[#08120e] p-6">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <h2 className="font-mono text-xs uppercase tracking-wider text-[#00ff88]">
                    Ubuntu VM Node Provisioning Command
                  </h2>
                  <select
                    value={vmServerId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setVmServerId(nextId);
                      if (accessToken) {
                        void fetchAdminVmCommand(accessToken, nextId).then((r) =>
                          setVmCommand(r.command)
                        );
                      }
                    }}
                    className="rounded-lg border border-emerald-500/25 bg-[#040706] px-2 py-1 font-mono text-xs text-white"
                  >
                    <option value="sg-sin-01">Singapore (sg-sin-01)</option>
                    <option value="in-bom-01">India (in-bom-01)</option>
                    <option value="de-fra-01">Germany (de-fra-01)</option>
                    <option value="us-nyc-01">United States (us-nyc-01)</option>
                    <option value="uk-lon-01">United Kingdom (uk-lon-01)</option>
                  </select>
                </div>
                <pre className="overflow-x-auto rounded-xl bg-[#040706] p-3 font-mono text-[11px] text-emerald-200">
                  {vmCommand}
                </pre>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="mt-6 rounded-2xl border border-emerald-500/15 bg-[#08120e] p-6 font-mono text-xs text-zinc-400">
          <div className="text-[#00ff88]">ADMIN_AUDIT_STREAM // LOCKED</div>
          <div className="mt-3 rounded-xl bg-[#040706] p-4">
            [STANDBY] Sign in with an administrator account (promoted via{' '}
            <code>scripts/create_admin.py</code>) to inspect live users, nodes, devices, and audit
            events.
          </div>
        </div>
      )}
    </div>
  );
};
