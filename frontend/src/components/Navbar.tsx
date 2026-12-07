import React, { useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { LogOut, Menu, ShieldAlert, User, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { SilentLogo } from './SilentLogo';

const PRIMARY_LINKS = [
  { to: '/features', label: 'Features' },
  { to: '/locations', label: 'Locations' },
  { to: '/pricing', label: 'Pricing' },
  { to: '/download', label: 'Download' },
  { to: '/about', label: 'About' },
  { to: '/contact', label: 'Support' },
];

export const Navbar: React.FC = () => {
  const [mobileOpen, setMobileOpen] = useState(false);
  const { user, isAuthenticated, logout } = useAuth();
  const navigate = useNavigate();

  const navClass = ({ isActive }: { isActive: boolean }) =>
    `text-sm font-medium transition-colors ${isActive ? 'text-[#00ff88]' : 'text-zinc-300 hover:text-white'
    }`;

  const handleLogout = async () => {
    await logout();
    setMobileOpen(false);
    navigate('/');
  };

  return (
    <header className="sticky top-0 z-50 border-b border-emerald-500/15 bg-[#040706]/85 backdrop-blur-xl">
      <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3.5 sm:px-6 lg:px-8">
        <Link to="/" onClick={() => setMobileOpen(false)} className="focus:outline-none">
          <SilentLogo size={36} subtitle />
        </Link>

        {/* Desktop Nav */}
        <nav className="hidden items-center gap-6 lg:flex" aria-label="Primary Navigation">
          {PRIMARY_LINKS.map((item) => (
            <NavLink key={item.to} to={item.to} className={navClass}>
              {item.label}
            </NavLink>
          ))}
          <NavLink to="/dashboard" className={navClass}>
            Dashboard
          </NavLink>
          <NavLink
            to="/admin"
            className={({ isActive }) =>
              `inline-flex items-center gap-1 text-xs font-mono uppercase tracking-wider transition-colors ${isActive ? 'text-[#00ff88]' : 'text-zinc-400 hover:text-emerald-300'
              }`
            }
          >
            <ShieldAlert className="h-3.5 w-3.5" />
            Admin
          </NavLink>
        </nav>

        {/* Auth Actions */}
        <div className="hidden items-center gap-3 lg:flex">
          {isAuthenticated && user ? (
            <>
              <Link
                to="/dashboard"
                className="inline-flex items-center gap-2 rounded-lg border border-emerald-500/25 bg-[#08120e] px-3 py-1.5 text-xs font-mono text-emerald-300"
              >
                <User className="h-3.5 w-3.5 text-[#00ff88]" />
                <span>{user.email}</span>
                <span className="rounded bg-[#00ff88]/15 px-1.5 py-0.5 text-[10px] uppercase text-[#00ff88]">
                  {user.role === 'admin' ? 'ADMIN · PRO' : user.plan_tier}
                </span>
              </Link>
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 px-3 py-2 text-xs font-medium text-zinc-300 hover:border-red-400/50 hover:text-white"
              >
                <LogOut className="h-3.5 w-3.5" />
                Logout
              </button>
            </>
          ) : (
            <>
              <Link
                to="/login"
                className="rounded-lg border border-emerald-500/25 px-4 py-2 text-sm font-medium text-zinc-200 transition hover:border-[#00ff88]/60 hover:text-white"
              >
                Login
              </Link>
              <Link
                to="/register"
                className="rounded-lg bg-[#00ff88] px-4 py-2 text-sm font-bold text-[#040706] shadow-[0_0_20px_rgba(0,255,136,0.28)] transition hover:bg-emerald-300"
              >
                Get SILENT VPN
              </Link>
            </>
          )}
        </div>

        {/* Mobile Toggle */}
        <button
          type="button"
          onClick={() => setMobileOpen((prev) => !prev)}
          aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
          aria-expanded={mobileOpen}
          className="inline-flex items-center justify-center rounded-lg border border-emerald-500/25 p-2 text-zinc-200 hover:border-[#00ff88]/50 lg:hidden"
        >
          {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {/* Mobile & Tablet Drawer */}
      {mobileOpen && (
        <div className="border-t border-emerald-500/15 bg-[#060c09] px-4 py-4 lg:hidden">
          <nav className="flex flex-col gap-3" aria-label="Mobile Navigation">
            {PRIMARY_LINKS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={() => setMobileOpen(false)}
                className={navClass}
              >
                {item.label}
              </NavLink>
            ))}
            <NavLink to="/dashboard" onClick={() => setMobileOpen(false)} className={navClass}>
              User Dashboard
            </NavLink>
            <NavLink to="/admin" onClick={() => setMobileOpen(false)} className={navClass}>
              Admin Console
            </NavLink>
            <div className="mt-2 border-t border-emerald-500/15 pt-3">
              {isAuthenticated && user ? (
                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  className="w-full rounded-lg border border-zinc-700 py-2 text-center text-sm font-medium text-zinc-200"
                >
                  Logout ({user.email})
                </button>
              ) : (
                <div className="grid grid-cols-2 gap-2.5">
                  <Link
                    to="/login"
                    onClick={() => setMobileOpen(false)}
                    className="rounded-lg border border-emerald-500/30 py-2 text-center text-sm font-medium text-zinc-200"
                  >
                    Login
                  </Link>
                  <Link
                    to="/register"
                    onClick={() => setMobileOpen(false)}
                    className="rounded-lg bg-[#00ff88] py-2 text-center text-sm font-bold text-[#040706]"
                  >
                    Register
                  </Link>
                </div>
              )}
            </div>
          </nav>
        </div>
      )}
    </header>
  );
};
