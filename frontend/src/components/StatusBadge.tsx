import React from 'react';

type BadgeTone = 'planned' | 'offline' | 'online' | 'guarded' | 'free' | 'premium';

interface StatusBadgeProps {
  tone: BadgeTone;
  label: string;
  pulse?: boolean;
}

const TONE_CLASSES: Record<BadgeTone, string> = {
  planned: 'border-amber-500/35 bg-amber-500/10 text-amber-300',
  offline: 'border-zinc-700 bg-zinc-900/90 text-zinc-400',
  online: 'border-[#00ff88]/40 bg-[#00ff88]/10 text-[#00ff88]',
  guarded: 'border-emerald-500/35 bg-emerald-950/60 text-emerald-300',
  free: 'border-zinc-700 bg-zinc-900 text-zinc-300',
  premium: 'border-[#00ff88]/45 bg-[#00ff88]/15 text-[#00ff88]',
};

const DOT_CLASSES: Record<BadgeTone, string> = {
  planned: 'bg-amber-400',
  offline: 'bg-zinc-500',
  online: 'bg-[#00ff88]',
  guarded: 'bg-emerald-400',
  free: 'bg-zinc-400',
  premium: 'bg-[#00ff88]',
};

export const StatusBadge: React.FC<StatusBadgeProps> = ({ tone, label, pulse = false }) => {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-medium tracking-wide uppercase ${TONE_CLASSES[tone]}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${DOT_CLASSES[tone]} ${pulse ? 'animate-pulse' : ''}`} />
      {label}
    </span>
  );
};
