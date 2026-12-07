import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, CheckCircle2, KeyRound } from 'lucide-react';
import { SilentLogo } from '../components/SilentLogo';
import { requestPasswordReset, submitPasswordReset } from '../services/apiClient';

export const ForgotPasswordPage: React.FC = () => {
  const [email, setEmail] = useState('');
  const [token, setToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [step, setStep] = useState<'request' | 'confirm'>('request');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (!email.trim().includes('@')) {
      setError('Please enter a valid account email address.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await requestPasswordReset(email.trim());
      if (res.dev_reset_token) {
        setToken(res.dev_reset_token);
        setNotice(`Dev reset token issued: ${res.dev_reset_token}`);
      } else {
        setNotice(res.message);
      }
      setStep('confirm');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to process recovery request.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (newPassword.length < 12) {
      setError('New password must be at least 12 characters.');
      return;
    }

    setSubmitting(true);
    try {
      await submitPasswordReset(token.trim(), newPassword);
      setNotice('Password updated and all prior sessions revoked. You can now sign in.');
      setStep('request');
      setPasswordFieldsReset();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Password reset failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const setPasswordFieldsReset = () => {
    setToken('');
    setNewPassword('');
  };

  return (
    <div className="mx-auto flex min-h-[72vh] max-w-md items-center px-4 py-12">
      <div className="glow-card w-full rounded-2xl border border-emerald-500/25 bg-[#08120e] p-8">
        <div className="mb-6 flex flex-col items-center text-center">
          <SilentLogo size={40} showText={false} />
          <h1 className="mt-4 text-2xl font-bold text-white">Reset Account Password</h1>
          <p className="mt-1 text-xs text-zinc-400">
            Time-limited single-use recovery tokens revoke all active refresh sessions
          </p>
        </div>

        {step === 'request' ? (
          <form onSubmit={(e) => void handleRequest(e)} className="space-y-4" noValidate>
            <div>
              <label htmlFor="reset-email" className="block text-xs font-medium text-zinc-300">
                Registered Email Address
              </label>
              <input
                id="reset-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@domain.com"
                className="mt-1.5 w-full rounded-xl border border-emerald-500/25 bg-[#040706] px-4 py-2.5 text-sm text-white placeholder-zinc-600 focus:border-[#00ff88] focus:outline-none"
              />
            </div>

            {error && (
              <div className="flex items-start gap-2 rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-300">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {notice && (
              <div className="flex items-start gap-2 rounded-xl border border-[#00ff88]/35 bg-[#00ff88]/10 p-3 text-xs text-emerald-200">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#00ff88]" />
                <span>{notice}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#00ff88] py-3 text-sm font-bold text-[#040706] hover:bg-emerald-300 disabled:opacity-60"
            >
              <KeyRound className="h-4 w-4" />
              {submitting ? 'Generating Token...' : 'Request Recovery Token'}
            </button>
          </form>
        ) : (
          <form onSubmit={(e) => void handleReset(e)} className="space-y-4" noValidate>
            <div>
              <label htmlFor="reset-token" className="block text-xs font-medium text-zinc-300">
                Recovery Token
              </label>
              <input
                id="reset-token"
                type="text"
                value={token}
                onChange={(e) => setToken(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-emerald-500/25 bg-[#040706] px-4 py-2.5 font-mono text-xs text-white focus:border-[#00ff88] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="reset-newpw" className="block text-xs font-medium text-zinc-300">
                New Password (min 12 chars)
              </label>
              <input
                id="reset-newpw"
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="mt-1.5 w-full rounded-xl border border-emerald-500/25 bg-[#040706] px-4 py-2.5 text-sm text-white focus:border-[#00ff88] focus:outline-none"
              />
            </div>

            {error && (
              <div className="flex items-start gap-2 rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-300">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {notice && (
              <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 font-mono text-[11px] break-all text-amber-200">
                {notice}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#00ff88] py-3 text-sm font-bold text-[#040706] hover:bg-emerald-300 disabled:opacity-60"
            >
              Confirm Password Reset
            </button>
          </form>
        )}

        <p className="mt-6 text-center text-xs text-zinc-400">
          Remembered your password?{' '}
          <Link to="/login" className="font-semibold text-[#00ff88] hover:underline">
            Back to login
          </Link>
        </p>
      </div>
    </div>
  );
};
