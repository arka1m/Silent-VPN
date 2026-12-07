import React, { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { CORE_FEATURES } from '../data/vpnCatalog';
import { StatusBadge } from '../components/StatusBadge';
import type { FeatureSpec } from '../types/vpn';

const CATEGORIES: Array<'All' | FeatureSpec['category']> = [
  'All',
  'Protocol',
  'Leak Defense',
  'Infrastructure',
  'Clients',
];

const BASE_PREFIX = import.meta.env.BASE_URL.endsWith('/')
  ? import.meta.env.BASE_URL
  : `${import.meta.env.BASE_URL}/`;

export const FeaturesPage: React.FC = () => {
  const [selectedCategory, setSelectedCategory] = useState<'All' | FeatureSpec['category']>('All');

  const visibleFeatures =
    selectedCategory === 'All'
      ? CORE_FEATURES
      : CORE_FEATURES.filter((item) => item.category === selectedCategory);

  return (
    <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
      <div className="grid items-center gap-8 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <p className="font-mono text-xs uppercase tracking-widest text-[#00ff88]">
            Technical Capabilities
          </p>
          <h1 className="mt-2 text-4xl font-extrabold tracking-tight text-white">
            Security Features &amp; Protocol Architecture
          </h1>
          <p className="mt-3 text-base text-zinc-300">
            Cryptographic defense modules spanning VLESS + REALITY anti-DPI stealth, WireGuard
            tunneling, and zero-custody device key isolation—zero vaporware or simulated switches.
          </p>
        </div>
        <div className="lg:col-span-5">
          <div className="glow-card overflow-hidden rounded-2xl border border-emerald-500/25 bg-[#08120e]">
            <img
              src={`${BASE_PREFIX}images/silent-vpn-hero.jpg`}
              alt="SILENT VPN cryptographic security shield"
              className="aspect-[16/9] w-full object-cover"
            />
          </div>
        </div>
      </div>

      {/* Category Filter */}
      <div className="mt-8 flex flex-wrap gap-2">
        {CATEGORIES.map((category) => (
          <button
            key={category}
            type="button"
            onClick={() => setSelectedCategory(category)}
            className={`rounded-xl border px-4 py-2 text-xs font-mono uppercase tracking-wider transition ${
              selectedCategory === category
                ? 'border-[#00ff88] bg-[#00ff88]/15 text-[#00ff88]'
                : 'border-emerald-500/20 bg-[#08120e] text-zinc-400 hover:border-emerald-500/40 hover:text-white'
            }`}
          >
            {category}
          </button>
        ))}
      </div>

      <div className="mt-8 grid gap-6 md:grid-cols-2">
        {visibleFeatures.map((feat) => (
          <article
            key={feat.id}
            className="glow-card flex flex-col justify-between rounded-2xl border border-emerald-500/20 bg-[#08120e] p-6"
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-mono text-xs text-[#00ff88]">
                  <ShieldCheck className="h-4 w-4" />
                  {feat.category}
                </span>
                <StatusBadge tone="guarded" label={feat.implementationPhase} />
              </div>
              <h2 className="mt-3 text-xl font-bold text-white">{feat.title}</h2>
              <p className="mt-2 text-sm leading-relaxed text-zinc-300">{feat.summary}</p>
            </div>

            <div className="mt-5 rounded-xl border border-emerald-500/15 bg-[#040706] p-3.5 font-mono text-xs leading-relaxed text-zinc-400">
              {feat.technicalDetail}
            </div>
          </article>
        ))}
      </div>
    </div>
  );
};
