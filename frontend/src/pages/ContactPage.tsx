import React, { useState } from 'react';
import { AlertCircle, CheckCircle2, Mail, MessageSquare, ShieldAlert } from 'lucide-react';
import { SUPPORT_FAQS } from '../data/vpnCatalog';
import { createSupportTicket } from '../services/apiClient';

export const ContactPage: React.FC = () => {
  const [email, setEmail] = useState('');
  const [topic, setTopic] = useState('Technical Support');
  const [message, setMessage] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (!email.trim().includes('@')) {
      setError('Enter a valid reply email address.');
      return;
    }
    if (message.trim().length < 15) {
      setError('Please provide at least 15 characters describing your inquiry.');
      return;
    }

    setSubmitting(true);
    try {
      const ticket = await createSupportTicket({
        email: email.trim(),
        topic,
        message: message.trim(),
      });
      setNotice(`Support ticket #${ticket.id} created (status: ${ticket.status}).`);
      setMessage('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit support ticket.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6 lg:px-8">
      <div className="max-w-2xl">
        <p className="font-mono text-xs uppercase tracking-widest text-[#00ff88]">
          Contact &amp; Security Disclosure
        </p>
        <h1 className="mt-2 text-4xl font-extrabold tracking-tight text-white">
          Support &amp; Engineering Inquiries
        </h1>
        <p className="mt-3 text-sm text-zinc-300">
          Questions about WireGuard deployment, device keys, or responsible vulnerability
          disclosure? Submit a support ticket or review the technical FAQ below.
        </p>
      </div>

      <div className="mt-10 grid gap-10 lg:grid-cols-12">
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="glow-card space-y-4 rounded-2xl border border-emerald-500/25 bg-[#08120e] p-6 lg:col-span-7"
          noValidate
        >
          <h2 className="flex items-center gap-2 text-lg font-bold text-white">
            <MessageSquare className="h-5 w-5 text-[#00ff88]" />
            Send Support Message
          </h2>

          <div>
            <label htmlFor="support-email" className="block text-xs font-medium text-zinc-300">
              Your Email
            </label>
            <input
              id="support-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@domain.com"
              className="mt-1.5 w-full rounded-xl border border-emerald-500/25 bg-[#040706] px-4 py-2.5 text-sm text-white placeholder-zinc-600 focus:border-[#00ff88] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="support-topic" className="block text-xs font-medium text-zinc-300">
              Topic
            </label>
            <select
              id="support-topic"
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-emerald-500/25 bg-[#040706] px-4 py-2.5 text-sm text-white focus:border-[#00ff88] focus:outline-none"
            >
              <option>Technical Support</option>
              <option>Account &amp; Billing</option>
              <option>Security Vulnerability Report</option>
              <option>Infrastructure &amp; Locations</option>
            </select>
          </div>

          <div>
            <label htmlFor="support-msg" className="block text-xs font-medium text-zinc-300">
              Details
            </label>
            <textarea
              id="support-msg"
              rows={5}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Describe your OS, client version, or question..."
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
            className="inline-flex items-center gap-2 rounded-xl bg-[#00ff88] px-6 py-3 text-sm font-bold text-[#040706] hover:bg-emerald-300 disabled:opacity-60"
          >
            <Mail className="h-4 w-4" />
            {submitting ? 'Submitting...' : 'Submit Ticket'}
          </button>
        </form>

        <div className="space-y-4 lg:col-span-5">
          <div className="rounded-2xl border border-emerald-500/20 bg-[#08120e] p-6">
            <h2 className="flex items-center gap-2 text-base font-bold text-white">
              <ShieldAlert className="h-5 w-5 text-[#00ff88]" />
              Responsible Disclosure
            </h2>
            <p className="mt-2 text-xs leading-relaxed text-zinc-400">
              Never submit live private keys, passwords, or secrets in support forms. Security
              reports are triaged directly by infrastructure engineers.
            </p>
          </div>

          <div className="space-y-3">
            {SUPPORT_FAQS.map((faq) => (
              <details
                key={faq.q}
                className="rounded-2xl border border-emerald-500/20 bg-[#08120e] p-4 text-sm"
              >
                <summary className="cursor-pointer font-semibold text-white">{faq.q}</summary>
                <p className="mt-2 text-xs leading-relaxed text-zinc-400">{faq.a}</p>
              </details>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
