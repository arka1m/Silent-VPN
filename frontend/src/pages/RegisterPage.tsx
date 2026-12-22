import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertCircle, CheckCircle2, Eye, EyeOff, ShieldPlus } from 'lucide-react';
import { SilentLogo } from '../components/SilentLogo';
import { useAuth } from '../context/AuthContext';

const EMAIL_PATTERN = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[A-Za-z]{2,}$/;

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
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [acceptedLegal, setAcceptedLegal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [registeredEmail, setRegisteredEmail] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const passwordInputRef = useRef<HTMLInputElement>(null);
  const confirmInputRef = useRef<HTMLInputElement>(null);

  const { register } = useAuth();
  const navigate = useNavigate();

  const strength = useMemo(() => computePasswordStrength(password), [password]);
  const passwordsMatch =
    password.length > 0 && confirmPassword.length > 0 && password === confirmPassword;

  useEffect(() => {
    if (!registeredEmail) return;
    const timer = window.setTimeout(() => {
      navigate('/login', {
        replace: true,
        state: {
          registeredEmail,
          registeredNotice: 'Account created successfully! Sign in with your new password.',
        },
      });
    }, 1400);
    return () => window.clearTimeout(timer);
  }, [registeredEmail, navigate]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanName = fullName.trim();
    const cleanEmail = email.trim().toLowerCase();
    // Read DOM input values as fallback if a browser password manager filled DOM without firing synthetic onChange
    const actualPassword =
      password.length > 0 ? password : (passwordInputRef.current?.value ?? '');
    const actualConfirm =
      confirmPassword.length > 0 ? confirmPassword : (confirmInputRef.current?.value ?? '');

    if (actualPassword !== password) setPassword(actualPassword);
    if (actualConfirm !== confirmPassword) setConfirmPassword(actualConfirm);

    if (cleanName.length < 2) {
      setError('Enter your Account Name / Alias (at least 2 characters).');
      return;
    }
    if (!EMAIL_PATTERN.test(cleanEmail)) {
      setError('Enter a valid email address.');
      return;
    }
    if (actualPassword.length < 12) {
      setError('For security, passwords must be at least 12 characters.');
      return;
    }
    if (actualPassword !== actualConfirm) {
      setError('Passwords do not match.');
      return;
    }
    if (!acceptedLegal) {
      setError('You must review and accept the Privacy Policy and Terms & Conditions.');
      return;
    }

    setSubmitting(true);
    try {
      const created = await register(cleanName, cleanEmail, actualPassword, actualConfirm, true);
      setPassword('');
      setConfirmPassword('');
      setRegisteredEmail(created.email);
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

        {registeredEmail ? (
          <div role="status" className="space-y-4 text-center">
            <div className="flex items-start gap-2.5 rounded-xl border border-[#00ff88]/40 bg-[#00ff88]/10 p-4 text-left text-xs text-emerald-200">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#00ff88]" />
              <div>
                <p className="font-semibold text-white">Account created successfully!</p>
                <p className="mt-1 text-zinc-300">
                  Registered <span className="font-mono text-[#00ff88]">{registeredEmail}</span>. Redirecting to Sign In...
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                navigate('/login', {
                  replace: true,
                  state: {
                    registeredEmail,
                    registeredNotice: 'Account created successfully! Sign in with your new password.',
                  },
                })
              }
              className="inline-flex w-full items-center justify-center rounded-xl bg-[#00ff88] py-3 text-sm font-bold text-[#040706] transition hover:bg-emerald-300"
            >
              Continue to Login
            </button>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4" noValidate>
            <div>
              <label htmlFor="reg-name" className="block text-xs font-medium text-zinc-300">
                Account Name / Alias
              </label>
              <input
                id="reg-name"
                name="fullName"
                type="text"
                autoComplete="name"
                required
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
                name="email"
                type="email"
                autoComplete="email"
                required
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
              <div className="relative mt-1.5">
                <input
                  ref={passwordInputRef}
                  id="reg-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  required
                  minLength={12}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimum 12 characters"
                  className="w-full rounded-xl border border-emerald-500/25 bg-[#040706] px-4 py-2.5 pr-10 text-sm text-white placeholder-zinc-600 focus:border-[#00ff88] focus:outline-none"
                />
                <button
                  type="button"
                  aria-label={showPassword ? 'Hide master entry' : 'Show master entry'}
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute inset-y-0 right-3 flex items-center text-zinc-400 hover:text-white"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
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
              <div className="relative mt-1.5">
                <input
                  ref={confirmInputRef}
                  id="reg-confirm"
                  name="confirmPassword"
                  type={showConfirmPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  required
                  minLength={12}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter your password"
                  className="w-full rounded-xl border border-emerald-500/25 bg-[#040706] px-4 py-2.5 pr-10 text-sm text-white placeholder-zinc-600 focus:border-[#00ff88] focus:outline-none"
                />
                <button
                  type="button"
                  aria-label={showConfirmPassword ? 'Hide repeated entry' : 'Show repeated entry'}
                  onClick={() => setShowConfirmPassword((prev) => !prev)}
                  className="absolute inset-y-0 right-3 flex items-center text-zinc-400 hover:text-white"
                >
                  {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              {confirmPassword.length > 0 && (
                <p
                  className={`mt-1 text-[11px] ${
                    passwordsMatch ? 'text-[#00ff88]' : 'text-red-400'
                  }`}
                >
                  {passwordsMatch ? 'Passwords match' : 'Passwords do not match.'}
                </p>
              )}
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
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-300"
              >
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
        )}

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
