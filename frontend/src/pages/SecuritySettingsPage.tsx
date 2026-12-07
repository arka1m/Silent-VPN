import React, { useState } from 'react';
import { Info, Lock, ShieldAlert } from 'lucide-react';
import { DashboardLayout } from '../components/DashboardLayout';
import { StatusBadge } from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';

interface PolicyToggle {
  id: string;
  title: string;
  description: string;
  mechanism: string;
  phase: string;
  defaultDraft: boolean;
}

const POLICIES: PolicyToggle[] = [
  {
    id: 'kill-switch',
    title: 'VPN Kill Switch',
    description: 'Block all outbound traffic outside wg0 if the encrypted WireGuard tunnel disconnects.',
    mechanism: 'Linux nftables / Windows WFP / Android VpnService lockdown',
    phase: 'Phase 8',
    defaultDraft: true,
  },
  {
    id: 'dns-leak',
    title: 'DNS Leak Protection',
    description: 'Force all DNS queries to the exit node’s local Unbound resolver (10.66.0.1:53).',
    mechanism: 'Drop outbound UDP/TCP port 53 & 853 on non-tunnel interfaces',
    phase: 'Phase 3 & 8',
    defaultDraft: true,
  },
  {
    id: 'ipv6-leak',
    title: 'IPv6 Leak Protection',
    description: 'Disable or drop native IPv6 egress when connected to an IPv4-only WireGuard tunnel.',
    mechanism: 'Client firewall IPv6 drop rule while tunnel active',
    phase: 'Phase 8',
    defaultDraft: true,
  },
  {
    id: 'auto-reconnect',
    title: 'Automatic Reconnection',
    description: 'Automatically re-establish WireGuard handshakes on Wi-Fi/cellular network changes.',
    mechanism: 'PersistentKeepalive=25 + client network monitor',
    phase: 'Phase 7',
    defaultDraft: true,
  },
  {
    id: 'split-tunnel',
    title: 'Split Tunneling (Pro)',
    description: 'Allow trusted local subnets or selected applications to bypass the VPN tunnel.',
    mechanism: 'Policy routing tables & cgroup/WFP filters',
    phase: 'Phase 8',
    defaultDraft: false,
  },
];

export const SecuritySettingsPage: React.FC = () => {
  const { user } = useAuth();
  const hasProAccess = Boolean(user && (user.role === 'admin' || user.plan_tier === 'premium'));
  const [draftPrefs, setDraftPrefs] = useState<Record<string, boolean>>(
    Object.fromEntries(POLICIES.map((p) => [p.id, p.defaultDraft]))
  );

  return (
    <DashboardLayout
      title="Security & Anti-Leak Controls"
      subtitle="Draft your client security profile. Enforcement occurs inside the native OS clients in Phase 7–8."
    >
      <div className="mb-6 flex items-start gap-3 rounded-2xl border border-emerald-500/20 bg-[#08120e] p-4 text-xs text-zinc-300">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#00ff88]" />
        <span>
          Browser security boundaries prevent web pages from editing OS firewalls. Changes below
          stage your policy preferences until synced with the Phase 5 API and Phase 7/8 desktop &amp;
          mobile apps.
        </span>
      </div>

      <div className="space-y-4">
        {POLICIES.map((policy) => {
          const isProLocked = policy.id === 'split-tunnel' && !hasProAccess;
          const enabled = !isProLocked && draftPrefs[policy.id];
          return (
            <div
              key={policy.id}
              className="glow-card flex flex-col justify-between gap-4 rounded-2xl border border-emerald-500/20 bg-[#08120e] p-5 sm:flex-row sm:items-center"
            >
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2.5">
                  <ShieldAlert className="h-4 w-4 text-[#00ff88]" />
                  <h2 className="text-base font-bold text-white">{policy.title}</h2>
                  <StatusBadge tone="guarded" label={`Enforced in ${policy.phase}`} />
                </div>
                <p className="text-sm text-zinc-300">{policy.description}</p>
                <p className="font-mono text-xs text-zinc-500">Mechanism: {policy.mechanism}</p>
              </div>

              {isProLocked ? (
                <span className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-2 font-mono text-xs font-semibold text-amber-300">
                  <Lock className="h-3.5 w-3.5" />
                  PRO PLAN REQUIRED
                </span>
              ) : (
                <button
                  type="button"
                  role="switch"
                  aria-checked={enabled}
                  onClick={() =>
                    setDraftPrefs((prev) => ({ ...prev, [policy.id]: !prev[policy.id] }))
                  }
                  className={`shrink-0 rounded-xl border px-4 py-2 font-mono text-xs font-semibold transition ${
                    enabled
                      ? 'border-[#00ff88]/50 bg-[#00ff88]/15 text-[#00ff88]'
                      : 'border-zinc-700 bg-[#040706] text-zinc-400'
                  }`}
                >
                  {enabled ? 'PROFILE: ENABLED' : 'PROFILE: DISABLED'}
                </button>
              )}
            </div>
          );
        })}
      </div>
    </DashboardLayout>
  );
};
