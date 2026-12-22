import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import './authAurora.css';
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  KeyRound,
  Mail,
  Mic,
  RefreshCw,
  ScanFace,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react';
import { AIOrb, NexusLogo } from '../components/Brand';
import FaceCamera, { preloadFaceLandmarker } from '../components/FaceCamera';
import { sample as recordVoiceSample } from '../voice';
import GoogleSignInButton from '../components/GoogleSignInButton';
import LanguageSelector from '../components/LanguageSelector';
import { markFreshLoginLocationPending } from '../components/LoginLocationDialog';
import { useAuth } from '../context/AuthContext';
import { getUiLanguageMode, setUiLanguagePreference } from '../i18n';
import { api, rootHttp, setCsrfToken } from '../services/api';
import {
  formatPasskeyError,
  loginWithPasskey,
  supportsWebAuthn,
} from '../services/passkey';

function passwordStrength(pw) {
  let score = 0;
  if (pw.length >= 8) score++;
  if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score++;
  if (/[0-9]/.test(pw)) score++;
  if (/[^A-Za-z0-9]/.test(pw)) score++;
  const labels = ['Too short', 'Weak', 'Fair', 'Good', 'Strong'];
  const colors = ['bg-rose-500', 'bg-rose-500', 'bg-amber-500', 'bg-cyan-500', 'bg-emerald-500'];
  return { score, label: labels[score], color: colors[score] };
}

