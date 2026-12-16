import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { ArrowLeft, KeyRound, Lock, ShieldAlert, ShieldCheck } from 'lucide-react';
import LanguageSelector from '../../components/LanguageSelector';
import { getUiLanguageMode, setUiLanguagePreference } from '../../i18n';
import { api, setCsrfToken } from '../../services/api';

export default function AdminAuthGate({ authState, user, onVerified }) {
  const { t } = useTranslation();
  const [uiLang, setUiLang] = useState(() => getUiLanguageMode());
  const [email, setEmail] = useState(user?.email || '');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [requires2FA, setRequires2FA] = useState(Boolean(authState?.two_factor_enabled));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Regular authenticated users MUST NEVER pass into Admin Portal UI
  if (authState?.authenticated && !authState?.admin_eligible) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-[#08090D] text-slate-100">
        <div className="max-w-md w-full p-8 rounded-3xl nexus-card border border-rose-500/30 text-center space-y-4">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center">
            <ShieldAlert className="w-7 h-7 text-rose-400" />
          </div>
          <h1 className="text-xl font-bold">{t('admin.restrictedTitle', '403 · Restricted Access')}</h1>
          <p className="text-sm nexus-muted">
            {t('admin.restrictedBody', 'Regular user accounts cannot access administrator dashboards, telemetry, or controls.')}
          </p>
          <Link
            to="/app/chat"
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-sm font-semibold transition"
          >
            <ArrowLeft className="w-4 h-4" /> {t('admin.returnChat', 'Return to Chat')}
          </Link>
        </div>
      </div>
    );
  }

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res = await api('admin/auth/login/', 'POST', {
        email: email.trim(),
        password,
        totp_code: totpCode.trim(),
      });
      if (res?.requires_2fa) {
        setRequires2FA(true);
        setBusy(false);
        return;
      }
      if (res?.csrf) setCsrfToken(res.csrf);
      if (res?.verified) {
        onVerified?.();
      }
    } catch (err) {
      setError(err.message || 'Administrator verification failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-6 bg-[#08090D] text-slate-100 relative overflow-hidden">
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_top,rgba(139,92,246,0.14),transparent_55%)] pointer-events-none" />
      <div className="max-w-md w-full p-8 rounded-3xl nexus-card border border-[var(--border-color)] shadow-2xl space-y-6 relative z-10">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-violet-600 to-cyan-500 flex items-center justify-center shadow-lg shadow-violet-600/25">
              <ShieldCheck className="w-6 h-6 text-white" />
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-tight">Nexus Admin Gate</h1>
              <p className="text-xs nexus-muted">Separate server-verified RBAC authentication</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <LanguageSelector
              compact
              variant="ui"
              align="right"
              value={uiLang}
              onChange={(code) => {
                setUiLang(code);
                setUiLanguagePreference(code);
              }}
              label={t('language.uiLanguageLabel', 'Website interface language')}
            />
            <Link to="/app/chat" className="text-xs nexus-muted hover:text-violet-400">
              {t('common.back', 'Back')}
            </Link>
          </div>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="adm-email" className="text-xs font-medium nexus-muted">
              Administrator Email
            </label>
            <input
              id="adm-email"
              name="email"
              type="email"
              required
              autoComplete="username"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="admin@domain.com"
              className="w-full px-3.5 py-2.5 rounded-xl nexus-surface border text-sm focus:outline-none focus:border-violet-500"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="adm-pw" className="text-xs font-medium nexus-muted">
              Administrator Password
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 nexus-muted absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                id="adm-pw"
                name="password"
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Confirm administrator password"
                className="w-full pl-10 pr-3.5 py-2.5 rounded-xl nexus-surface border text-sm focus:outline-none focus:border-violet-500"
              />
            </div>
          </div>

          {requires2FA && (
            <div className="space-y-1.5">
              <label htmlFor="adm-totp" className="text-xs font-medium text-cyan-300 flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5" /> 6-Digit Authenticator Code (2FA)
              </label>
              <input
                id="adm-totp"
                name="totp_code"
                type="text"
                inputMode="numeric"
                maxLength={6}
                required
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value)}
                placeholder="000000"
                className="w-full px-3.5 py-2.5 rounded-xl nexus-surface border border-cyan-500/40 text-sm tracking-[0.35em] text-center font-mono focus:outline-none focus:border-cyan-400"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full py-2.5 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 text-white font-semibold text-sm shadow-lg shadow-violet-600/20 disabled:opacity-60 transition"
          >
            {busy ? 'Verifying Credentials…' : requires2FA ? 'Verify 2FA & Enter Console' : 'Authenticate Admin Session'}
          </button>
        </form>

        <p className="text-[11px] nexus-muted text-center">
          Admin actions are recorded in the tamper-resistant cryptographic audit ledger. Admin portal sessions expire automatically after 4 hours.
        </p>
      </div>
    </div>
  );
}
