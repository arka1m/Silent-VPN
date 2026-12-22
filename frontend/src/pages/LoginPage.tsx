import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { AlertCircle, CheckCircle2, Eye, EyeOff, Lock } from 'lucide-react';
import { SilentLogo } from '../components/SilentLogo';
import { useAuth } from '../context/AuthContext';

interface LoginLocationState {
  registeredEmail?: string;
  registeredNotice?: string;
}

const EMAIL_PATTERN = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[A-Za-z]{2,}$/;

export const LoginPage: React.FC = () => {
  const { login, recentEmails } = useAuth();
  const location = useLocation();
  const locState = (location.state as LoginLocationState | null) ?? null;

  const [email, setEmail] = useState(() => locState?.registeredEmail || recentEmails[0] || '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanEmail = email.trim().toLowerCase();
    if (!EMAIL_PATTERN.test(cleanEmail)) {
      setError('Enter a valid email address.');
      return;
    }
    if (password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }

    setSubmitting(true);
    try {
      const profile = await login(cleanEmail, password, rememberMe);
      navigate(profile.role === 'admin' ? '/admin' : '/dashboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach authentication server.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto flex min-h-[78vh] max-w-md items-center px-4 py-12">
      <div className="glow-card w-full rounded-2xl border border-emerald-500/25 bg-[#08120e] p-8">
        <div className="mb-6 flex flex-col items-center text-center">
          <SilentLogo size={42} showText={false} />
          <h1 className="mt-4 text-2xl font-bold text-white">Sign In to SILENT VPN</h1>
          <p className="mt-1 text-xs text-zinc-400">
            JWT authentication backed by FastAPI &amp; Argon2id
          </p>
        </div>

        {locState?.registeredNotice && (
          <div
            role="status"
            className="mb-4 flex items-start gap-2 rounded-xl border border-[#00ff88]/35 bg-[#00ff88]/10 p-3 text-xs text-emerald-200"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#00ff88]" />
            <span>{locState.registeredNotice}</span>
          </div>
        )}

        {recentEmails.length > 0 && (
          <div className="mb-4">
            <p className="mb-1.5 text-[11px] font-medium text-zinc-400">Earlier signed-in accounts</p>
            <div className="flex flex-wrap gap-1.5">
              {recentEmails.map((saved) => (
                <button
                  key={saved}
                  type="button"
                  onClick={() => setEmail(saved)}
                  className={`rounded-lg border px-2.5 py-1 font-mono text-[11px] transition ${
                    email === saved
                      ? 'border-[#00ff88] bg-[#00ff88]/15 text-[#00ff88]'
                      : 'border-emerald-500/25 bg-[#040706] text-zinc-300 hover:border-emerald-400'
                  }`}
                >
                  {saved}
                </button>
              ))}
            </div>
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} method="post" className="space-y-4" noValidate>
          <div>
            <label htmlFor="login-email" className="block text-xs font-medium text-zinc-300">
              Email Address
            </label>
            <input
              id="login-email"
              name="email"
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@domain.com"
              className="mt-1.5 w-full rounded-xl border border-emerald-500/25 bg-[#040706] px-4 py-2.5 text-sm text-white placeholder-zinc-600 focus:border-[#00ff88] focus:outline-none"
            />
          </div>

          <div>
            <div className="flex items-center justify-between">
              <label htmlFor="login-password" className="block text-xs font-medium text-zinc-300">
                Password
              </label>
              <Link to="/forgot-password" className="text-xs text-[#00ff88] hover:underline">
                Forgot password?
              </Link>
            </div>
            <div className="relative mt-1.5">
              <input
                id="login-password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
                className="w-full rounded-xl border border-emerald-500/25 bg-[#040706] px-4 py-2.5 pr-10 text-sm text-white placeholder-zinc-600 focus:border-[#00ff88] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute inset-y-0 right-3 flex items-center text-zinc-400 hover:text-white"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <label className="flex cursor-pointer items-center justify-between text-xs text-zinc-300">
            <span>Stay signed in (Auto-Login on revisit)</span>
            <input
              type="checkbox"
              checked={rememberMe}
              onChange={(e) => setRememberMe(e.target.checked)}
              className="h-4 w-4 accent-[#00ff88]"
            />
          </label>

          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-300">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#00ff88] py-3 text-sm font-bold text-[#040706] transition hover:bg-emerald-300 disabled:opacity-60"
          >
            <Lock className="h-4 w-4" />
            {submitting ? 'Authenticating...' : 'Authenticate'}
          </button>
        </form>

        <p className="mt-6 text-center text-xs text-zinc-400">
          Need an account?{' '}
          <Link to="/register" className="font-semibold text-[#00ff88] hover:underline">
            Register here
          </Link>
        </p>
      </div>
    </div>
  );
};
