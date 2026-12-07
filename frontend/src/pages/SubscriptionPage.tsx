import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { CreditCard, Shield } from 'lucide-react';
import { DashboardLayout } from '../components/DashboardLayout';
import { StatusBadge } from '../components/StatusBadge';
import { useAuth } from '../context/AuthContext';
import { fetchMySubscription } from '../services/apiClient';
import type { SubscriptionStatus } from '../types/vpn';

export const SubscriptionPage: React.FC = () => {
  const { accessToken, isAuthenticated } = useAuth();
  const [sub, setSub] = useState<SubscriptionStatus | null>(null);

  useEffect(() => {
    if (!accessToken) {
      setSub(null);
      return;
    }
    fetchMySubscription(accessToken)
      .then(setSub)
      .catch(() => setSub(null));
  }, [accessToken]);

  return (
    <DashboardLayout
      title="Subscription & Plan Management"
      subtitle="Inspect your active tier limits, registered device quota, and billing status."
      apiOnline={Boolean(sub)}
    >
      <div className="grid gap-6 md:grid-cols-2">
        <div className="glow-card rounded-2xl border border-emerald-500/25 bg-[#08120e] p-6">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-lg font-bold text-white">
              <Shield className="h-5 w-5 text-[#00ff88]" />
              Current Account Tier
            </h2>
            <StatusBadge
              tone={isAuthenticated ? 'online' : 'offline'}
              label={sub ? sub.plan_tier.toUpperCase() : 'Sign In Required'}
            />
          </div>

          <div className="mt-5 space-y-2 rounded-xl bg-[#040706] p-4 font-mono text-xs text-zinc-300">
            <div className="flex justify-between">
              <span className="text-zinc-500">Active Plan</span>
              <span className="uppercase text-white">{sub ? sub.plan_tier : 'Unauthenticated'}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-zinc-500">Registered / Max Devices</span>
              <span className="text-[#00ff88]">
                {sub ? `${sub.registered_devices} / ${sub.max_devices}` : '--'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-zinc-500">Allowed Server Tiers</span>
              <span className="text-zinc-200">
                {sub ? sub.allowed_server_tiers.join(', ') : '--'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-zinc-500">Payment Gateway</span>
              <span className="text-amber-300">
                {sub?.payment_gateway_active ? 'Active' : 'Inactive (Approval Required)'}
              </span>
            </div>
          </div>

          <div className="mt-6 flex gap-3">
            <Link
              to="/pricing"
              className="inline-flex items-center gap-2 rounded-xl border border-emerald-500/35 px-4 py-2.5 text-sm font-semibold text-white hover:border-[#00ff88]"
            >
              Compare Free &amp; Pro Plans
            </Link>
            {!isAuthenticated && (
              <Link
                to="/login"
                className="rounded-xl bg-[#00ff88] px-4 py-2.5 text-sm font-bold text-[#040706]"
              >
                Sign In
              </Link>
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-emerald-500/20 bg-[#08120e] p-6">
          <h2 className="flex items-center gap-2 text-lg font-bold text-white">
            <CreditCard className="h-5 w-5 text-[#00ff88]" />
            Payment Integration Readiness
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-zinc-400">
            {sub?.notice ??
              'Live card and subscription billing remains disabled until payment provider credentials and explicit production approval are provided.'}
          </p>
        </div>
      </div>
    </DashboardLayout>
  );
};
