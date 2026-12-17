import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ArrowLeft, KeyRound, Lock, ShieldAlert } from 'lucide-react';
import { NexusLogo } from '../../components/Brand';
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

  if (authState?.authenticated && !authState?.admin_eligible) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-[#F8F9FC] text-[#111827]">
        <div className="max-w-md w-full p-8 rounded-3xl bg-white border border-[#E5E7EB] shadow-nexus-md text-center space-y-4">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-rose-50 border border-rose-200 flex items-center justify-center">
            <ShieldAlert className="w-7 h-7 text-rose-600" />
          </div>
          <h1 className="text-xl font-bold text-[#111827]">{t('admin.restrictedTitle', '403 · Restricted Access')}</h1>
          <p className="text-sm text-[#6B7280] leading-relaxed">
            {t('admin.restrictedBody', 'Regular user accounts cannot access administrator dashboards, telemetry, or controls.')}
          </p>
          <Link
            to="/app/chat"
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-sm font-semibold transition"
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
    <div className="min-h-screen flex items-center justify-center p-5 sm:p-6 bg-[#F8F9FC] text-[#111827] nexus-grid-bg">
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25 }}
        className="max-w-md w-full p-7 sm:p-8 rounded-3xl bg-white border border-[#E5E7EB] shadow-nexus-lg space-y-6"
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <NexusLogo size={26} />
            <h1 className="text-base font-bold tracking-tight text-[#111827] mt-3">NexusAI Admin Gate</h1>
            <p className="text-xs text-[#6B7280]">Server-verified RBAC administrator authentication</p>
          </div>
          <div className="flex items-center gap-2 self-start">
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
            <Link to="/app/chat" className="text-xs font-medium text-[#6B7280] hover:text-[#7C3AED]">
              {t('common.back', 'Back')}
            </Link>
          </div>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="adm-email" className="text-xs font-medium text-[#374151]">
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
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] focus:bg-white focus:border-[#7C3AED] text-sm text-[#111827] focus:outline-none transition"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="adm-pw" className="text-xs font-medium text-[#374151]">
              Administrator Password
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-[#6B7280] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                id="adm-pw"
                name="password"
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Confirm administrator password"
                className="w-full pl-10 pr-3.5 py-2.5 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] focus:bg-white focus:border-[#7C3AED] text-sm text-[#111827] focus:outline-none transition"
              />
            </div>
          </div>

          {requires2FA && (
            <div className="space-y-1.5">
              <label htmlFor="adm-totp" className="text-xs font-medium text-[#6D28D9] flex items-center gap-1.5">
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
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#F8F9FC] border border-[#DDD6FE] focus:bg-white text-sm tracking-[0.35em] text-center font-mono text-[#111827] focus:outline-none focus:border-[#7C3AED]"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full py-2.5 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white font-semibold text-sm shadow-nexus-xs disabled:opacity-60 transition"
          >
            {busy ? 'Verifying Credentials…' : requires2FA ? 'Verify 2FA & Enter Console' : 'Authenticate Admin Session'}
          </button>
        </form>

        <p className="text-[11px] text-[#6B7280] text-center leading-relaxed">
          Admin actions are recorded in the cryptographic audit ledger. Admin portal sessions expire automatically after 4 hours.
        </p>
      </motion.div>
    </div>
  );
}
