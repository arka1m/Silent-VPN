import React from 'react';
import { Link } from 'react-router-dom';
import {
  Apple,
  ArrowRight,
  Download,
  Globe,
  KeyRound,
  Laptop,
  ShieldCheck,
  Smartphone,
  Terminal,
  Zap,
} from 'lucide-react';
import { StatusBadge } from '../components/StatusBadge';
import { trackClientDownload } from '../services/apiClient';

interface PlatformCard {
  id: 'windows' | 'macos' | 'linux' | 'android';
  name: string;
  subtitle: string;
  filename: string;
  externalHref?: string;
  guideFilename?: string;
  guideLabel?: string;
  badgeLabel: string;
  badgeTone: 'online' | 'planned';
  icon: React.FC<{ className?: string }>;
  ctaLabel: string;
  highlights: string[];
  secondaryTo?: string;
  secondaryLabel?: string;
}

const BASE_PREFIX = import.meta.env.BASE_URL.endsWith('/')
  ? import.meta.env.BASE_URL
  : `${import.meta.env.BASE_URL}/`;

const PLATFORMS: PlatformCard[] = [
  {
    id: 'windows',
    name: 'Windows',
    subtitle: 'Native Desktop App (.exe) — Windows 10 & 11 (64-bit)',
    filename: 'Silent-VPN-Windows.exe',
    externalHref: 'https://github.com/arka1m/Silent-VPN/releases/download/desktop-latest/Silent-VPN-Windows.exe',
    guideFilename: 'silent-vpn-windows.zip',
    guideLabel: 'Portable Windows CLI (.zip)',
    badgeLabel: 'Desktop App (.exe)',
    badgeTone: 'online',
    icon: Laptop,
    ctaLabel: 'Download Windows App (.exe)',
    highlights: [
      'Windows Installer (.exe) — Start Menu shortcuts & Control Panel uninstall',
      'Built-in world map, account login, 1-click Auto-Connect & local X25519 keys',
      'One-click Xray installer + automatic Windows browser proxy routing',
    ],
  },
  {
    id: 'macos',
    name: 'macOS',
    subtitle: 'Universal Native App (.dmg) — Apple Silicon (M1–M4) & Intel',
    filename: 'Silent-VPN-macOS.dmg',
    externalHref: 'https://github.com/arka1m/Silent-VPN/releases/download/desktop-latest/Silent-VPN-macOS.dmg',
    guideFilename: 'silent-vpn-mac.zip',
    guideLabel: 'Portable macOS CLI (.zip)',
    badgeLabel: 'Universal App (.dmg)',
    badgeTone: 'online',
    icon: Apple,
    ctaLabel: 'Download macOS App (.dmg)',
    highlights: [
      'Native macOS .dmg application with built-in world map & server switcher',
      'Auto-installs native Xray binary for Apple Silicon & Intel inside ~/.silentvpn',
      'VLESS+REALITY, Shadowsocks-2022, Threat Shield DNS & local key vault',
    ],
  },
  {
    id: 'linux',
    name: 'Linux',
    subtitle: 'Portable Desktop App (.AppImage) — Ubuntu, Debian, Fedora & Arch',
    filename: 'Silent-VPN-Linux.AppImage',
    externalHref: 'https://github.com/arka1m/Silent-VPN/releases/download/desktop-latest/Silent-VPN-Linux.AppImage',
    guideFilename: 'silent-vpn-linux.zip',
    guideLabel: 'Portable Linux CLI (.zip)',
    badgeLabel: 'Desktop AppImage + CLI',
    badgeTone: 'online',
    icon: Terminal,
    ctaLabel: 'Download Linux App (.AppImage)',
    highlights: [
      'Single-file executable AppImage with native GUI & tray support',
      'Built-in Xray-core auto-installer + WireGuard & Shadowsocks-2022 configs',
      'Headless and systemd-ready via portable CLI companion bundle',
    ],
  },
  {
    id: 'android',
    name: 'Android',
    subtitle: 'Native Android APK + Instant QR Connect (v2rayNG / WireGuard)',
    filename: 'silent-vpn-android.apk',
    externalHref: 'https://github.com/arka1m/Silent-VPN/releases/download/android-latest/silent-vpn-android.apk',
    guideFilename: 'silent-vpn-android.zip',
    guideLabel: 'Download Android Guide',
    badgeLabel: 'APK Live · QR Connect Ready',
    badgeTone: 'online',
    icon: Smartphone,
    ctaLabel: 'Download Android App (.apk)',
    highlights: [
      'Direct Android APK (silent-vpn-android.apk) with local X25519 keys',
      '1-Tap Android Quick Connect generates QR codes & vless:// / ss:// URIs',
      'Works seamlessly with native APK, v2rayNG, NekoBox & WireGuard Android',
    ],
    secondaryTo: '/dashboard/devices?quick=android',
    secondaryLabel: '1-Tap Android Connect & QR →',
  },
];

