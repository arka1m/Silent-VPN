import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Info, X } from 'lucide-react';
import { SUBSCRIPTION_PLANS } from '../data/vpnCatalog';
import { StatusBadge } from '../components/StatusBadge';

export const PricingPage: React.FC = () => {
  const [billing, setBilling] = useState<'monthly' | 'annual'>('annual');

  return (
    <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6 lg:px-8">
      <div className="text-center">
        <p className="font-mono text-xs uppercase tracking-widest text-[#00ff88]">
          Subscription Tiers
        </p>
        <h1 className="mt-2 text-4xl font-extrabold tracking-tight text-white">
          Simple, Transparent Privacy Plans
        </h1>
        <p className="mx-auto mt-3 max-w-2xl text-sm text-zinc-300">
          Start free with 1-Click Auto-Connect and automatic Free-tier server routing, or upgrade to
          Pro for Premium regions, dual-layer TCP-443 stealth, and up to 10 devices.
        </p>

        {/* Billing Cycle Switch */}
        <div className="mt-8 inline-flex rounded-xl border border-emerald-500/25 bg-[#08120e] p-1">
          <button
            type="button"
            onClick={() => setBilling('monthly')}
            className={`rounded-lg px-4 py-2 text-xs font-semibold transition ${
              billing === 'monthly' ? 'bg-[#00ff88] text-[#040706]' : 'text-zinc-400 hover:text-white'
            }`}
          >
            Monthly
          </button>
          <button
            type="button"
            onClick={() => setBilling('annual')}
            className={`rounded-lg px-4 py-2 text-xs font-semibold transition ${
              billing === 'annual' ? 'bg-[#00ff88] text-[#040706]' : 'text-zinc-400 hover:text-white'
            }`}
          >
            Annual (Save 37%)
          </button>
        </div>
      </div>

      <div className="mt-10 grid gap-8 md:grid-cols-2">
        {SUBSCRIPTION_PLANS.map((plan) => {
          const price = billing === 'annual' ? plan.annualUsd : plan.monthlyUsd;
          return (
            <div
              key={plan.id}
              className={`glow-card flex flex-col justify-between rounded-2xl border p-8 ${
                plan.highlighted
                  ? 'border-[#00ff88]/55 bg-[#0b1b14]'
                  : 'border-emerald-500/20 bg-[#08120e]'
              }`}
            >
              <div>
                <div className="flex items-center justify-between">
                  <h2 className="text-2xl font-bold text-white">{plan.name}</h2>
                  <StatusBadge
                    tone={plan.highlighted ? 'premium' : 'free'}
                    label={plan.highlighted ? 'Full Access' : 'Starter'}
                  />
                </div>
                <p className="mt-2 text-sm text-zinc-400">{plan.tagline}</p>

                <div className="mt-6 flex items-baseline gap-2">
                  <span className="text-4xl font-extrabold text-white">{price}</span>
                  <span className="text-sm text-zinc-400">/ month</span>
                </div>

                <div className="mt-4 space-y-1.5 rounded-xl bg-[#040706] p-3.5 font-mono text-xs text-zinc-300">
                  <div>Devices: <span className="text-[#00ff88]">{plan.maxDevices}</span></div>
                  <div>Regions: <span className="text-zinc-200">{plan.serverAccess}</span></div>
                </div>

                <ul className="mt-6 space-y-3">
                  {plan.features.map((feat) => (
                    <li key={feat} className="flex items-start gap-2.5 text-sm text-zinc-200">
                      <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#00ff88]" />
                      <span>{feat}</span>
                    </li>
                  ))}
                  {plan.limitations?.map((lim) => (
                    <li key={lim} className="flex items-start gap-2.5 text-sm text-zinc-500">
                      <X className="mt-0.5 h-4 w-4 shrink-0 text-zinc-600" />
                      <span>{lim}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="mt-8">
                <Link
                  to="/register"
                  className={`block w-full rounded-xl py-3 text-center text-sm font-bold transition ${
                    plan.highlighted
                      ? 'bg-[#00ff88] text-[#040706] hover:bg-emerald-300'
                      : 'border border-emerald-500/35 text-white hover:border-[#00ff88]'
                  }`}
                >
                  {plan.id === 'free' ? 'Create Free Account' : 'Reserve Pro Account'}
                </Link>
              </div>
            </div>
          );
        })}
      </div>

      <div className="mt-8 flex items-start gap-3 rounded-2xl border border-emerald-500/20 bg-[#08120e] p-4 text-xs text-zinc-400">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#00ff88]" />
        <span>
          Payment Integration Notice: Real checkout and webhook verification are intentionally
          inactive during Phase 1 and will be enabled only after backend deployment and explicit
          approval in Phase 11.
        </span>
      </div>
    </div>
  );
};
