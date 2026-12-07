import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertCircle, ShieldPlus } from 'lucide-react';
import { SilentLogo } from '../components/SilentLogo';
import { useAuth } from '../context/AuthContext';

function computePasswordStrength(pw: string): { score: number; label: string; color: string } {
  let score = 0;
  if (pw.length >= 12) score += 1;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score += 1;
  if (/\d/.test(pw)) score += 1;
  if (/[^A-Za-z0-9]/.test(pw)) score += 1;

  if (score <= 1) return { score, label: 'Weak (use 12+ chars, mixed case, digits & symbols)', color: 'bg-red-500' };
  if (score === 2) return { score, label: 'Fair', color: 'bg-amber-400' };
  if (score === 3) return { score, label: 'Strong', color: 'bg-emerald-400' };
  return { score, label: 'Hardened', color: 'bg-[#00ff88]' };
}

export const RegisterPage: React.FC = () => {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [acceptedLegal, setAcceptedLegal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { register } = useAuth();
  const navigate = useNavigate();

  const strength = useMemo(() => computePasswordStrength(password), [password]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (fullName.trim().length < 2) {
      setError('Enter your name or handle (at least 2 characters).');
      return;
    }
    if (!email.trim().includes('@')) {
      setError('Enter a valid email address.');
      return;
    }
    if (password.length < 12) {
      setError('For security, passwords must be at least 12 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    if (!acceptedLegal) {
      setError('You must review and accept the Privacy Policy and Terms & Conditions.');
      return;
    }

    setSubmitting(true);
    try {
      await register(fullName.trim(), email.trim(), password);
      navigate('/dashboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration request failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto flex min-h-[82vh] max-w-md items-center px-4 py-12">
      <div className="glow-card w-full rounded-2xl border border-emerald-500/25 bg-[#08120e] p-8">
        <div className="mb-6 flex flex-col items-center text-center">
          <SilentLogo size={42} showText={false} />
          <h1 className="mt-4 text-2xl font-bold text-white">Create SILENT VPN Account</h1>
          <p className="mt-1 text-xs text-zinc-400">
            Zero private keys stored · Argon2id server-side password hashing
          </p>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4" noValidate>
          <div>
            <label htmlFor="reg-name" className="block text-xs font-medium text-zinc-300">
              Account Name / Alias
            </label>
            <input
              id="reg-name"
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Alex Mercer"
              className="mt-1.5 w-full rounded-xl border border-emerald-500/25 bg-[#040706] px-4 py-2.5 text-sm text-white placeholder-zinc-600 focus:border-[#00ff88] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="reg-email" className="block text-xs font-medium text-zinc-300">
              Email Address
            </label>
            <input
              id="reg-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@domain.com"
              className="mt-1.5 w-full rounded-xl border border-emerald-500/25 bg-[#040706] px-4 py-2.5 text-sm text-white placeholder-zinc-600 focus:border-[#00ff88] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="reg-password" className="block text-xs font-medium text-zinc-300">
              Master Password (min 12 chars)
            </label>
            <input
              id="reg-password"
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••••••"
              className="mt-1.5 w-full rounded-xl border border-emerald-500/25 bg-[#040706] px-4 py-2.5 text-sm text-white placeholder-zinc-600 focus:border-[#00ff88] focus:outline-none"
            />
            {password && (
              <div className="mt-2 space-y-1">
                <div className="grid grid-cols-4 gap-1">
                  {[1, 2, 3, 4].map((idx) => (
                    <div
                      key={idx}
                      className={`h-1 rounded-full ${
                        idx <= strength.score ? strength.color : 'bg-zinc-800'
                      }`}
                    />
                  ))}
                </div>
                <p className="font-mono text-[11px] text-zinc-400">Strength: {strength.label}</p>
              </div>
            )}
          </div>

          <div>
            <label htmlFor="reg-confirm" className="block text-xs font-medium text-zinc-300">
              Confirm Password
            </label>
            <input
              id="reg-confirm"
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="••••••••••••"
              className="mt-1.5 w-full rounded-xl border border-emerald-500/25 bg-[#040706] px-4 py-2.5 text-sm text-white placeholder-zinc-600 focus:border-[#00ff88] focus:outline-none"
            />
          </div>

          <label className="flex items-start gap-2.5 text-xs text-zinc-400">
            <input
              type="checkbox"
              checked={acceptedLegal}
              onChange={(e) => setAcceptedLegal(e.target.checked)}
              className="mt-0.5 accent-[#00ff88]"
            />
            <span>
              I agree to the{' '}
              <Link to="/terms" className="text-[#00ff88] hover:underline">
                Terms &amp; Conditions
              </Link>{' '}
              and{' '}
              <Link to="/privacy" className="text-[#00ff88] hover:underline">
                Privacy Policy
              </Link>
              .
            </span>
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
            <ShieldPlus className="h-4 w-4" />
            {submitting ? 'Creating Account...' : 'Create Account'}
          </button>
        </form>

        <p className="mt-6 text-center text-xs text-zinc-400">
          Already registered?{' '}
          <Link to="/login" className="font-semibold text-[#00ff88] hover:underline">
            Sign in
          </Link>
        </p>
      </div>
    </div>
  );
};
