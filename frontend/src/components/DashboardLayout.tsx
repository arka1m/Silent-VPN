import React from 'react';
import { NavLink } from 'react-router-dom';
import { Activity, CreditCard, Laptop, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { StatusBadge } from './StatusBadge';

interface DashboardLayoutProps {
  title: string;
  subtitle: string;
  apiOnline?: boolean;
  children: React.ReactNode;
}

const DASH_TABS = [
  { to: '/dashboard', label: 'Tunnel Overview', icon: Activity, end: true },
  { to: '/dashboard/security', label: 'Security Settings', icon: ShieldCheck, end: false },
  { to: '/dashboard/devices', label: 'Devices & Keys', icon: Laptop, end: false },
  { to: '/dashboard/subscription', label: 'Subscription', icon: CreditCard, end: false },
];

export const DashboardLayout: React.FC<DashboardLayoutProps> = ({
  title,
  subtitle,
  apiOnline,
  children,
}) => {
  const { user, isAuthenticated } = useAuth();

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
      <div className="mb-6 flex flex-col justify-between gap-4 rounded-2xl border border-emerald-500/20 bg-[#08120e] p-5 sm:flex-row sm:items-center">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-bold tracking-tight text-white">{title}</h1>
            <StatusBadge
              tone={apiOnline ? 'online' : 'offline'}
              label={apiOnline ? 'Control Plane Online' : 'Backend Status Pending'}
            />
          </div>
          <p className="mt-1 text-sm text-zinc-400">{subtitle}</p>
        </div>
        <div className="font-mono text-xs text-zinc-400">
          <div>
            Account:{' '}
            <span className="text-[#00ff88]">
              {isAuthenticated && user
                ? `${user.email} (${user.role === 'admin' ? 'ADMIN · PRO' : user.plan_tier.toUpperCase()})`
                : 'Guest (Sign in to manage keys)'}
            </span>
          </div>
          <div>
            Tunnel Mode: <span className="text-zinc-200">WireGuard Non-Simulated</span>
          </div>
        </div>
      </div>

      {/* Sub-Navigation */}
      <div className="mb-6 flex flex-wrap gap-2">
        {DASH_TABS.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              `inline-flex items-center gap-2 rounded-xl border px-4 py-2.5 text-sm font-medium transition ${
                isActive
                  ? 'border-[#00ff88]/50 bg-[#00ff88]/10 text-[#00ff88]'
                  : 'border-emerald-500/15 bg-[#08120e] text-zinc-300 hover:border-emerald-500/35 hover:text-white'
              }`
            }
          >
            <Icon className="h-4 w-4" />
            {label}
          </NavLink>
        ))}
      </div>

      {children}
    </div>
  );
};
