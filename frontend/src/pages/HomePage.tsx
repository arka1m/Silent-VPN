import React from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Cpu,
  Download,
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
import { trackClientDownload } from '../services/apiClient';

const BASE_PREFIX = import.meta.env.BASE_URL.endsWith('/')
  ? import.meta.env.BASE_URL
  : `${import.meta.env.BASE_URL}/`;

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

            {/* Hero Visual Showcase Card */}
            <div className="lg:col-span-5">
              <div className="glow-card overflow-hidden rounded-2xl border border-emerald-500/30 bg-[#08120e]/95">
                <div className="relative aspect-[16/9] w-full overflow-hidden border-b border-emerald-500/20 bg-[#040706]">
                  <img
                    src={`${BASE_PREFIX}images/silent-vpn-hero.jpg`}
                    alt="SILENT VPN cryptographic obsidian shield and encrypted global optical fiber network"
                    className="h-full w-full object-cover"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-[#08120e] via-transparent to-transparent" />
                  <div className="absolute bottom-3 left-4 right-4 flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold text-[#00ff88]">
                      <Terminal className="h-3.5 w-3.5" />
                      SILENT-VPN // ZERO-CUSTODY SHIELD
                    </span>
                    <StatusBadge tone="online" label="Control Plane Ready" />
                  </div>
                </div>

                <div className="space-y-2.5 p-5 font-mono text-xs">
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
                    <span className="text-zinc-400">Supported Platforms</span>
                    <span className="text-emerald-300">Win · macOS · Linux · Android</span>
                  </div>
                </div>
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

      {/* Cross-Platform Client Showcase */}
      <section className="mx-auto max-w-7xl px-4 pb-16 sm:px-6 lg:px-8">
        <div className="glow-card grid items-center gap-8 overflow-hidden rounded-3xl border border-emerald-500/20 bg-[#08120e] p-6 sm:p-8 lg:grid-cols-12">
          <div className="overflow-hidden rounded-2xl border border-emerald-500/20 bg-[#040706] lg:col-span-6">
            <img
              src={`${BASE_PREFIX}images/silent-vpn-mesh.jpg`}
              alt="Encrypted multi-device mesh connecting desktop, laptop, and Android endpoints"
              className="h-full w-full object-cover"
            />
          </div>
          <div className="space-y-5 lg:col-span-6">
            <p className="font-mono text-xs uppercase tracking-widest text-[#00ff88]">
              Zero-Config Cross-Platform Clients
            </p>
            <h2 className="text-3xl font-bold tracking-tight text-white">
              Download Once. Connect Across Every OS.
            </h2>
            <p className="text-sm leading-relaxed text-zinc-300">
              Start free in seconds—download the lightweight SILENT VPN client for Windows, macOS,
              Linux, or Android setup, sign in, and click <strong className="text-white">Connect</strong>{' '}
              once. Server selection and Curve25519 key generation happen automatically.
            </p>
            <div className="flex flex-wrap gap-2.5 pt-1">
              {[
                { label: 'Windows (.exe)', href: 'https://github.com/arka1m/Silent-VPN/releases/download/desktop-latest/Silent-VPN-Windows.exe', file: 'Silent-VPN-Windows.exe', platform: 'windows' as const },
                { label: 'macOS (.dmg)', href: 'https://github.com/arka1m/Silent-VPN/releases/download/desktop-latest/Silent-VPN-macOS.dmg', file: 'Silent-VPN-macOS.dmg', platform: 'macos' as const },
                { label: 'Linux (.AppImage)', href: 'https://github.com/arka1m/Silent-VPN/releases/download/desktop-latest/Silent-VPN-Linux.AppImage', file: 'Silent-VPN-Linux.AppImage', platform: 'linux' as const },
                { label: 'Android (.apk)', href: 'https://github.com/arka1m/Silent-VPN/releases/download/android-latest/silent-vpn-android.apk', file: 'silent-vpn-android.apk', platform: 'android' as const },
              ].map((item) => (
                <a
                  key={item.file}
                  href={item.href}
                  download={item.file}
                  onClick={() => trackClientDownload(item.platform)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-[#040706] px-3.5 py-2 text-xs font-semibold text-emerald-200 transition hover:border-[#00ff88] hover:text-[#00ff88]"
                >
                  <Download className="h-3.5 w-3.5" />
                  {item.label}
                </a>
              ))}
            </div>
            <div>
              <Link
                to="/download"
                className="inline-flex items-center gap-2 text-sm font-bold text-[#00ff88] hover:underline"
              >
                Open Full Download Center
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </div>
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
              Instant Free access with automatic key setup, Pro upgrades for global regions, and full Admin entitlements.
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
