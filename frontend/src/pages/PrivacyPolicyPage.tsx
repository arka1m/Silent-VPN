import React from 'react';

export const PrivacyPolicyPage: React.FC = () => {
  return (
    <div className="mx-auto max-w-4xl px-4 py-14 sm:px-6 lg:px-8">
      <p className="font-mono text-xs uppercase tracking-widest text-[#00ff88]">Legal &amp; Privacy</p>
      <h1 className="mt-2 text-4xl font-extrabold text-white">SILENT VPN Privacy Policy</h1>
      <p className="mt-2 font-mono text-xs text-zinc-500">Architecture-Aligned Draft · Phase 1</p>

      <div className="mt-8 space-y-6 rounded-2xl border border-emerald-500/20 bg-[#08120e] p-8 text-sm leading-relaxed text-zinc-300">
        <section>
          <h2 className="text-lg font-bold text-white">1. Data Minimization Principle</h2>
          <p className="mt-2">
            SILENT VPN is designed to collect strictly the minimum operational data required to
            authenticate your account, enforce device quotas, and configure WireGuard peer tunnels.
          </p>
        </section>

        <section>
          <h2 className="text-lg font-bold text-white">2. Data We Do Not Log</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-zinc-400">
            <li>Browsing history, visited domains, or destination IP addresses.</li>
            <li>Contents of encrypted VPN packets or DNS query payloads.</li>
            <li>Client WireGuard private keys (generated and stored exclusively on your device).</li>
          </ul>
        </section>

        <section>
          <h2 className="text-lg font-bold text-white">3. Operational Metadata Stored</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-zinc-400">
            <li>Account email address and Argon2id password hash.</li>
            <li>Subscription tier and entitlement timestamps.</li>
            <li>Registered device names, Curve25519 public keys, and assigned internal tunnel IPs.</li>
            <li>Ephemeral active session counts and server CPU/bandwidth telemetry (aggregated).</li>
          </ul>
        </section>

        <section>
          <h2 className="text-lg font-bold text-white">4. Audit Transparency</h2>
          <p className="mt-2">
            SILENT VPN does not claim an independently certified &ldquo;zero-logs&rdquo; badge
            until the deployed production infrastructure passes an independent third-party security
            audit.
          </p>
        </section>
      </div>
    </div>
  );
};
