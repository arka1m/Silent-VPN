import React from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Cpu,
  Globe,
  KeyRound,
  Lock,
  Shield,
  ShieldCheck,
  Terminal,
  Zap,
} from 'lucide-react';
import { CORE_FEATURES, PLANNED_SERVER_LOCATIONS } from '../data/vpnCatalog';
import { StatusBadge } from '../components/StatusBadge';
import { WorldMap } from '../components/WorldMap';

export const HomePage: React.FC = () => {
  return (
    <div className="cyber-grid">
      {/* Hero Section */}
      <section className="relative overflow-hidden border-b border-emerald-500/15">
        <div className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8 lg:py-28">
          <div className="grid items-center gap-12 lg:grid-cols-12">
            <div className="space-y-7 lg:col-span-7">
              <StatusBadge tone="guarded" label="WireGuard-First Privacy Architecture" pulse />

              <h1 className="text-4xl font-extrabold tracking-tight text-white sm:text-5xl lg:text-6xl">
                Stay Private. <span className="text-[#00ff88]">Stay Silent.</span>
              </h1>

              <p className="max-w-2xl text-lg leading-relaxed text-zinc-300">
                SILENT VPN is a real, security-first VPN ecosystem engineered on Linux kernel
                WireGuard, client-side Curve25519 key ownership, and leak-hardened regional exit
                nodes—built with zero simulated connections and transparent telemetry.
              </p>

              <div className="flex flex-wrap items-center gap-4">
                <Link
                  to="/register"
                  className="glow-neon inline-flex items-center gap-2 rounded-xl bg-[#00ff88] px-6 py-3.5 text-sm font-bold text-[#040706] transition hover:bg-emerald-300"
                >
                  Create Account
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  to="/download"
                  className="inline-flex items-center gap-2 rounded-xl border border-emerald-500/35 bg-[#08120e] px-6 py-3.5 text-sm font-semibold text-white transition hover:border-[#00ff88]/70"
                >
                  Download App
                </Link>
                <Link
                  to="/dashboard"
                  className="inline-flex items-center gap-2 rounded-xl border border-zinc-700 bg-[#050a08] px-6 py-3.5 text-sm font-semibold text-zinc-200 transition hover:border-emerald-500/50 hover:text-white"
                >
                  Inspect Live Dashboard
                </Link>
                <Link
                  to="/locations"
                  className="text-sm font-medium text-emerald-400 hover:text-[#00ff88]"
                >
                  View Planned Regions →
                </Link>
              </div>

              <div className="grid grid-cols-3 gap-4 border-t border-emerald-500/15 pt-6">
                <div>
                  <div className="font-mono text-xl font-bold text-[#00ff88]">ChaCha20</div>
                  <div className="text-xs text-zinc-400">AEAD Cipher Suite</div>
                </div>
                <div>
                  <div className="font-mono text-xl font-bold text-white">5 Regions</div>
                  <div className="text-xs text-zinc-400">Planned Launch Footprint</div>
                </div>
                <div>
                  <div className="font-mono text-xl font-bold text-white">0 Keys</div>
                  <div className="text-xs text-zinc-400">Private Keys Stored Server-Side</div>
                </div>
              </div>
            </div>

            {/* Technical Architecture Preview Card */}
            <div className="lg:col-span-5">
              <div className="glow-card rounded-2xl border border-emerald-500/25 bg-[#08120e]/95 p-6">
                <div className="mb-4 flex items-center justify-between border-b border-emerald-500/15 pb-3">
                  <div className="flex items-center gap-2 font-mono text-xs text-[#00ff88]">
                    <Terminal className="h-4 w-4" />
                    <span>SILENT-VPN // PLATFORM ARCHITECTURE</span>
                  </div>
                  <StatusBadge tone="online" label="Control Plane Ready" />
                </div>

                <div className="space-y-3 font-mono text-xs">
                  <div className="flex items-center justify-between rounded-lg bg-[#040706] px-3.5 py-2.5">
                    <span className="text-zinc-400">Stealth Transports</span>
                    <span className="text-[#00ff88]">REALITY · SS2022 · WG</span>
                  </div>
                  <div className="flex items-center justify-between rounded-lg bg-[#040706] px-3.5 py-2.5">
                    <span className="text-zinc-400">Onboarding Mode</span>
                    <span className="text-white">1-Click Auto-Connect</span>
                  </div>
                  <div className="flex items-center justify-between rounded-lg bg-[#040706] px-3.5 py-2.5">
                    <span className="text-zinc-400">Private Key Custody</span>
                    <span className="text-white">Client Device Only</span>
                  </div>
                  <div className="flex items-center justify-between rounded-lg bg-[#040706] px-3.5 py-2.5">
                    <span className="text-zinc-400">Access Tiers</span>
                    <span className="text-emerald-300">Free · Paid Pro · Admin</span>
                  </div>
                  <div className="flex items-center justify-between rounded-lg bg-[#040706] px-3.5 py-2.5">
                    <span className="text-zinc-400">Supported Platforms</span>
                    <span className="text-emerald-300">Win · macOS · Linux · Android</span>
                  </div>
                </div>

                <p className="mt-4 text-xs leading-relaxed text-zinc-400">
                  Honest Engineering Guarantee: Exit nodes report real heartbeats from live hosts
                  and WireGuard / Xray engines—never simulated connections.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Security Pillars */}
      <section className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="mb-10 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <p className="font-mono text-xs uppercase tracking-widest text-[#00ff88]">
              Cryptographic Defense
            </p>
            <h2 className="mt-2 text-3xl font-bold text-white">
              Engineered Like Infrastructure, Not Adware
            </h2>
          </div>
          <Link to="/features" className="text-sm font-semibold text-[#00ff88] hover:underline">
            Explore all {CORE_FEATURES.length} security modules →
          </Link>
        </div>

        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-4">
          {[
            {
              icon: KeyRound,
              title: 'Zero Private Key Exposure',
              desc: 'Curve25519 keypairs stay in local OS secure storage. Only public keys touch the API.',
            },
            {
              icon: ShieldCheck,
              title: 'Kill Switch & Anti-Leak',
              desc: 'Kernel firewall rules drop non-tunnel IPv4, IPv6, and plaintext DNS packets if wg0 drops.',
            },
            {
              icon: Cpu,
              title: 'Decoupled Control Plane',
              desc: 'PostgreSQL, Redis, and FastAPI manage identity and IPAM separately from VPN exit nodes.',
            },
            {
              icon: Lock,
              title: 'Verifiable Privacy Posture',
              desc: 'Minimal operational metadata only; zero unverified no-logs marketing claims.',
            },
          ].map(({ icon: Icon, title, desc }) => (
            <div
              key={title}
              className="glow-card rounded-2xl border border-emerald-500/20 bg-[#08120e] p-6 transition hover:border-[#00ff88]/45"
            >
              <div className="mb-4 inline-flex rounded-xl border border-[#00ff88]/25 bg-[#00ff88]/10 p-3 text-[#00ff88]">
                <Icon className="h-5 w-5" />
              </div>
              <h3 className="text-lg font-semibold text-white">{title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-zinc-400">{desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Planned Footprint Map */}
      <section className="mx-auto max-w-7xl px-4 pb-16 sm:px-6 lg:px-8">
        <div className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <p className="font-mono text-xs uppercase tracking-widest text-[#00ff88]">
              Global Launch Roadmap
            </p>
            <h2 className="mt-2 text-3xl font-bold text-white">
              Planned WireGuard Server Locations
            </h2>
          </div>
          <Link to="/locations" className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#00ff88] hover:underline">
            <Globe className="h-4 w-4" />
            Inspect planned region matrix →
          </Link>
        </div>

        <WorldMap locations={PLANNED_SERVER_LOCATIONS} />
      </section>

      {/* Plans CTA */}
      <section className="border-t border-emerald-500/15 bg-[#060c09]">
        <div className="mx-auto flex max-w-7xl flex-col items-start justify-between gap-6 px-4 py-14 sm:px-6 md:flex-row md:items-center lg:px-8">
          <div>
            <div className="inline-flex items-center gap-2 font-mono text-xs uppercase tracking-wider text-[#00ff88]">
              <Zap className="h-4 w-4" />
              Free &amp; Pro Tiers
            </div>
            <h2 className="mt-2 text-2xl font-bold text-white sm:text-3xl">
              Start private with SILENT Free, or scale across 10 devices with Pro.
            </h2>
            <p className="mt-1 text-sm text-zinc-400">
              Transparent tier limits. Payment gateways stay inactive until Phase 11 credentials are approved.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link
              to="/pricing"
              className="rounded-xl border border-emerald-500/35 px-5 py-3 text-sm font-semibold text-white hover:border-[#00ff88]"
            >
              Compare Plans
            </Link>
            <Link
              to="/about"
              className="inline-flex items-center gap-2 rounded-xl bg-[#00ff88] px-5 py-3 text-sm font-bold text-[#040706] hover:bg-emerald-300"
            >
              <Shield className="h-4 w-4" />
              Read Security Philosophy
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
};