export const DownloadPage: React.FC = () => {
  return (
    <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
      {/* Header */}
      <div className="grid items-center gap-8 border-b border-emerald-500/15 pb-10 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <div className="mb-3">
            <StatusBadge tone="online" label="Cross-Platform Client Distribution" pulse />
          </div>
          <h1 className="text-4xl font-extrabold tracking-tight text-white sm:text-5xl">
            Download <span className="text-[#00ff88]">SILENT VPN</span>
          </h1>
          <p className="mt-4 text-lg leading-relaxed text-zinc-300">
            Get the SILENT VPN client for Windows, macOS, Linux, or Android setup. Sign in with a
            free or Pro account and click <strong className="text-white">Connect</strong> once—server
            routing and Curve25519 key generation happen automatically.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <a
              href={`${BASE_PREFIX}downloads/silent-vpn-all.zip`}
              download="silent-vpn-all.zip"
              onClick={() => trackClientDownload('all')}
              className="glow-neon inline-flex items-center gap-2 rounded-xl bg-[#00ff88] px-5 py-3 text-sm font-bold text-[#040706] transition hover:bg-emerald-300"
            >
              <Download className="h-4 w-4" />
              All Platforms Bundle
            </a>
            <Link
              to="/register"
              className="inline-flex items-center gap-2 rounded-xl border border-emerald-500/35 bg-[#08120e] px-5 py-3 text-sm font-semibold text-white hover:border-[#00ff88]"
            >
              Create Free Account
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>

        <div className="lg:col-span-5">
          <div className="glow-card overflow-hidden rounded-2xl border border-emerald-500/25 bg-[#08120e]">
            <img
              src={`${BASE_PREFIX}images/silent-vpn-mesh.jpg`}
              alt="SILENT VPN multi-platform encrypted tunnel showcase"
              className="aspect-[16/9] w-full object-cover"
            />
          </div>
        </div>
      </div>

      {/* Platform Grid */}
      <div className="mt-10 grid gap-6 md:grid-cols-2">
        {PLATFORMS.map((p) => {
          const Icon = p.icon;
          const downloadHref = p.externalHref ?? `${BASE_PREFIX}downloads/${p.filename}`;
          return (
            <div
              key={p.id}
              className="glow-card flex flex-col justify-between rounded-2xl border border-emerald-500/20 bg-[#08120e] p-6 transition hover:border-[#00ff88]/45"
            >
              <div>
                <div className="flex items-start justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <div className="inline-flex rounded-xl border border-[#00ff88]/25 bg-[#00ff88]/10 p-3 text-[#00ff88]">
                      <Icon className="h-6 w-6" />
                    </div>
                    <div>
                      <h2 className="text-xl font-bold text-white">{p.name}</h2>
                      <p className="text-xs text-zinc-400">{p.subtitle}</p>
                    </div>
                  </div>
                  <StatusBadge tone={p.badgeTone} label={p.badgeLabel} />
                </div>

                <ul className="mt-5 space-y-2 text-sm text-zinc-300">
                  {p.highlights.map((item) => (
                    <li key={item} className="flex items-start gap-2">
                      <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#00ff88]" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-emerald-500/15 pt-5">
                <a
                  href={downloadHref}
                  download={p.filename}
                  onClick={() => trackClientDownload(p.id)}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#00ff88] px-4 py-2.5 text-xs font-bold text-[#040706] transition hover:bg-emerald-300"
                >
                  <Download className="h-4 w-4" />
                  {p.ctaLabel}
                </a>
                {p.secondaryTo && p.secondaryLabel && (
                  <Link
                    to={p.secondaryTo}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-[#040706] px-4 py-2.5 text-xs font-semibold text-emerald-300 hover:border-[#00ff88]"
                  >
                    {p.secondaryLabel}
                  </Link>
                )}
                {p.guideFilename && p.guideLabel && (
                  <a
                    href={`${BASE_PREFIX}downloads/${p.guideFilename}`}
                    download={p.guideFilename}
                    onClick={() => trackClientDownload(p.id)}
                    className="text-xs font-medium text-zinc-400 underline-offset-4 hover:text-white hover:underline"
                  >
                    {p.guideLabel}
                  </a>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Integrity & First-Launch Verification Notice */}
      <div className="mt-6 rounded-2xl border border-amber-500/25 bg-[#08120e] p-5 text-xs text-zinc-300">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="font-semibold text-white">
            Download Verification &amp; First-Launch Guide
          </div>
          <a
            href="https://github.com/arka1m/Silent-VPN/releases/download/desktop-latest/SHA256SUMS.txt"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/35 bg-[#040706] px-3 py-1.5 font-mono text-[11px] font-semibold text-[#00ff88] hover:border-[#00ff88]"
          >
            Verify SHA256SUMS.txt →
          </a>
        </div>
        <div className="mt-2.5 grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-emerald-500/15 bg-[#040706] p-3">
            <div className="font-semibold text-amber-300">Windows SmartScreen</div>
            <p className="mt-1 text-zinc-400">
              Until an EV/Trusted Signing cert or Microsoft Store MSIX is attached in CI, Windows shows
              &ldquo;Unknown publisher&rdquo;. Verify SHA-256, click <strong>More info</strong> →{' '}
              <strong>Run anyway</strong>, and install cleanly (supports Control Panel uninstall).
            </p>
          </div>
          <div className="rounded-xl border border-emerald-500/15 bg-[#040706] p-3">
            <div className="font-semibold text-emerald-300">macOS Gatekeeper</div>
            <p className="mt-1 text-zinc-400">
              Drag <strong>SILENT VPN</strong> to Applications, then Control-click → <strong>Open</strong> (or
              enable under System Settings → Privacy &amp; Security).
            </p>
          </div>
          <div className="rounded-xl border border-emerald-500/15 bg-[#040706] p-3">
            <div className="font-semibold text-cyan-300">Linux AppImage</div>
            <p className="mt-1 font-mono text-[11px] text-zinc-400">
              chmod +x Silent-VPN-Linux.AppImage &amp;&amp; ./Silent-VPN-Linux.AppImage
            </p>
          </div>
        </div>
      </div>

      {/* Zero-Config Flow + Tier Breakdown */}
      <div className="mt-12 grid gap-6 lg:grid-cols-12">
        <div className="rounded-2xl border border-emerald-500/20 bg-[#08120e] p-6 lg:col-span-7">
          <div className="flex items-center gap-2 font-mono text-xs uppercase tracking-wider text-[#00ff88]">
            <Zap className="h-4 w-4" />
            3-Step Zero-Config Connect Flow
          </div>
          <h2 className="mt-2 text-2xl font-bold text-white">From Download to Encrypted Tunnel in Seconds</h2>
          <div className="mt-5 grid gap-4 sm:grid-cols-3">
            {[
              {
                step: '01',
                title: 'Launch Native App',
                desc: 'Open Silent-VPN (.exe, .dmg, .AppImage, or .apk)—no zip extraction or Python setup needed.',
              },
              {
                step: '02',
                title: 'Sign In (Free or Pro)',
                desc: 'Create a free account in seconds. No manual server IPs or key forms required.',
              },
              {
                step: '03',
                title: 'Click Connect Once',
                desc: 'Dashboard generates a Curve25519 key locally, picks your fastest allowed server, and connects.',
              },
            ].map((item) => (
              <div key={item.step} className="rounded-xl border border-emerald-500/15 bg-[#040706] p-4">
                <div className="font-mono text-xs font-bold text-[#00ff88]">STEP {item.step}</div>
                <div className="mt-1 font-semibold text-white">{item.title}</div>
                <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">{item.desc}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-2xl border border-emerald-500/20 bg-[#08120e] p-6 lg:col-span-5">
          <div className="flex items-center gap-2 font-mono text-xs uppercase tracking-wider text-[#00ff88]">
            <KeyRound className="h-4 w-4" />
            Access Tiers &amp; Governance
          </div>
          <h2 className="mt-2 text-xl font-bold text-white">Free Access, Paid Pro &amp; Selected Admins</h2>
          <ul className="mt-4 space-y-3 text-xs leading-relaxed text-zinc-300">
            <li className="rounded-xl border border-emerald-500/15 bg-[#040706] p-3">
              <strong className="text-white">Free Users:</strong> Automatic Free-tier node routing,
              1 active device key, VLESS+REALITY / Shadowsocks-2022 / WireGuard.
            </li>
            <li className="rounded-xl border border-emerald-500/15 bg-[#040706] p-3">
              <strong className="text-white">Pro Tier (Paid Upgrade):</strong> Premium exit regions
              (Germany, USA, UK), dual-layer WireGuard-over-TCP-443, Split Tunneling &amp; 10 devices.
            </li>
            <li className="rounded-xl border border-emerald-500/15 bg-[#040706] p-3">
              <strong className="text-[#00ff88]">Owner-Selected Admins:</strong> Promoted in the
              Admin Console by the site owner—full Admin Console + Pro tier unlocked automatically.
            </li>
          </ul>
          <div className="mt-4 flex flex-wrap gap-4 text-xs font-semibold">
            <Link to="/pricing" className="text-[#00ff88] hover:underline">
              Compare Free vs. Pro →
            </Link>
            <a
              href="https://arka1m.github.io/Silent-VPN/"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-zinc-300 hover:text-white hover:underline"
            >
              <Globe className="h-3.5 w-3.5" />
              Official Site
            </a>
            <a
              href="https://github.com/arka1m/Silent-VPN"
              target="_blank"
              rel="noreferrer"
              className="text-zinc-300 hover:text-white hover:underline"
            >
              GitHub Repository →
            </a>
          </div>
        </div>
      </div>
    </div>
  );
};
