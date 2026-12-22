import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  RefreshCw,
} from 'lucide-react';
import { SilentLogo } from './SilentLogo';
import { evaluateResetPassword } from '../utils/passwordStrength';

export interface OtpDispatchResponse {
  message: string;
  cooldown_seconds?: number;
  expires_in_seconds?: number;
}

export interface OtpVerifyResponse {
  verified: boolean;
  reset_token: string;
  expires_in_seconds?: number;
}

interface ForgotPasswordFlowProps {
  initialEmail?: string;
  onRequestOtp: (email: string) => Promise<OtpDispatchResponse>;
  onVerifyOtp: (email: string, otp: string) => Promise<OtpVerifyResponse>;
  onResetPassword: (
    resetToken: string,
    newPassword: string,
    confirmPassword: string
  ) => Promise<{ status: string }>;
  onPasswordUpdated?: () => Promise<void> | void;
  onNavigateToLogin: () => void;
  loginLinkLabel?: string;
}

type FlowStep = 'email' | 'otp' | 'reset' | 'done';

const STEP_LABELS: { key: FlowStep; label: string }[] = [
  { key: 'email', label: '1. Email' },
  { key: 'otp', label: '2. Verify OTP' },
  { key: 'reset', label: '3. New Password' },
  { key: 'done', label: '4. Done' },
];

