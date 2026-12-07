import React from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Cpu, EyeOff, Layers, Shield } from 'lucide-react';

export const AboutPage: React.FC = () => {
  return (
    <div className="mx-auto max-w-5xl px-4 py-14 sm:px-6 lg:px-8">
      <div className="space-y-4">
        <p className="font-mono text-xs uppercase tracking-widest text-[#00ff88]">
          About SILENT VPN
        </p>
        <h1 className="text-4xl font-extrabold tracking-tight text-white">
          Built on Verifiable Cryptography, Not Marketing Claims.
        </h1>
        <p className="text-lg leading-relaxed text-zinc-300">
          SILENT VPN was designed from first principles to combine modern Linux WireGuard
          networking with transparent, auditable system design. Instead of bundling bloated legacy
          tunnels or inventing unverifiable claims, every component follows strict separation of
          duties.
        </p>
      </div>

      <div className="mt-12 grid gap-6 md:grid-cols-3">
        {[
          {
            icon: Layers,
            title: 'Decoupled Architecture',
            body: 'Authentication, PostgreSQL IPAM, and billing live in the Control Plane—never on the public VPN exit interfaces forwarding user packets.',
          },
          {
            icon: EyeOff,
            title: 'Data Minimization',
            body: 'Browsing targets, packet contents, and DNS queries are never stored. Operational tables hold only device public keys and internal tunnel IPs.',
          },
          {
            icon: Cpu,
            title: 'Honest Telemetry',
            body: 'Status indicators read real WireGuard handshakes and FastAPI health checks. Simulated connection states are prohibited across the codebase.',
          },
        ].map(({ icon: Icon, title, body }) => (
          <div key={title} className="glow-card rounded-2xl border border-emerald-500/20 bg-[#08120e] p-6">
            <Icon className="mb-3 h-6 w-6 text-[#00ff88]" />
            <h2 className="text-lg font-semibold text-white">{title}</h2>
            <p className="mt-2 text-sm leading-relaxed text-zinc-400">{body}</p>
          </div>
        ))}
      </div>

      <div className="mt-12 rounded-2xl border border-emerald-500/20 bg-[#08120e] p-8">
        <div className="flex items-center gap-2 font-mono text-xs uppercase tracking-wider text-[#00ff88]">
          <Shield className="h-4 w-4" />
          Engineering Commitments
        </div>
        <ul className="mt-5 grid gap-3 sm:grid-cols-2">
          {[
            'Client-side Curve25519 keypair generation only',
            'Ubuntu 24.04 LTS hardened WireGuard exit nodes',
            'Argon2 / bcrypt password hashing & short-lived JWTs',
            'Role-based access control & admin audit logging',
            'OS-level Kill Switch, DNS & IPv6 leak prevention',
            'Independent audit required before any no-logs claim',
          ].map((item) => (
            <li key={item} className="flex items-start gap-2.5 text-sm text-zinc-300">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#00ff88]" />
              <span>{item}</span>
            </li>
          ))}
        </ul>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link
            to="/features"
            className="rounded-xl bg-[#00ff88] px-5 py-2.5 text-sm font-bold text-[#040706] hover:bg-emerald-300"
          >
            Inspect Technical Features
          </Link>
          <Link
            to="/privacy"
            className="rounded-xl border border-emerald-500/30 px-5 py-2.5 text-sm font-semibold text-white hover:border-[#00ff88]"
          >
            Read Privacy Policy
          </Link>
        </div>
      </div>
    </div>
  );
};
