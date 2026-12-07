import React from 'react';
import { Link } from 'react-router-dom';
import { SilentLogo } from './SilentLogo';

export const Footer: React.FC = () => {
  return (
    <footer className="border-t border-emerald-500/15 bg-[#030605]">
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="grid gap-10 md:grid-cols-4">
          <div className="space-y-4 md:col-span-1">
            <SilentLogo size={34} subtitle />
            <p className="text-sm leading-relaxed text-zinc-400">
              WireGuard-first VPN infrastructure engineered for cryptographic key isolation, strict
              data minimization, and transparent security operations.
            </p>
          </div>

          <div>
            <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-[#00ff88]">
              Platform
            </h3>
            <ul className="mt-3 space-y-2 text-sm text-zinc-400">
              <li><Link to="/features" className="hover:text-white">Security Features</Link></li>
              <li><Link to="/locations" className="hover:text-white">Planned Locations</Link></li>
              <li><Link to="/pricing" className="hover:text-white">Pricing Plans</Link></li>
              <li><Link to="/download" className="hover:text-white">Download App</Link></li>
              <li><Link to="/dashboard" className="hover:text-white">User Dashboard</Link></li>
            </ul>
          </div>

          <div>
            <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-[#00ff88]">
              Account & Ops
            </h3>
            <ul className="mt-3 space-y-2 text-sm text-zinc-400">
              <li><Link to="/login" className="hover:text-white">Login</Link></li>
              <li><Link to="/register" className="hover:text-white">Create Account</Link></li>
              <li><Link to="/forgot-password" className="hover:text-white">Reset Password</Link></li>
              <li><Link to="/admin" className="hover:text-white">Admin Console</Link></li>
            </ul>
          </div>

          <div>
            <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-[#00ff88]">
              Legal & Trust
            </h3>
            <ul className="mt-3 space-y-2 text-sm text-zinc-400">
              <li><Link to="/about" className="hover:text-white">About SILENT VPN</Link></li>
              <li><Link to="/privacy" className="hover:text-white">Privacy Policy</Link></li>
              <li><Link to="/terms" className="hover:text-white">Terms & Conditions</Link></li>
              <li><Link to="/contact" className="hover:text-white">Contact & Security</Link></li>
              <li>
                <a
                  href="https://arka1m.github.io/Silent-VPN/"
                  target="_blank"
                  rel="noreferrer"
                  className="hover:text-white"
                >
                  Official Website
                </a>
              </li>
              <li>
                <a
                  href="https://github.com/arka1m/Silent-VPN"
                  target="_blank"
                  rel="noreferrer"
                  className="hover:text-white"
                >
                  GitHub Source
                </a>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-10 flex flex-col items-start justify-between gap-4 border-t border-emerald-500/15 pt-6 text-xs text-zinc-500 sm:flex-row sm:items-center">
          <p>© {new Date().getFullYear()} SILENT VPN. Stay Private. Stay Silent.</p>
          <p className="font-mono text-zinc-400">
            SILENT VPN · Multi-Transport Control Plane &amp; Cross-Platform Client
          </p>
        </div>
      </div>
    </footer>
  );
};