export const ForgotPasswordFlow: React.FC<ForgotPasswordFlowProps> = ({
  initialEmail = '',
  onRequestOtp,
  onVerifyOtp,
  onResetPassword,
  onPasswordUpdated,
  onNavigateToLogin,
  loginLinkLabel = 'Back to login',
}) => {
  const [step, setStep] = useState<FlowStep>('email');
  const [email, setEmail] = useState(initialEmail);
  const [otp, setOtp] = useState('');
  const [resetToken, setResetToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [redirectCountdown, setRedirectCountdown] = useState(3);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const strength = useMemo(() => evaluateResetPassword(newPassword), [newPassword]);
  const passwordsMatch = newPassword.length > 0 && newPassword === confirmPassword;

  useEffect(() => {
    if (cooldown <= 0) return;
    const id = window.setInterval(() => {
      setCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, [cooldown]);

  useEffect(() => {
    if (step !== 'done') return;
    setRedirectCountdown(3);
    const intervalId = window.setInterval(() => {
      setRedirectCountdown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    const timerId = window.setTimeout(() => {
      onNavigateToLogin();
    }, 3000);
    return () => {
      window.clearInterval(intervalId);
      window.clearTimeout(timerId);
    };
  }, [step, onNavigateToLogin]);

  const dispatchOtp = async (targetEmail: string, isResend: boolean) => {
    setError(null);
    setNotice(null);
    setSubmitting(true);
    try {
      const res = await onRequestOtp(targetEmail);
      setEmail(targetEmail);
      setOtp('');
      setResetToken('');
      setCooldown(res.cooldown_seconds ?? 60);
      setNotice(
        res.message ||
          'If an account exists for that email address, a 6-digit verification OTP has been sent.'
      );
      if (!isResend) {
        setStep('otp');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to send verification OTP.';
      const waitMatch = msg.match(/wait\s+(\d+)\s+seconds/i);
      if (waitMatch) {
        setCooldown(Number(waitMatch[1]));
      }
      setError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleRequestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = email.trim();
    if (!cleanEmail.includes('@') || cleanEmail.length < 5) {
      setError('Please enter a valid registered email address.');
      return;
    }
    await dispatchOtp(cleanEmail, false);
  };

  const handleResend = async () => {
    if (cooldown > 0 || submitting) return;
    await dispatchOtp(email.trim(), true);
  };

  const handleVerifySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanOtp = otp.replace(/\D/g, '');
    if (cleanOtp.length !== 6) {
      setError('Please enter the 6-digit verification OTP sent to your email.');
      return;
    }
    setError(null);
    setNotice(null);
    setSubmitting(true);
    try {
      const res = await onVerifyOtp(email.trim(), cleanOtp);
      if (!res.verified || !res.reset_token) {
        throw new Error('OTP verification failed. Please try again.');
      }
      setResetToken(res.reset_token);
      setNotice('Email verified. Choose a strong new password for your SILENT VPN account.');
      setStep('reset');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid or expired verification OTP.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!resetToken) {
      setError('OTP verification required before setting a new password.');
      setStep('otp');
      return;
    }
    if (!strength.isValid) {
      setError(
        'Password must be at least 8 characters and include uppercase, lowercase, number, and special character.'
      );
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('New Password and Confirm New Password do not match.');
      return;
    }

    setSubmitting(true);
    try {
      await onResetPassword(resetToken, newPassword, confirmPassword);
      setResetToken('');
      setOtp('');
      setNewPassword('');
      setConfirmPassword('');
      await onPasswordUpdated?.();
      setStep('done');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update password.');
    } finally {
      setSubmitting(false);
    }
  };

  const activeIdx = STEP_LABELS.findIndex((item) => item.key === step);

  return (
    <div className="w-full">
      <div className="mb-5 flex flex-col items-center text-center">
        <SilentLogo size={40} showText={false} />
        <h1 className="mt-4 text-2xl font-bold text-white">
          {step === 'email' && 'Forgot Password'}
          {step === 'otp' && 'Verify Email OTP'}
          {step === 'reset' && 'Create New Password'}
          {step === 'done' && 'Password Reset Successful'}
        </h1>
        <p className="mt-1 text-xs text-zinc-400">
          {step === 'email' && 'Enter your registered email address to receive a 6-digit OTP.'}
          {step === 'otp' && `Enter the 6-digit OTP sent to ${email.trim()} (expires in 5 minutes).`}
          {step === 'reset' && 'Set a strong new password for your SILENT VPN account.'}
          {step === 'done' && 'Your password was updated and all prior sessions were invalidated.'}
        </p>
      </div>

      <div className="mb-6 grid grid-cols-4 gap-1.5" aria-label="Password recovery steps">
        {STEP_LABELS.map((item, idx) => {
          const isCurrent = idx === activeIdx;
          const isDone = idx < activeIdx || step === 'done';
          return (
            <div
              key={item.key}
              className={`flex items-center justify-center rounded-lg border px-1.5 py-1.5 text-center text-[10px] font-semibold leading-tight transition ${
                isCurrent
                  ? 'border-[#00ff88] bg-[#00ff88]/15 text-[#00ff88]'
                  : isDone
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                    : 'border-emerald-950/70 bg-[#040706] text-zinc-500'
              }`}
            >
              {item.label}
            </div>
          );
        })}
      </div>

      {step === 'email' && (
        <form onSubmit={(e) => void handleRequestSubmit(e)} className="space-y-4" noValidate>
          <div>
            <label htmlFor="reset-email" className="block text-xs font-medium text-zinc-300">
              Registered Email Address
            </label>
            <input
              id="reset-email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@domain.com"
              className="mt-1.5 w-full rounded-xl border border-emerald-500/25 bg-[#040706] px-4 py-2.5 text-sm text-white placeholder-zinc-600 focus:border-[#00ff88] focus:outline-none"
            />
          </div>

          <p className="rounded-xl border border-emerald-500/15 bg-[#040706] px-3 py-2 text-[11px] text-zinc-400">
            We will email a single-use 6-digit OTP expiring in 5 minutes. No recovery keys are issued here.
          </p>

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
            <Mail className="h-4 w-4" />
            {submitting ? 'Sending OTP...' : 'Send Verification OTP'}
          </button>
        </form>
      )}

      {step === 'otp' && (
        <form onSubmit={(e) => void handleVerifySubmit(e)} className="space-y-4" noValidate>
          {notice && (
            <div className="flex items-start gap-2 rounded-xl border border-[#00ff88]/35 bg-[#00ff88]/10 p-3 text-xs text-emerald-200">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#00ff88]" />
              <span>{notice}</span>
            </div>
          )}

          <div>
            <label htmlFor="reset-otp" className="block text-xs font-medium text-zinc-300">
              6-Digit Verification OTP
            </label>
            <input
              id="reset-otp"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              required
              value={otp}
              onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="000000"
              className="mt-1.5 w-full rounded-xl border border-emerald-500/25 bg-[#040706] px-4 py-3 text-center font-mono text-xl font-bold tracking-[0.45em] text-[#00ff88] placeholder-zinc-700 focus:border-[#00ff88] focus:outline-none"
            />
          </div>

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
            disabled={submitting || otp.length !== 6}
            className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#00ff88] py-3 text-sm font-bold text-[#040706] transition hover:bg-emerald-300 disabled:opacity-60"
          >
            <KeyRound className="h-4 w-4" />
            {submitting ? 'Verifying OTP...' : 'Verify OTP'}
          </button>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
            <button
              type="button"
              onClick={() => {
                setError(null);
                setNotice(null);
                setOtp('');
                setStep('email');
              }}
              className="inline-flex items-center gap-1 text-zinc-400 hover:text-white"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Change email
            </button>

            <button
              type="button"
              onClick={() => void handleResend()}
              disabled={cooldown > 0 || submitting}
              className="inline-flex items-center gap-1.5 font-semibold text-[#00ff88] hover:underline disabled:cursor-not-allowed disabled:text-zinc-500 disabled:no-underline"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              {cooldown > 0 ? `Resend OTP in ${cooldown}s` : 'Resend OTP'}
            </button>
          </div>
        </form>
      )}

      {step === 'reset' && (
        <form onSubmit={(e) => void handleResetSubmit(e)} className="space-y-4" noValidate>
          {notice && (
            <div className="flex items-start gap-2 rounded-xl border border-[#00ff88]/35 bg-[#00ff88]/10 p-3 text-xs text-emerald-200">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#00ff88]" />
              <span>{notice}</span>
            </div>
          )}

          <div>
            <label htmlFor="new-password" className="block text-xs font-medium text-zinc-300">
              New Password
            </label>
            <div className="relative mt-1.5">
              <input
                id="new-password"
                type={showNewPassword ? 'text' : 'password'}
                autoComplete="new-password"
                required
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="At least 8 characters"
                className="w-full rounded-xl border border-emerald-500/25 bg-[#040706] px-4 py-2.5 pr-10 text-sm text-white placeholder-zinc-600 focus:border-[#00ff88] focus:outline-none"
              />
              <button
                type="button"
                aria-label={showNewPassword ? 'Hide new password' : 'Show new password'}
                onClick={() => setShowNewPassword((prev) => !prev)}
                className="absolute inset-y-0 right-0 flex items-center px-3 text-zinc-400 hover:text-[#00ff88]"
              >
                {showNewPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <div
            aria-label="Password strength meter"
            className="space-y-2 rounded-xl border border-emerald-500/15 bg-[#040706] p-3"
          >
            <div className="flex items-center justify-between text-xs">
              <span className="text-zinc-400">Password Strength</span>
              <span className={strength.isValid ? 'font-semibold text-[#00ff88]' : 'font-semibold text-amber-300'}>
                {strength.label}
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-900">
              <div
                className={`h-full transition-all duration-300 ${strength.barColor}`}
                style={{ width: `${(strength.score / strength.maxScore) * 100}%` }}
              />
            </div>
            <ul className="space-y-1 text-[11px] text-zinc-400">
              {strength.rules.map((rule) => (
                <li key={rule.key} className={rule.met ? 'text-[#00ff88]' : ''}>
                  {rule.met ? '✓' : '•'} {rule.label}
                </li>
              ))}
            </ul>
          </div>

          <div>
            <label htmlFor="confirm-password" className="block text-xs font-medium text-zinc-300">
              Confirm New Password
            </label>
            <div className="relative mt-1.5">
              <input
                id="confirm-password"
                type={showConfirmPassword ? 'text' : 'password'}
                autoComplete="new-password"
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter new password"
                className="w-full rounded-xl border border-emerald-500/25 bg-[#040706] px-4 py-2.5 pr-10 text-sm text-white placeholder-zinc-600 focus:border-[#00ff88] focus:outline-none"
              />
              <button
                type="button"
                aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
                onClick={() => setShowConfirmPassword((prev) => !prev)}
                className="absolute inset-y-0 right-0 flex items-center px-3 text-zinc-400 hover:text-[#00ff88]"
              >
                {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
            {confirmPassword.length > 0 && !passwordsMatch && (
              <p className="mt-1 text-[11px] text-red-400">Passwords do not match.</p>
            )}
          </div>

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
            <Lock className="h-4 w-4" />
            {submitting ? 'Updating Password...' : 'Update Password'}
          </button>
        </form>
      )}

      {step === 'done' && (
        <div className="space-y-4 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-[#00ff88]/40 bg-[#00ff88]/15 text-[#00ff88]">
            <Check className="h-6 w-6" />
          </div>
          <p className="text-xs text-zinc-300">
            All prior sessions were invalidated. Redirecting to sign in in{' '}
            <span className="font-mono font-bold text-[#00ff88]">{redirectCountdown}s</span>...
          </p>
          <button
            type="button"
            onClick={onNavigateToLogin}
            className="w-full rounded-xl bg-[#00ff88] py-3 text-sm font-bold text-[#040706] transition hover:bg-emerald-300"
          >
            Continue to Login
          </button>
        </div>
      )}

      {step !== 'done' && (
        <p className="mt-6 text-center text-xs text-zinc-400">
          Remembered your password?{' '}
          <button
            type="button"
            onClick={onNavigateToLogin}
            className="font-semibold text-[#00ff88] hover:underline"
          >
            {loginLinkLabel}
          </button>
        </p>
      )}
    </div>
  );
};
