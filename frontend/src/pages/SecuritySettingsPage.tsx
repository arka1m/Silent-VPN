import React, { useState } from 'react';
import { Info, Lock, ShieldAlert, ShieldCheck } from 'lucide-react';
import { DashboardLayout } from '../components/DashboardLayout';
import { StatusBadge } from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import type { DnsProtectionMode } from '../types/vpn';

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
  const [dnsMode, setDnsMode] = useState<DnsProtectionMode>(() => {
    try {
      const saved = typeof window !== 'undefined' ? window.localStorage?.getItem?.('silentvpn_dns_mode') : null;
      if (saved === 'malware' || (saved === 'adblock' && hasProAccess)) return saved;
    } catch {
      // Ignore storage access errors in headless test environments
    }
    return 'standard';
  });
  const [draftPrefs, setDraftPrefs] = useState<Record<string, boolean>>(
    Object.fromEntries(POLICIES.map((p) => [p.id, p.defaultDraft]))
  );

  const selectDnsMode = (mode: DnsProtectionMode) => {
    if (mode === 'adblock' && !hasProAccess) return;
    setDnsMode(mode);
    try {
      window.localStorage?.setItem?.('silentvpn_dns_mode', mode);
    } catch {
      // Ignore storage write errors
    }
  };

  return (
    <DashboardLayout
      title="Security, Threat Shield & Anti-Leak Controls"
      subtitle="Configure encrypted DNS Threat Protection and OS client anti-leak behavior."
    >
      {/* Threat Shield DNS Filter (Live enforced inside tunnel configs) */}
      <div className="glow-card mb-6 rounded-2xl border border-[#00ff88]/30 bg-[#08120e] p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-[#00ff88]" />
            <h2 className="text-base font-bold text-white">Threat Shield Encrypted DNS Filter</h2>
          </div>
          <StatusBadge tone="online" label="Live Enforced in Tunnel" />
        </div>
        <p className="mt-2 text-xs text-zinc-300">
          Blocks malicious phishing domains, trackers, and ads inside your VPN tunnel (surpassing standard VPNs alongside Chrome uTLS Anti-DPI stealth).
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          {[
            {
              id: 'standard' as const,
              title: 'Privacy Standard',
              desc: 'Encrypted Cloudflare DoH (1.1.1.1)',
              proOnly: false,
            },
            {
              id: 'malware' as const,
              title: 'Malware & Phishing Shield',
              desc: 'Blocks malware & phishing domains (1.1.1.2)',
              proOnly: false,
            },
            {
              id: 'adblock' as const,
              title: 'Full Ad & Tracker Shield',
              desc: 'AdGuard DoH blocks ads, trackers & malware',
              proOnly: true,
            },
          ].map((opt) => {
            const locked = opt.proOnly && !hasProAccess;
            const active = dnsMode === opt.id && !locked;
            return (
              <button
                key={opt.id}
                type="button"
                disabled={locked}
                onClick={() => selectDnsMode(opt.id)}
                className={`rounded-xl border p-3.5 text-left transition ${
                  locked
                    ? 'cursor-not-allowed border-amber-500/30 bg-[#040706] opacity-70'
                    : active
                      ? 'border-[#00ff88] bg-[#00ff88]/10'
                      : 'border-emerald-500/20 bg-[#040706] hover:border-[#00ff88]/50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-white">{opt.title}</span>
                  {locked && <Lock className="h-3.5 w-3.5 text-amber-300" />}
                </div>
                <p className="mt-1 font-mono text-[11px] text-zinc-400">{opt.desc}</p>
                {locked && (
                  <p className="mt-1 font-mono text-[10px] text-amber-300">PRO PLAN REQUIRED</p>
                )}
              </button>
            );
          })}
        </div>
      </div>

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
