import React from 'react';

export const TermsPage: React.FC = () => {
  return (
    <div className="mx-auto max-w-4xl px-4 py-14 sm:px-6 lg:px-8">
      <p className="font-mono text-xs uppercase tracking-widest text-[#00ff88]">Legal</p>
      <h1 className="mt-2 text-4xl font-extrabold text-white">Terms and Conditions</h1>
      <p className="mt-2 font-mono text-xs text-zinc-500">Service Agreement · Phase 1</p>

      <div className="mt-8 space-y-6 rounded-2xl border border-emerald-500/20 bg-[#08120e] p-8 text-sm leading-relaxed text-zinc-300">
        <section>
          <h2 className="text-lg font-bold text-white">1. Acceptable Use</h2>
          <p className="mt-2">
            SILENT VPN provides encrypted network transport for lawful privacy and security. Users
            may not use the infrastructure for DDoS attacks, unauthorized intrusion, spam relays,
            or distribution of malware.
          </p>
        </section>

        <section>
          <h2 className="text-lg font-bold text-white">2. Account &amp; Key Responsibility</h2>
          <p className="mt-2">
            You are responsible for safeguarding your account password and device WireGuard private
            keys. Compromised devices should be revoked immediately through Device Management.
          </p>
        </section>

        <section>
          <h2 className="text-lg font-bold text-white">3. Service Availability &amp; Plans</h2>
          <p className="mt-2">
            Free and Pro plans enforce device concurrency and regional server access limits. Payment
            processing and automated renewals take effect only after explicit checkout activation in
            Phase 11.
          </p>
        </section>

        <section>
          <h2 className="text-lg font-bold text-white">4. Security Enforcement</h2>
          <p className="mt-2">
            Administrative actions—including node provisioning, abuse rate-limiting, and account
            suspension—are recorded in immutable administrative audit logs for operational integrity.
          </p>
        </section>
      </div>
    </div>
  );
};