export default function AuthPage() {
  const { t } = useTranslation();
  const [params, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user, setUser, refreshMe, triggerLoginSplash } = useAuth();
  const [uiLang, setUiLang] = useState(() => getUiLanguageMode());

  const [mode, setMode] = useState(params.get('mode') === 'register' ? 'register' : 'login'); // login | register | enroll_face | reset_req | reset_confirm
  const [pendingUser, setPendingUser] = useState(null);
  const [faceConsent, setFaceConsent] = useState(true);
  const [showLoginCam, setShowLoginCam] = useState(
    () =>
      params.get('mode') === 'face' ||
      (params.get('mode') !== 'register' &&
        typeof sessionStorage !== 'undefined' &&
        sessionStorage.getItem('nexus_just_logged_out') !== '1')
  );
  const [faceVerified, setFaceVerified] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [otpDigits, setOtpDigits] = useState(['', '', '', '', '', '']);
  const [otpMeta, setOtpMeta] = useState({ maskedEmail: '', provider: 'resend', deliveryMode: 'testing', purpose: 'register' });
  const [resendCooldown, setResendCooldown] = useState(0);
  const otpInputsRef = useRef([]);
  const autoVerifyLockRef = useRef('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [acceptTerms, setAcceptTerms] = useState(true);
  const [searchConsent, setSearchConsent] = useState(true);
  const [resetCode, setResetCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [voiceListening, setVoiceListening] = useState(false);
  const voiceAbortRef = useRef(null);
  const faceReqLockRef = useRef(false);
  const faceAbortRef = useRef(null);
  const [bioSupported] = useState(() => supportsWebAuthn());
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const id = setTimeout(() => setResendCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(id);
  }, [resendCooldown]);

  useEffect(() => {
    if (mode === 'verify_otp') {
      autoVerifyLockRef.current = '';
      setTimeout(() => otpInputsRef.current[0]?.focus(), 60);
    }
  }, [mode]);

  useEffect(() => {
    if (showLoginCam || mode === 'enroll_face') {
      preloadFaceLandmarker().catch(() => {});
    }
  }, [showLoginCam, mode]);

  useEffect(() => {
    if (user && mode !== 'enroll_face') navigate('/dashboard', { replace: true });
  }, [user, mode, navigate]);

  const finishSignInWithVoiceCheck = async (nextU, method) => {
    if (method) markFreshLoginLocationPending(method, nextU?.id);
    triggerLoginSplash();
    if (nextU) setUser(nextU);
    navigate('/dashboard', { replace: true });
  };

  useEffect(() => {
    const m = params.get('mode');
    if (m === 'face') {
      setMode('login');
      setShowLoginCam(true);
    } else if (m && ['login', 'register'].includes(m)) {
      setMode((prev) => (prev === 'enroll_face' ? prev : m));
      if (m === 'register') setShowLoginCam(false);
    }
  }, [params]);

  const switchMode = (nextMode) => {
    setShowLoginCam(false);
    setFaceVerified(false);
    setError('');
    setNotice('');
    setMode(nextMode);
    if (nextMode === 'login' || nextMode === 'register') {
      setSearchParams({ mode: nextMode }, { replace: true });
    }
  };

  const strength = useMemo(() => passwordStrength(password), [password]);

  const verifyOtpCode = async (code) => {
    if (!code || code.length !== 6 || busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const endpoint = otpMeta.purpose === 'login' ? 'auth/login-otp/verify/' : 'auth/verify/';
      const res = await api(endpoint, 'POST', { email, otp: code });
      if (res.csrf) setCsrfToken(res.csrf);
      sessionStorage.removeItem('nexus_just_logged_out');
      if (otpMeta.purpose === 'register' || !res.user?.face_enrolled) {
        setPendingUser(res.user);
        setFaceVerified(false);
        setMode('enroll_face');
        setNotice('Email verified! Complete the compulsory camera Face ID scan to activate your workspace.');
      } else {
        setNotice(res.message || 'Signed in! Opening your Nexus AI dashboard…');
        await finishSignInWithVoiceCheck(res.user, 'email_otp');
      }
    } catch (err) {
      setError(typeof err?.message === 'string' && err.message ? err.message : 'OTP verification failed.');
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (mode !== 'verify_otp') return;
    const joined = otpDigits.join('');
    if (joined.length === 6 && /^\d{6}$/.test(joined) && !busy && autoVerifyLockRef.current !== joined) {
      autoVerifyLockRef.current = joined;
      verifyOtpCode(joined);
    }
  }, [otpDigits, mode, busy]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (mode === 'verify_otp') {
      const joined = otpDigits.join('');
      if (joined.length !== 6) {
        setError('Enter all 6 digits of your verification code.');
        return;
      }
      await verifyOtpCode(joined);
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      if (mode === 'register') {
        if (password !== confirmPassword) throw new Error('Passwords do not match.');
        const res = await api('auth/register/', 'POST', {
          name,
          email,
          password,
          confirm_password: confirmPassword,
          accept_terms: acceptTerms,
          search_analytics_consent: searchConsent,
        });
        if (res.csrf) setCsrfToken(res.csrf);
        setOtpMeta({
          maskedEmail: res.masked_email || email,
          provider: res.provider || 'resend',
          deliveryMode: res.delivery_mode || 'testing',
          purpose: 'register',
        });
        setOtpDigits(['', '', '', '', '', '']);
        setResendCooldown(res.cooldown_seconds || 60);
        setMode('verify_otp');
        setNotice(res.message || `Enter the 6-digit verification code sent to ${res.masked_email || email}.`);
      } else if (mode === 'login') {
        const res = await api('auth/login/', 'POST', { email, password, remember_me: rememberMe });
        if (res.csrf) setCsrfToken(res.csrf);
        sessionStorage.removeItem('nexus_just_logged_out');
        markFreshLoginLocationPending('password', res.user?.id);
        triggerLoginSplash();
        setUser(res.user);
        navigate('/dashboard');
      } else if (mode === 'reset_req') {
        const res = await api('auth/password-reset/request/', 'POST', { email });
        setNotice(res.message);
        setMode('reset_confirm');
      } else if (mode === 'reset_confirm') {
        const res = await api('auth/password-reset/confirm/', 'POST', {
          email,
          code: resetCode,
          new_password: password,
        });
        setNotice(res.message);
        setPassword('');
        setMode('login');
      }
    } catch (err) {
      if (err?.data?.requires_otp) {
        setOtpMeta((prev) => ({ ...prev, maskedEmail: email, purpose: err.data.purpose || 'register' }));
        setOtpDigits(['', '', '', '', '', '']);
        setMode('verify_otp');
      }
      setError(typeof err?.message === 'string' && err.message ? err.message : 'Request failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleRequestLoginOtp = async () => {
    if (!email.trim()) {
      setError('Enter your email address first to receive a 6-digit sign-in OTP.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await api('auth/login-otp/request/', 'POST', { email: email.trim() });
      if (res.csrf) setCsrfToken(res.csrf);
      setOtpMeta({
        maskedEmail: res.masked_email || email,
        provider: res.provider || 'resend',
        deliveryMode: res.delivery_mode || 'testing',
        purpose: 'login',
      });
      setOtpDigits(['', '', '', '', '', '']);
      setResendCooldown(res.cooldown_seconds || 60);
      setMode('verify_otp');
      setNotice(res.message || 'Sign-in OTP sent to your email.');
    } catch (err) {
      setError(typeof err?.message === 'string' && err.message ? err.message : 'Could not send Email OTP.');
    } finally {
      setBusy(false);
    }
  };

  const handleResendOtp = async () => {
    if (resendCooldown > 0 || busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await api('auth/resend-otp/', 'POST', { email, purpose: otpMeta.purpose });
      setResendCooldown(res.cooldown_seconds || 60);
      autoVerifyLockRef.current = '';
      setOtpDigits(['', '', '', '', '', '']);
      if (res.delivery_mode) {
        setOtpMeta((prev) => ({
          ...prev,
          provider: res.provider || prev.provider,
          deliveryMode: res.delivery_mode,
        }));
      }
      setNotice(res.message || 'A new verification OTP has been sent.');
      setTimeout(() => otpInputsRef.current[0]?.focus(), 50);
    } catch (err) {
      setError(typeof err?.message === 'string' && err.message ? err.message : 'Could not resend OTP.');
    } finally {
      setBusy(false);
    }
  };

  const handleOtpDigitChange = (idx, raw) => {
    const cleaned = raw.replace(/\D/g, '');
    if (!cleaned) {
      const next = [...otpDigits];
      next[idx] = '';
      setOtpDigits(next);
      return;
    }
    if (cleaned.length > 1) {
      const next = [...otpDigits];
      cleaned.slice(0, 6).split('').forEach((ch, offset) => {
        if (idx + offset < 6) next[idx + offset] = ch;
      });
      setOtpDigits(next);
      const focusIdx = Math.min(5, idx + cleaned.length);
      otpInputsRef.current[focusIdx]?.focus();
      return;
    }
    const next = [...otpDigits];
    next[idx] = cleaned;
    setOtpDigits(next);
    if (idx < 5) {
      otpInputsRef.current[idx + 1]?.focus();
    }
  };

  const handleOtpPaste = (e) => {
    const pasted = (e.clipboardData?.getData('text') || '').replace(/\D/g, '').slice(0, 6);
    if (!pasted) return;
    e.preventDefault();
    const next = ['', '', '', '', '', ''];
    pasted.split('').forEach((ch, i) => {
      next[i] = ch;
    });
    setOtpDigits(next);
    otpInputsRef.current[Math.min(5, pasted.length - 1)]?.focus();
  };

  const handleOtpKeyDown = (idx, e) => {
    if (e.key === 'Backspace' && !otpDigits[idx] && idx > 0) {
      otpInputsRef.current[idx - 1]?.focus();
    }
  };

  const handleGoogleCredential = async (credential) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const res = await api('auth/google/', 'POST', {
        credential,
        accept_terms: acceptTerms,
        search_analytics_consent: searchConsent,
      });
      if (res.csrf) setCsrfToken(res.csrf);
      sessionStorage.removeItem('nexus_just_logged_out');
      if (res.requires_otp) {
        setEmail(res.email || '');
        setOtpMeta({
          maskedEmail: res.masked_email || res.email || '',
          provider: res.provider || 'resend',
          deliveryMode: res.delivery_mode || 'testing',
          purpose: res.purpose || 'register',
        });
        setOtpDigits(['', '', '', '', '', '']);
        setResendCooldown(res.cooldown_seconds || 60);
        setMode('verify_otp');
        setNotice(res.message || 'Google account verified! Enter the 6-digit OTP sent to your email.');
      } else if (!res.user?.face_enrolled) {
        setPendingUser(res.user);
        setFaceVerified(false);
        setMode('enroll_face');
        setNotice('Complete the compulsory camera Face ID scan to finish setup.');
      } else {
        await finishSignInWithVoiceCheck(res.user, 'google');
      }
    } catch (err) {
      setError(typeof err?.message === 'string' && err.message ? err.message : 'Google authentication failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleCameraEnroll = async (payload) => {
    setBusy(true);
    setError('');
    try {
      const body =
        typeof payload === 'string'
          ? { image: payload, consent: faceConsent, allow_login: true }
          : {
              frames: payload.frames,
              frame_timestamps: payload.frame_timestamps,
              image: payload.image,
              challenge: payload.challenge,
              client_liveness: payload.client_liveness,
              consent: faceConsent,
              allow_login: true,
            };
      const { data } = await rootHttp.post('/api/auth/face/enroll/', body);
      setFaceVerified(true);
      sessionStorage.removeItem('nexus_just_logged_out');
      markFreshLoginLocationPending('face_recognition', pendingUser?.id);
      setNotice(data.message || 'Multi-angle Face ID enrolled! Signing you in…');
      const verifiedUser = await refreshMe();
      setTimeout(() => {
        const nextU = verifiedUser || pendingUser;
        finishSignInWithVoiceCheck(nextU, 'face_recognition');
      }, 150);
      return true;
    } catch (err) {
      setError(typeof err?.message === 'string' && err.message ? err.message : 'Face enrollment failed.');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const handleCameraLogin = async (payload) => {
    if (faceReqLockRef.current) return false;
    faceReqLockRef.current = true;
    if (faceAbortRef.current) faceAbortRef.current.abort();
    const controller = new AbortController();
    faceAbortRef.current = controller;

    setBusy(true);
    setError('');
    try {
      const body =
        typeof payload === 'string'
          ? { email: email.trim(), image: payload }
          : {
              email: email.trim(),
              frames: payload.frames,
              frame_timestamps: payload.frame_timestamps,
              image: payload.image,
              challenge: payload.challenge,
              client_liveness: payload.client_liveness,
              perf: payload.perf,
            };
      const { data } = await rootHttp.post('/api/auth/face/login/', body, { signal: controller.signal });
      if (data?.requires_active_challenge && data?.active_challenge) {
        return {
          requires_active_challenge: true,
          active_challenge: data.active_challenge,
        };
      }
      if (!data?.success || !data?.user) {
        return false;
      }
      if (data?.csrf) setCsrfToken(data.csrf);
      setFaceVerified(true);
      sessionStorage.removeItem('nexus_just_logged_out');
      markFreshLoginLocationPending('face_recognition', data?.user?.id);
      setNotice(`Face ID verified (${data.liveness_verdict || data.engine || 'arcface'}). Opening workspace…`);
      const nextUser = data?.user || (await refreshMe());
      setTimeout(() => {
        setShowLoginCam(false);
        finishSignInWithVoiceCheck(nextUser, 'face_recognition');
      }, 150);
      return true;
    } catch (err) {
      if (err?.name !== 'CanceledError') {
        setError(typeof err?.message === 'string' && err.message ? err.message : 'Face verification failed.');
      }
      return false;
    } finally {
      faceReqLockRef.current = false;
      setBusy(false);
    }
  };

  const handleVoiceLogin = async () => {
    const cleanEmail = email.trim();
    if (!cleanEmail) {
      setError('Enter your registered email address first, then click Sign in with Voice ID.');
      return;
    }
    setBusy(true);
    setVoiceListening(true);
    setError('');
    setNotice('Requesting single-use spoken challenge…');
    const ctrl = new AbortController();
    voiceAbortRef.current = ctrl;
    try {
      const ch = await api('voice/challenge/', 'POST', { email: cleanEmail });
      setNotice(`Speak clearly (6s): "${ch.challenge_text}"`);
      const pcm = await recordVoiceSample(ctrl.signal);
      setNotice('Verifying your voice…');
      const data = await api('voice/login/', 'POST', {
        email: cleanEmail,
        challenge_id: ch.challenge_id,
        pcm,
      });
      if (!data?.verified || !data?.user) throw new Error('Voice verification failed.');
      markFreshLoginLocationPending('voice_challenge', data?.user?.id);
      const nextUser = await refreshMe();
      markFreshLoginLocationPending('voice_challenge', nextUser?.id || data?.user?.id);
      triggerLoginSplash();
      navigate('/dashboard');
    } catch (err) {
      setNotice('');
      if (err?.name !== 'AbortError') {
        setError(err?.message || 'Voice login failed. Try password, OTP, or Face ID.');
      }
    } finally {
      setVoiceListening(false);
      voiceAbortRef.current = null;
      setBusy(false);
    }
  };

  const handlePasskeyLogin = async () => {
    setBusy(true);
    setError('');
    try {
      const data = await loginWithPasskey({ email: email.trim(), useBrowserAutofill: false });
      if (!data?.user) throw new Error('Passkey verification failed.');
      markFreshLoginLocationPending('passkey', data?.user?.id);
      const nextUser = await refreshMe();
      markFreshLoginLocationPending('passkey', nextUser?.id || data?.user?.id);
      triggerLoginSplash();
      navigate('/dashboard');
    } catch (err) {
      setError(formatPasskeyError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="auth-aurora-shell grid lg:grid-cols-2">
      {/* Animated Aurora Backdrop & Grid */}
      <div className="auth-aurora-bg" aria-hidden="true">
        <div className="auth-aurora-orb auth-aurora-orb-1" />
        <div className="auth-aurora-orb auth-aurora-orb-2" />
        <div className="auth-aurora-orb auth-aurora-orb-3" />
      </div>
      <div className="auth-aurora-grid" aria-hidden="true" />

      {/* Left Animated Showcase Panel */}
      <div className="hidden lg:flex flex-col justify-between p-12 relative z-10 border-r border-white/10">
        <motion.div
          initial={{ opacity: 0, x: -12 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
        >
          <Link to="/" aria-label="NexusAI Home" className="inline-flex items-center">
            <NexusLogo size={32} />
          </Link>
        </motion.div>

        <div className="flex flex-col items-center text-center space-y-7 my-auto">
          <motion.div
            initial={{ opacity: 0, scale: 0.9 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
            className="auth-orbit-wrap"
          >
            <div className="auth-orbit-ring" />
            <div className="auth-orbit-ring-inner" />
            <motion.div
              animate={{ y: [0, -8, 0] }}
              transition={{ duration: 5, repeat: Infinity, ease: 'easeInOut' }}
            >
              <AIOrb size={200} />
            </motion.div>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55, delay: 0.1, ease: [0.16, 1, 0.3, 1] }}
            className="space-y-3 max-w-md"
          >
            <h1 className="text-4xl xl:text-5xl font-bold tracking-tight auth-gradient-title">
              Think beyond the ordinary.
            </h1>
            <p className="text-sm text-[#A5A6BA] leading-relaxed">
              Multi-model AI chat, live web grounding, 9-format Document Studio, biometric Face &amp; Voice ID, and real-time voice automation in one obsidian workspace.
            </p>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55, delay: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="flex flex-wrap justify-center gap-2.5 max-w-md pt-1"
          >
            {[
              { icon: ScanFace, label: 'Face ID Liveness' },
              { icon: Mic, label: 'Voice ID v2' },
              { icon: Zap, label: 'Live Grounding' },
              { icon: Sparkles, label: 'Document Studio' },
            ].map((item, i) => {
              const Icon = item.icon;
              return (
                <motion.div
                  key={item.label}
                  animate={{ y: [0, i % 2 === 0 ? -4 : 4, 0] }}
                  transition={{ duration: 4.5 + i * 0.6, repeat: Infinity, ease: 'easeInOut' }}
                  className="auth-feature-pill px-3 py-1.5 rounded-full text-[11px] font-medium text-[#E5E7EB] inline-flex items-center gap-1.5"
                >
                  <Icon className="w-3.5 h-3.5 text-[#42D9FF]" />
                  <span>{item.label}</span>
                </motion.div>
              );
            })}
          </motion.div>
        </div>

        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.35, duration: 0.5 }}
          className="flex items-center gap-2 text-xs text-[#9393A8]"
        >
          <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>Encrypted biometric templates, CSRF protection, and first-party device monitoring.</span>
        </motion.div>
      </div>

      {/* Right Glassmorphic Authentication Panel */}
      <div className="relative z-10 flex flex-col justify-center items-center p-5 sm:p-10">
        <motion.div
          initial={{ opacity: 0, y: 18, scale: 0.985 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
          className="w-full max-w-md space-y-5"
        >
          <div className="flex items-center justify-between gap-2">
            <Link to="/" className="text-xs font-medium text-[#9393A8] hover:text-[#42D9FF] inline-flex items-center gap-1 transition">
              <ArrowLeft className="w-3.5 h-3.5" /> {t('nav.home', 'Back to Home')}
            </Link>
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
              <div className="lg:hidden">
                <NexusLogo compact size={26} />
              </div>
            </div>
          </div>

          <motion.div
            key={mode}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
            className="auth-glass-card p-6 sm:p-8 rounded-3xl space-y-5"
          >
            {mode === 'enroll_face' ? (
              <div className="space-y-4">
                <div>
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[#7C3AED]">
                    Step 3 of 3 · Compulsory Camera Face Setup
                  </span>
                  <h2 className="text-2xl font-bold text-[#111827] mt-1">{t('auth.enrollFaceTitle', 'Enroll Your Face ID')}</h2>
                  <p className="text-xs text-[#6B7280] mt-1 leading-relaxed">
                    Camera face scan is required to finish registration and secure your NexusAI account for instant Face ID login.
                  </p>
                </div>

                <label className="flex items-start gap-2.5 text-xs text-[#374151] cursor-pointer p-3 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB]">
                  <input
                    type="checkbox"
                    checked={faceConsent}
                    onChange={(e) => setFaceConsent(e.target.checked)}
                    className="mt-0.5 accent-[#7C3AED]"
                  />
                  <span>
                    I consent to saving an encrypted facial embedding and reference face photo in NexusAI for Face ID login and account verification. You can view or delete your photo anytime in Settings.
                  </span>
                </label>

                {error && <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs">{error}</div>}
                {notice && (
                  <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    <span>{notice}</span>
                  </div>
                )}

                <FaceCamera
                  mode="enroll"
                  busy={busy}
                  consentChecked={faceConsent}
                  onCapture={handleCameraEnroll}
                  externalError={error}
                  successState={faceVerified}
                />
              </div>
            ) : (
              <>
                <div>
                  <h2 className="text-2xl font-bold tracking-tight text-[#111827]">
                    {mode === 'register' && t('auth.createAccount', 'Create your account')}
                    {mode === 'verify_otp' && (otpMeta.purpose === 'login' ? t('auth.enterLoginOtp', 'Enter sign-in OTP') : t('auth.verifyEmail', 'Verify your email'))}
                    {mode === 'login' && t('auth.welcomeBack', 'Welcome back')}
                    {mode === 'reset_req' && t('auth.resetPassword', 'Reset your password')}
                    {mode === 'reset_confirm' && t('auth.enterResetCode', 'Enter reset code')}
                  </h2>
                  <p className="text-xs text-[#6B7280] mt-1">
                    {mode === 'register'
                      ? t('auth.registerSubtitle', 'Register with Google or verify your email via 6-digit OTP.')
                      : mode === 'verify_otp'
                      ? t('auth.verifyOtpSubtitle', 'Enter the 6-digit code sent to {{target}}.', { target: otpMeta.maskedEmail || email })
                      : t('auth.loginSubtitle', 'Your intelligent workspace awaits.')}
                  </p>
                </div>

                {error && (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs space-y-2">
                    <div>{error}</div>
                    {error.includes('No enrolled face template') && (
                      <button
                        type="button"
                        onClick={() => switchMode('register')}
                        className="text-[#7C3AED] underline font-semibold"
                      >
                        Create a new account &amp; enroll your face →
                      </button>
                    )}
                  </div>
                )}
                {notice && (
                  <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    <span>{notice}</span>
                  </div>
                )}

                {mode === 'login' && (
                  <div className="space-y-3">
                    {showLoginCam ? (
                      <FaceCamera
                        mode="login"
                        busy={busy}
                        onCapture={handleCameraLogin}
                        onClose={() => setShowLoginCam(false)}
                        onFallbackAuth={() => {
                          setShowLoginCam(false);
                          setNotice('Use Email OTP or password below to sign in.');
                        }}
                        externalError={error}
                        successState={faceVerified}
                      />
                    ) : (
                      <div className="p-4 rounded-2xl bg-[#F8F9FC] border border-[#E5E7EB] space-y-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            setError('');
                            setFaceVerified(false);
                            sessionStorage.removeItem('nexus_just_logged_out');
                            setShowLoginCam(true);
                          }}
                          className="w-full py-2.5 px-3 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-sm font-semibold flex items-center justify-center gap-2 shadow-nexus-xs transition"
                        >
                          <Camera className="w-4 h-4" /> {t('auth.startFaceId', 'Start Hands-Free Face ID')}
                        </button>
                        <p className="text-[11px] text-[#6B7280] leading-relaxed">
                          {t('auth.faceNote', 'MediaPipe Face Mesh + InsightFace ArcFace with multi-frame liveness & anti-spoofing (password and passkey fallback always available).')}
                        </p>
                      </div>
                    )}
                  </div>
                )}

                {(mode === 'login' || mode === 'register') && (
                  <div className="space-y-3">
                    <GoogleSignInButton
                      mode={mode}
                      disabled={busy}
                      enableOneTap={mode === 'login'}
                      onCredential={handleGoogleCredential}
                      onError={(msg) => setError(msg)}
                    />
                    <div className="flex items-center gap-3 text-[11px] text-[#6B7280] font-medium">
                      <span className="h-px flex-1 bg-[#E5E7EB]" />
                      <span>{mode === 'register' ? t('auth.orRegisterOtp', 'OR REGISTER WITH EMAIL OTP') : t('auth.orSignInEmail', 'OR SIGN IN WITH EMAIL')}</span>
                      <span className="h-px flex-1 bg-[#E5E7EB]" />
                    </div>
                  </div>
                )}

                <form onSubmit={handleSubmit} className="space-y-4">
                  {mode === 'verify_otp' && (
                    <div className="space-y-4">
                      <div className="p-3.5 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] text-xs text-[#374151] space-y-2">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span className="inline-flex items-center gap-1.5 font-semibold text-[#111827]">
                            <Mail className="w-3.5 h-3.5 text-[#7C3AED]" />
                            {otpMeta.provider === 'console'
                              ? 'Local Dev Console Email'
                              : otpMeta.deliveryMode === 'production'
                              ? 'Production Verified Domain'
                              : 'Resend Restricted Testing Mode'}
                          </span>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase ${
                            otpMeta.deliveryMode === 'production'
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-amber-50 text-amber-800 border border-amber-200'
                          }`}>
                            {otpMeta.deliveryMode === 'production' ? 'Production' : 'Testing Mode'}
                          </span>
                        </div>
                        <p className="text-[#6B7280] leading-relaxed">
                          {otpMeta.provider === 'console'
                            ? `Dev console mode active: check your Django backend terminal for the 6-digit OTP for ${otpMeta.maskedEmail || email}.`
                            : `We emailed a 6-digit code to ${otpMeta.maskedEmail || email}. Paste or type all 6 digits to verify automatically (expires in 5 minutes).`}
                        </p>
                      </div>

                      <div className="flex items-center justify-between gap-2" onPaste={handleOtpPaste}>
                        {otpDigits.map((digit, idx) => (
                          <input
                            key={idx}
                            ref={(el) => { otpInputsRef.current[idx] = el; }}
                            type="text"
                            inputMode="numeric"
                            autoComplete={idx === 0 ? 'one-time-code' : 'off'}
                            maxLength={6}
                            value={digit}
                            onChange={(e) => handleOtpDigitChange(idx, e.target.value)}
                            onKeyDown={(e) => handleOtpKeyDown(idx, e)}
                            aria-label={`OTP digit ${idx + 1}`}
                            className="w-11 h-12 text-center text-lg font-bold rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] focus:bg-white focus:outline-none focus:border-[#7C3AED] text-[#111827] transition"
                          />
                        ))}
                      </div>

                      <div className="flex items-center justify-between text-xs">
                        <button
                          type="button"
                          disabled={busy || resendCooldown > 0}
                          onClick={handleResendOtp}
                          className="text-[#7C3AED] font-medium hover:underline disabled:opacity-50 inline-flex items-center gap-1"
                        >
                          <RefreshCw className="w-3 h-3" />
                          {resendCooldown > 0
                            ? t('auth.resendIn', 'Resend OTP in {{seconds}}s', { seconds: resendCooldown })
                            : t('auth.resendOtp', 'Resend OTP')}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            setMode(otpMeta.purpose === 'login' ? 'login' : 'register');
                            setError('');
                            setNotice('');
                          }}
                          className="text-[#6B7280] hover:text-[#111827] font-medium"
                        >
                          ← {t('common.back', 'Back')}
                        </button>
                      </div>
                    </div>
                  )}

                  {mode === 'register' && (
                    <label className="block space-y-1.5 text-xs font-medium text-[#374151]">
                      <span>{t('auth.fullName', 'Full name')}</span>
                      <input
                        required
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Alex Morgan"
                        className="w-full px-3.5 py-2.5 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] focus:bg-white focus:outline-none focus:border-[#7C3AED] text-sm text-[#111827] placeholder:text-[#9CA3AF] transition"
                      />
                    </label>
                  )}

                  {mode !== 'verify_otp' && (
                    <label className="block space-y-1.5 text-xs font-medium text-[#374151]">
                      <span>{t('auth.emailAddress', 'Email address')}</span>
                      <input
                        type="email"
                        name="email"
                        required
                        autoComplete="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder={t('auth.emailPlaceholder', 'Enter your email')}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] focus:bg-white focus:outline-none focus:border-[#7C3AED] text-sm text-[#111827] placeholder:text-[#9CA3AF] transition"
                      />
                    </label>
                  )}

                  {mode === 'reset_confirm' && (
                    <label className="block space-y-1.5 text-xs font-medium text-[#374151]">
                      <span>{t('auth.resetCode', '6-digit reset code')}</span>
                      <input
                        required
                        value={resetCode}
                        onChange={(e) => setResetCode(e.target.value)}
                        placeholder="123456"
                        className="w-full px-3.5 py-2.5 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] focus:bg-white focus:outline-none focus:border-[#7C3AED] text-sm text-[#111827] placeholder:text-[#9CA3AF] transition"
                      />
                    </label>
                  )}

                  {(mode === 'login' || mode === 'register' || mode === 'reset_confirm') && (
                    <label className="block space-y-1.5 text-xs font-medium text-[#374151]">
                      <span>{mode === 'reset_confirm' ? t('auth.newPassword', 'New password') : t('auth.password', 'Password')}</span>
                      <input
                        type="password"
                        required
                        minLength={mode === 'register' || mode === 'reset_confirm' ? 8 : undefined}
                        autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder={t('auth.passwordMinPlaceholder', 'Minimum 8 characters')}
                        className="w-full px-3.5 py-2.5 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] focus:bg-white focus:outline-none focus:border-[#7C3AED] text-sm text-[#111827] placeholder:text-[#9CA3AF] transition"
                      />
                      {(mode === 'register' || mode === 'reset_confirm') && password && (
                        <div className="pt-1 space-y-1">
                          <div className="h-1.5 rounded-full bg-[#E5E7EB] overflow-hidden">
                            <div
                              className={`h-full transition-all ${strength.color}`}
                              style={{ width: `${(strength.score / 4) * 100}%` }}
                            />
                          </div>
                          <div className="text-[11px] text-[#6B7280]">
                            {t('auth.strengthLabel', 'Strength')}: {strength.label}
                          </div>
                        </div>
                      )}
                    </label>
                  )}

                  {mode === 'register' && (
                    <>
                      <label className="block space-y-1.5 text-xs font-medium text-[#374151]">
                        <span>{t('auth.confirmPassword', 'Confirm password')}</span>
                        <input
                          type="password"
                          required
                          minLength={8}
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          placeholder={t('auth.reenterPassword', 'Re-enter password')}
                          className="w-full px-3.5 py-2.5 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] focus:bg-white focus:outline-none focus:border-[#7C3AED] text-sm text-[#111827] placeholder:text-[#9CA3AF] transition"
                        />
                      </label>
                      <label className="flex items-start gap-2 text-xs text-[#6B7280] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={acceptTerms}
                          onChange={(e) => setAcceptTerms(e.target.checked)}
                          className="mt-0.5 accent-[#7C3AED]"
                        />
                        <span>{t('auth.acceptTerms', 'I accept the NexusAI Terms of Service and Privacy Policy (including optional consent-based sign-in location protection).')}</span>
                      </label>
                      <label className="flex items-start gap-2 text-xs text-[#6B7280] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={searchConsent}
                          onChange={(e) => setSearchConsent(e.target.checked)}
                          className="mt-0.5 accent-[#7C3AED]"
                        />
                        <span>{t('auth.allowActivityConsent', 'Allow administrator activity & search/prompt history visibility (disclosed in Privacy Policy; changeable anytime in Settings).')}</span>
                      </label>
                    </>
                  )}

                  {mode === 'login' && (
                    <div className="flex items-center justify-between text-xs">
                      <label className="inline-flex items-center gap-2 text-[#6B7280] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={rememberMe}
                          onChange={(e) => setRememberMe(e.target.checked)}
                          className="accent-[#7C3AED]"
                        />
                        {t('auth.rememberMe', 'Remember me')}
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setMode('reset_req');
                          setError('');
                          setNotice('');
                        }}
                        className="text-[#7C3AED] font-medium hover:underline"
                      >
                        {t('auth.forgotPassword', 'Forgot password?')}
                      </button>
                    </div>
                  )}

                  <motion.button
                    whileTap={{ scale: 0.99 }}
                    type="submit"
                    disabled={busy}
                    className="w-full py-2.5 rounded-xl font-semibold text-sm bg-[#7C3AED] hover:bg-[#6D28D9] text-white shadow-nexus-xs disabled:opacity-50 transition"
                  >
                    {busy
                      ? t('common.pleaseWait', 'Please wait…')
                      : mode === 'register'
                      ? t('auth.sendOtpContinue', 'Send Email OTP & Continue')
                      : mode === 'verify_otp'
                      ? t('auth.verifyCodeBtn', 'Verify 6-Digit Code')
                      : mode === 'reset_req'
                      ? t('auth.sendResetBtn', 'Send reset code')
                      : mode === 'reset_confirm'
                      ? t('auth.updatePasswordBtn', 'Update password')
                      : t('auth.signInBtn', 'Sign in')}
                  </motion.button>
                </form>

                {mode === 'login' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleRequestLoginOtp}
                    className="w-full py-2.5 px-3 rounded-xl bg-white border border-[#E5E7EB] hover:border-[#D1D5DB] hover:bg-[#F8F9FC] text-xs font-medium text-[#111827] flex items-center justify-center gap-2 transition"
                  >
                    <Mail className="w-3.5 h-3.5 text-[#7C3AED]" /> {t('auth.signInWithOtp', 'Sign in with Email OTP (Passwordless)')}
                  </button>
                )}

                {mode === 'login' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleVoiceLogin}
                    className={`w-full py-2.5 px-3 rounded-xl border text-xs font-medium flex items-center justify-center gap-2 transition ${
                      voiceListening
                        ? 'bg-[#7C3AED]/15 border-[#7C3AED] text-[#6D28D9]'
                        : 'bg-white border-[#E5E7EB] hover:border-[#D1D5DB] hover:bg-[#F8F9FC] text-[#111827]'
                    }`}
                  >
                    <Mic className={`w-3.5 h-3.5 text-[#7C3AED] ${voiceListening ? 'animate-pulse' : ''}`} />
                    {voiceListening ? 'Listening… speak for 6 seconds' : 'Sign in with Voice ID'}
                  </button>
                )}

                {mode === 'login' && bioSupported && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handlePasskeyLogin}
                    className="w-full py-2.5 px-3 rounded-xl bg-white border border-[#E5E7EB] hover:border-[#D1D5DB] hover:bg-[#F8F9FC] text-xs font-medium text-[#374151] flex items-center justify-center gap-2 transition"
                  >
                    <ScanFace className="w-3.5 h-3.5 text-[#7C3AED]" /> {t('auth.usePasskey', 'Use Device Passkey (if enabled)')}
                  </button>
                )}

                <div className="flex flex-wrap items-center justify-center gap-3 text-xs text-[#6B7280] pt-3 border-t border-[#E5E7EB]">
                  {mode === 'login' ? (
                    <button
                      type="button"
                      onClick={() => switchMode('register')}
                      className="text-[#7C3AED] font-medium hover:underline"
                    >
                      {t('auth.newToNexus', 'New to NexusAI? Create an account')}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => switchMode('login')}
                      className="text-[#7C3AED] font-medium hover:underline inline-flex items-center gap-1"
                    >
                      <KeyRound className="w-3 h-3" /> {t('auth.alreadyHaveAccount', 'Already have an account? Sign in')}
                    </button>
                  )}
                </div>
              </>
            )}
          </motion.div>
        </motion.div>
      </div>
    </div>
  );
}
