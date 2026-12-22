import {useAgentPage,field,choice,toggle,button,text} from '../features/voice-agent/registry';
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Camera, Check, Download, Edit3, KeyRound, Laptop, MapPin, Monitor, Palette, ScanFace, Settings, Shield, Sliders, Smartphone, Tablet, Trash2, User } from 'lucide-react';
import BrowserControlSettings from '../components/BrowserControlSettings';
import FaceCamera from '../components/FaceCamera';
import VoiceSecuritySettings from '../components/VoiceSecuritySettings';
import LanguageSelector from '../components/LanguageSelector';
import ProtectedImage from '../components/ProtectedImage';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { getUiLanguageMode, setUiLanguagePreference } from '../i18n';
import { api, rootHttp, setCsrfToken } from '../services/api';
import { deletePasskey, formatPasskeyError, listPasskeys, registerPasskey, renamePasskey } from '../services/passkey';

const TABS = [
  { id: 'general', labelKey: 'settings.tabs.general', defaultLabel: 'General', icon: User },
  { id: 'appearance', labelKey: 'settings.tabs.appearance', defaultLabel: 'Appearance', icon: Palette },
  { id: 'ai', labelKey: 'settings.tabs.ai', defaultLabel: 'AI Preferences', icon: Sliders },
  { id: 'security', labelKey: 'settings.tabs.security', defaultLabel: 'Security', icon: Shield },
  { id: 'privacy', labelKey: 'settings.tabs.privacy', defaultLabel: 'Data & Privacy', icon: Settings },
];

import {useVoiceAssistant} from '../VoiceAssistant';
export default function SettingsPage({ onConversationsRefresh }) {
  const {controls}=useVoiceAssistant();
  const { t } = useTranslation();
  const { user, setUser, refreshProfile } = useAuth();
  const { theme, setTheme, fontSize, setFontSize, reducedMotion, setReducedMotion } = useTheme();
  const [tab, setTab] = useState('general');
  const [name, setName] = useState(user?.name || '');
  const [prefs, setPrefs] = useState(user?.preferences || {});
  const [uiLang, setUiLang] = useState(() => getUiLanguageMode());
  const [passkeys, setPasskeys] = useState([]);
  const [faceStatus, setFaceStatus] = useState({ enrolled: false, allow_login: false });
  const [facePhotoVer, setFacePhotoVer] = useState(0);
  const [showFaceCam, setShowFaceCam] = useState(false);
  const [faceConsent, setFaceConsent] = useState(true);
  const [sessions, setSessions] = useState([]);
  const [devices, setDevices] = useState([]);
  const [recentLogins, setRecentLogins] = useState([]);
  const [pkPassword, setPkPassword] = useState('');
  const [deviceName, setDeviceName] = useState('My Laptop Passkey');
  const [editingPkId, setEditingPkId] = useState(null);
  const [editingPkName, setEditingPkName] = useState('');
  const [pwForm, setPwForm] = useState({ current_password: '', new_password: '' });
  const [deletePw, setDeletePw] = useState('');
  const [analyticsConsent, setAnalyticsConsent] = useState(user?.analytics_consent ?? true);
  const [searchConsent, setSearchConsent] = useState(user?.search_analytics_consent ?? false);
  const [sharedSupport, setSharedSupport] = useState(user?.shared_support_access ?? false);
  const [locationConsent, setLocationConsent] = useState(user?.location_consent_status || 'unset');
  const [retainPreciseCoords, setRetainPreciseCoords] = useState(Boolean(user?.retain_precise_coordinates));
  const [locationHistory, setLocationHistory] = useState([]);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const loadSecurity = async () => {
    const [pks, sess, devRes, face] = await Promise.all([
      listPasskeys(),
      api('auth/sessions/'),
      api('auth/devices/').catch(() => ({ devices: [], recent_logins: [] })),
      rootHttp.get('/api/auth/face/status/').then((r) => r.data),
    ]);
    setPasskeys(pks);
    setSessions(sess);
    setDevices(devRes?.devices || []);
    setRecentLogins(devRes?.recent_logins || []);
    setFaceStatus(face);
  };

  useEffect(() => {
    if (user) {
      setName(user.name || '');
      setPrefs(user.preferences || {});
      setAnalyticsConsent(user.analytics_consent ?? true);
      setSearchConsent(user.search_analytics_consent ?? false);
      setSharedSupport(user.shared_support_access ?? false);
      setLocationConsent(user.location_consent_status || 'unset');
      setRetainPreciseCoords(Boolean(user.retain_precise_coordinates));
    }
  }, [user]);

  useEffect(() => {
    if (tab === 'privacy') {
      api('auth/location/')
        .then((res) => {
          setLocationHistory(res?.locations || []);
          if (res?.location_consent_status) setLocationConsent(res.location_consent_status);
          if (typeof res?.retain_precise_coordinates === 'boolean') setRetainPreciseCoords(res.retain_precise_coordinates);
        })
        .catch(() => {});
    }
  }, [tab]);

  useEffect(() => {
    if (tab === 'security') {
      loadSecurity().catch((e) => setError(e.message));
    }
  }, [tab]);

  const saveProfile = async (e) => {
    e?.preventDefault();
    setError('');
    setNotice('');
    try {
      const updated = await api('auth/profile/', 'PATCH', {
        name,
        preferences: { ...prefs, theme, font_size: fontSize, reduced_motion: reducedMotion },
      });
      setUser(updated);
      setNotice(t('settings.savedNotice', 'Preferences saved.'));
      return Boolean(updated?.id);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleEnrollPasskey = async (e) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const res = await registerPasskey({ deviceName, password: pkPassword });
      setPkPassword('');
      setNotice(res.message || 'Biometric passkey registered.');
      await loadSecurity();
    } catch (err) {
      setError(formatPasskeyError(err));
    }
  };

  const handleRenamePasskey = async (id) => {
    setError('');
    setNotice('');
    try {
      await renamePasskey(id, editingPkName, pkPassword);
      setEditingPkId(null);
      setNotice('Passkey renamed.');
      await loadSecurity();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleDeletePasskey = async (id) => {
    setError('');
    setNotice('');
    try {
      await deletePasskey(id, pkPassword);
      setPasskeys((prev) => prev.filter((k) => k.id !== id));
      setNotice('Passkey removed.');
    } catch (err) {
      setError(err.message);
    }
  };

  const handleEnrollFaceCam = async (payload) => {
    setError('');
    setNotice('');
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
      if (pkPassword) body.password = pkPassword;
      const { data } = await rootHttp.post('/api/auth/face/enroll/', body);
      setTimeout(() => setShowFaceCam(false), 600);
      setNotice(data.message);
      setFacePhotoVer((v) => v + 1);
      await loadSecurity();
      return true;
    } catch (err) {
      setError(err.message);
      return false;
    }
  };

  const handleDeleteFaceTemplate = async () => {
    setError('');
    setNotice('');
    try {
      await rootHttp.delete('/api/auth/face/status/', {
        data: pkPassword ? { password: pkPassword } : {},
      });
      setNotice('Encrypted face template deleted.');
      await loadSecurity();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleChangePassword = async (e) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const res = await api('auth/change-password/', 'POST', pwForm);
      if (res.csrf) setCsrfToken(res.csrf);
      setPwForm({ current_password: '', new_password: '' });
      setNotice(res.message);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleLogoutOthers = async () => {
    try {
      const res = await api('auth/sessions/logout-others/', 'POST', {});
      setNotice(res.message);
      await loadSecurity();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleRevokeSession = async (sessionId) => {
    setError('');
    setNotice('');
    try {
      const res = await api(`auth/sessions/${sessionId}/revoke/`, 'POST', {});
      setNotice(res.message || 'Session revoked.');
      await loadSecurity();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleRemoveDevice = async (devicePk) => {
    setError('');
    setNotice('');
    try {
      const res = await api(`auth/devices/${devicePk}/`, 'DELETE');
      setNotice(res.message || 'Device removed.');
      await loadSecurity();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleExport = async () => {
    try {
      const data = await api('conversations/export/');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'nexus-ai-export.json';
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleClearHistory = async () => {
    if (!window.confirm('Delete all your conversations permanently?')) return;
    try {
      await api('conversations/', 'DELETE');
      await onConversationsRefresh?.();
      setNotice('Chat history cleared.');
    } catch (err) {
      setError(err.message);
    }
  };

  const handleDeleteAccount = async (e) => {
    e.preventDefault();
    if (!window.confirm('Permanently delete your Nexus AI account and all data?')) return;
    try {
      await api('auth/delete-account/', 'POST', { password: deletePw });
      setUser(null);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleToggleConsentFlag = async (field, currentVal, setter, onMsg, offMsg) => {
    const next = !currentVal;
    setError('');
    setNotice('');
    try {
      const updated = await api('auth/profile/', 'PATCH', { [field]: next });
      setUser(updated);
      setter(Boolean(updated[field] ?? next));
      setNotice(next ? onMsg : offMsg);
    } catch (err) {
      setError(err.message);
    }
  };

  const handleClearActivity = async () => {
    if (!window.confirm('Clear your non-essential navigation and UI activity history?')) return;
    setError('');
    setNotice('');
    try {
      const res = await api('privacy/activity/', 'DELETE');
      setNotice(res.message || 'Activity history cleared.');
    } catch (err) {
      setError(err.message);
    }
  };

  const handleToggleLocationConsent = async () => {
    const nextStatus = locationConsent === 'granted' ? 'withdrawn' : 'granted';
    setError('');
    setNotice('');
    try {
      const updated = await api('auth/profile/', 'PATCH', {
        location_consent_status: nextStatus,
        ...(nextStatus === 'withdrawn' ? { retain_precise_coordinates: false } : {}),
      });
      setUser(updated);
      setLocationConsent(updated.location_consent_status || nextStatus);
      setRetainPreciseCoords(Boolean(updated.retain_precise_coordinates));
      setNotice(
        nextStatus === 'granted'
          ? 'Login location sharing enabled (approximate city-level by default on sign-in).'
          : 'Login location sharing withdrawn.'
      );
    } catch (err) {
      setError(err.message);
    }
  };

  const handleDeleteLocations = async () => {
    if (!window.confirm('Withdraw location sharing consent and permanently delete all stored login location records?')) return;
    setError('');
    setNotice('');
    try {
      const res = await api('auth/location/', 'DELETE');
      setLocationHistory([]);
      setLocationConsent('withdrawn');
      setRetainPreciseCoords(false);
      setUser((prev) => (prev ? { ...prev, location_consent_status: 'withdrawn', retain_precise_coordinates: false } : prev));
      setNotice(res.message || 'Stored login locations deleted.');
    } catch (err) {
      setError(err.message);
    }
  };

  useAgentPage('settings',{fields:{tab:choice(tab,setTab,['general','appearance','ai','security','privacy']),
    fontSize:choice(fontSize,setFontSize,['sm','md','lg']),reducedMotion:toggle(reducedMotion,setReducedMotion),
    creativity:field(prefs.creativity,v=>setPrefs(p=>({...p,creativity:v})),choice(0,null,Array.from({length:13},(_,i)=>i/10)).schema)},
    actions:{save:button('Settings saved',()=>saveProfile(),{confirm:true}),
      dark:button('Dark mode is active',()=>document.documentElement.classList.contains('dark'))}
  });

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-white text-[#111827]">
      <div className="max-w-5xl mx-auto space-y-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#111827]">{t('settings.title', 'Profile & Settings')}</h1>
          <button type="button" className="text-sm text-indigo-500" onClick={()=>controls.current?.settings()}>Voice settings and active window</button>
          <p className="text-xs text-[#6B7280] mt-1">{t('settings.subtitle', 'Manage account preferences, display accessibility, WebAuthn passkeys, active sessions, and privacy.')}</p>
        </div>

        <div className="flex flex-wrap gap-2">
          {TABS.map((tb) => {
            const Icon = tb.icon;
            return (
              <button
                key={tb.id}
                type="button"
                onClick={() => {
                  setTab(tb.id);
                  setError('');
                  setNotice('');
                }}
                className={`px-3.5 py-2 rounded-xl text-xs font-medium inline-flex items-center gap-2 border transition ${
                  tab === tb.id
                    ? 'bg-[#F5F3FF] border-[#7C3AED] text-[#6D28D9] font-semibold'
                    : 'bg-white border-[#E5E7EB] text-[#374151] hover:bg-[#F8F9FC]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" /> {t(tb.labelKey, tb.defaultLabel)}
              </button>
            );
          })}
        </div>

        {error && <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs">{error}</div>}
        {notice && <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs">{notice}</div>}

        {tab === 'general' && (
          <form onSubmit={saveProfile} className="p-6 rounded-2xl bg-white border border-[#E5E7EB] shadow-nexus-xs space-y-4">
            <h2 className="font-semibold text-base text-[#111827]">{t('settings.generalTitle', 'General Profile')}</h2>
            <div className="grid sm:grid-cols-2 gap-4 text-xs">
              <label className="space-y-1.5 font-medium text-[#374151]">
                <span>{t('settings.fullName', 'Full name')}</span>
                <input value={name} onChange={(e) => setName(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] focus:bg-white focus:border-[#7C3AED] focus:outline-none text-sm text-[#111827]" />
              </label>
              <label className="space-y-1.5 font-medium text-[#374151]">
                <span>{t('settings.emailAddress', 'Email address')}</span>
                <input disabled value={user?.email || ''} className="w-full px-3 py-2 rounded-xl bg-[#F3F4F6] border border-[#E5E7EB] text-sm text-[#6B7280]" />
              </label>
              <label className="space-y-1.5 font-medium text-[#374151]">
                <span>{t('settings.avatarUrl', 'Avatar URL')}</span>
                <input
                  value={prefs.avatar_url || ''}
                  onChange={(e) => setPrefs({ ...prefs, avatar_url: e.target.value })}
                  placeholder="https://..."
                  className="w-full px-3 py-2 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] focus:bg-white focus:border-[#7C3AED] focus:outline-none text-sm text-[#111827]"
                />
              </label>
              <div className="space-y-1.5 font-medium text-[#374151]">
                <span>{t('settings.interfaceLanguage', 'Website Interface Language')}</span>
                <LanguageSelector
                  variant="ui"
                  includeAuto={true}
                  value={uiLang}
                  onChange={(code) => {
                    setUiLang(code);
                    setUiLanguagePreference(code);
                  }}
                  label={t('language.uiLanguageLabel', 'Website interface language')}
                />
              </div>
              <div className="space-y-1.5 font-medium text-[#374151]">
                <span>{t('settings.preferredLanguage', 'Default AI Fallback Language')}</span>
                <LanguageSelector
                  variant="ai"
                  includeAuto={false}
                  value={prefs.language || 'en'}
                  onChange={(code) => setPrefs({ ...prefs, language: code })}
                  label={t('language.aiLanguageLabel', 'Preferred AI language')}
                />
              </div>
              <label className="space-y-1.5 font-medium text-[#374151]">
                <span>{t('settings.timezone', 'Time zone')}</span>
                <input
                  value={prefs.timezone || 'UTC'}
                  onChange={(e) => setPrefs({ ...prefs, timezone: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] focus:bg-white focus:border-[#7C3AED] focus:outline-none text-sm text-[#111827]"
                />
              </label>
            </div>
            <button type="submit" className="px-4 py-2 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs font-semibold transition">
              {t('settings.saveGeneral', 'Save General Settings')}
            </button>
          </form>
        )}

        {tab === 'appearance' && (
          <form onSubmit={saveProfile} className="p-6 rounded-2xl bg-white border border-[#E5E7EB] shadow-nexus-xs space-y-4">
            <div>
              <h2 className="font-semibold text-base text-[#111827]">{t('settings.appearanceTitle', 'Display & Accessibility')}</h2>
              <p className="text-xs text-[#6B7280] mt-0.5">
                NexusAI uses an exclusively white, high-contrast editorial interface for maximum legibility.
              </p>
            </div>
            <div className="grid sm:grid-cols-2 gap-4 text-xs">
              <label className="space-y-1.5 font-medium text-[#374151]">
                <span>Font size</span>
                <select value={fontSize} onChange={(e) => setFontSize(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] text-sm text-[#111827]">
                  <option value="sm">Compact</option>
                  <option value="md">Standard</option>
                  <option value="lg">Large</option>
                </select>
              </label>
            </div>
            <label className="flex items-center gap-2 text-xs text-[#374151] cursor-pointer">
              <input
                type="checkbox"
                checked={reducedMotion}
                onChange={(e) => setReducedMotion(e.target.checked)}
                className="accent-[#7C3AED]"
              />
              <span>Reduce motion and minimize interface transitions</span>
            </label>
            <button type="submit" className="px-4 py-2 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs font-semibold transition">
              Save Accessibility Preferences
            </button>
          </form>
        )}

        {tab === 'ai' && (
          <form onSubmit={saveProfile} className="p-6 rounded-2xl bg-white border border-[#E5E7EB] shadow-nexus-xs space-y-4">
            <h2 className="font-semibold text-base text-[#111827]">AI Preferences</h2>
            <div className="grid sm:grid-cols-2 gap-4 text-xs">
              <label className="space-y-1.5 font-medium text-[#374151]">
                <span>Response length</span>
                <select
                  value={prefs.response_length || 'balanced'}
                  onChange={(e) => setPrefs({ ...prefs, response_length: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] text-sm text-[#111827]"
                >
                  <option value="concise">Concise</option>
                  <option value="balanced">Balanced</option>
                  <option value="detailed">Detailed</option>
                </select>
              </label>
              <label className="space-y-1.5 font-medium text-[#374151]">
                <span>Creativity (Temperature: {prefs.creativity ?? 0.7})</span>
                <input
                  type="range"
                  min="0"
                  max="1.2"
                  step="0.1"
                  data-agent-field="settings.creativity" value={prefs.creativity ?? 0.7}
                  onChange={(e) => setPrefs({ ...prefs, creativity: parseFloat(e.target.value) })}
                  className="w-full accent-[#7C3AED]"
                />
              </label>
            </div>
            <label className="block space-y-1.5 text-xs font-medium text-[#374151]">
              <span>Custom instructions</span>
              <textarea
                rows={4}
                value={prefs.custom_instructions || ''}
                onChange={(e) => setPrefs({ ...prefs, custom_instructions: e.target.value })}
                placeholder="Tell NexusAI how you prefer responses structured…"
                className="w-full p-3 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] focus:bg-white focus:border-[#7C3AED] focus:outline-none text-sm text-[#111827]"
              />
            </label>
            <button type="submit" className="px-4 py-2 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs font-semibold transition">
              Save AI Preferences
            </button>
          </form>
        )}

        {tab === 'security' && (
          <div className="space-y-6">
            <div className="p-6 rounded-2xl bg-white border border-[#E5E7EB] shadow-nexus-xs space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-semibold text-base flex items-center gap-2 text-[#111827]">
                  <Camera className="w-5 h-5 text-[#7C3AED]" /> Hands-Free Face ID ({faceStatus.active_engine || 'insightface'})
                </h2>
                <span className={`text-[11px] font-medium px-2.5 py-0.5 rounded-full border ${faceStatus.enrolled ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-[#F3F4F6] border-[#E5E7EB] text-[#6B7280]'}`}>
                  {faceStatus.enrolled ? `Enrolled (${faceStatus.sample_count || 1} samples · ${faceStatus.engine || 'arcface'})` : 'Not Enrolled'}
                </span>
              </div>
              <p className="text-xs text-[#6B7280]">
                Automatically captures multi-angle samples with MediaPipe + InsightFace ArcFace/DeepFace and stores Fernet-encrypted facial embeddings plus your encrypted reference face photo in the database.
              </p>
              {faceStatus.enrolled && (
                <div className="flex items-center gap-4 p-3 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB]">
                  {faceStatus.has_photo && faceStatus.photo_url ? (
                    <ProtectedImage
                      src={faceStatus.photo_url}
                      alt="Your enrolled face photo"
                      refreshKey={facePhotoVer}
                      className="w-16 h-16 rounded-xl object-cover border border-[#DDD6FE] shrink-0"
                      fallback={
                        <div className="w-16 h-16 rounded-xl bg-white border border-[#E5E7EB] flex items-center justify-center shrink-0">
                          <ScanFace className="w-6 h-6 text-[#7C3AED]" />
                        </div>
                      }
                    />
                  ) : (
                    <div className="w-16 h-16 rounded-xl bg-white border border-[#E5E7EB] flex items-center justify-center shrink-0">
                      <ScanFace className="w-6 h-6 text-[#7C3AED]" />
                    </div>
                  )}
                  <div className="min-w-0 text-xs space-y-1">
                    <div className="font-semibold text-[#111827]">
                      {faceStatus.has_photo ? 'Encrypted Reference Photo Saved' : 'Face Template Enrolled (No Photo Saved Yet)'}
                    </div>
                    <p className="text-[#6B7280] text-[11px]">
                      {faceStatus.has_photo
                        ? 'Your enrolled reference photo is Fernet-encrypted in the database and visible only to you and verified administrators. Delete your Face Template below to erase both embedding and photo.'
                        : 'Click "Re-enroll Face with Camera" below to save an encrypted reference photo alongside your facial template.'}
                    </p>
                  </div>
                </div>
              )}
              <label className="flex items-start gap-2 text-xs text-[#6B7280] cursor-pointer">
                <input
                  type="checkbox"
                  checked={faceConsent}
                  onChange={(e) => setFaceConsent(e.target.checked)}
                  className="mt-0.5 accent-[#7C3AED]"
                />
                <span>I consent to storing an encrypted facial template and enrolled reference photo for Face ID login and account verification.</span>
              </label>

              {showFaceCam ? (
                <FaceCamera
                  mode="enroll"
                  consentChecked={faceConsent}
                  onCapture={handleEnrollFaceCam}
                  onClose={() => setShowFaceCam(false)}
                  externalError={error}
                />
              ) : (
                <div className="flex flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={() => setShowFaceCam(true)}
                    className="px-4 py-2 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs font-semibold inline-flex items-center gap-2 transition"
                  >
                    <Camera className="w-4 h-4" /> {faceStatus.enrolled ? 'Re-enroll Face with Camera' : 'Open Camera to Enroll Face'}
                  </button>
                  {faceStatus.enrolled && (
                    <button
                      type="button"
                      onClick={handleDeleteFaceTemplate}
                      className="px-4 py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold inline-flex items-center gap-2 transition"
                    >
                      <Trash2 className="w-4 h-4" /> Remove Face Template
                    </button>
                  )}
                </div>
              )}
            </div>

            <VoiceSecuritySettings
              onNotice={(msg) => setNotice(msg)}
              onError={(msg) => setError(msg)}
            />

            <form onSubmit={handleEnrollPasskey} className="p-6 rounded-2xl bg-white border border-[#E5E7EB] shadow-nexus-xs space-y-4">
              <h2 className="font-semibold text-base flex items-center gap-2 text-[#111827]">
                <ScanFace className="w-5 h-5 text-[#7C3AED]" /> Biometric Passkeys (WebAuthn / FIDO2)
              </h2>
              <p className="text-xs text-[#6B7280]">
                Your device chooses the verification method (Windows Hello, Face ID, Touch ID, fingerprint, or PIN). Raw biometrics never leave your device.
              </p>
              <div className="grid sm:grid-cols-2 gap-3 text-xs">
                <input
                  value={deviceName}
                  onChange={(e) => setDeviceName(e.target.value)}
                  placeholder="Device label (e.g. Work Laptop)"
                  className="px-3 py-2 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] focus:bg-white focus:border-[#7C3AED] focus:outline-none text-sm text-[#111827]"
                />
                <input
                  type="password"
                  value={pkPassword}
                  onChange={(e) => setPkPassword(e.target.value)}
                  placeholder="Password (required if session >10m old)"
                  className="px-3 py-2 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] focus:bg-white focus:border-[#7C3AED] focus:outline-none text-sm text-[#111827]"
                />
              </div>
              <button type="submit" className="px-4 py-2 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs font-semibold inline-flex items-center gap-2 transition">
                <ScanFace className="w-4 h-4" /> Register Biometric Passkey
              </button>

              <div className="pt-3 border-t border-[#E5E7EB] space-y-2">
                <div className="text-xs font-semibold text-[#111827]">Registered Devices ({passkeys.length})</div>
                {passkeys.length === 0 ? (
                  <p className="text-xs text-[#6B7280]">No biometric passkeys registered yet.</p>
                ) : (
                  passkeys.map((k) => (
                    <div key={k.id} className="p-3 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] flex items-center justify-between gap-2 text-xs">
                      {editingPkId === k.id ? (
                        <div className="flex-1 flex items-center gap-2">
                          <input
                            value={editingPkName}
                            onChange={(e) => setEditingPkName(e.target.value)}
                            className="flex-1 px-2.5 py-1 rounded-lg bg-white border border-[#7C3AED] text-xs text-[#111827]"
                          />
                          <button type="button" onClick={() => handleRenamePasskey(k.id)} className="text-emerald-700 font-medium inline-flex items-center gap-1">
                            <Check className="w-3.5 h-3.5" /> Save
                          </button>
                          <button type="button" onClick={() => setEditingPkId(null)} className="text-[#6B7280]">Cancel</button>
                        </div>
                      ) : (
                        <>
                          <div>
                            <div className="font-medium text-[#111827] flex items-center gap-2">
                              <Laptop className="w-3.5 h-3.5 text-[#7C3AED]" />
                              <span>{k.device_name}</span>
                              {k.backed_up && (
                                <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#F5F3FF] text-[#6D28D9] border border-[#DDD6FE]">Synced</span>
                              )}
                            </div>
                            <div className="text-[11px] text-[#6B7280]">
                              Registered {new Date(k.created_at).toLocaleDateString()}
                              {k.last_used_at ? ` · Last used ${new Date(k.last_used_at).toLocaleDateString()}` : ''}
                            </div>
                          </div>
                          <div className="flex items-center gap-3">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingPkId(k.id);
                                setEditingPkName(k.device_name);
                              }}
                              className="text-[#7C3AED] font-medium hover:underline inline-flex items-center gap-1"
                            >
                              <Edit3 className="w-3.5 h-3.5" /> Rename
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeletePasskey(k.id)}
                              className="text-rose-600 font-medium hover:underline inline-flex items-center gap-1"
                            >
                              <Trash2 className="w-3.5 h-3.5" /> Remove
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  ))
                )}
              </div>
            </form>

            <form onSubmit={handleChangePassword} className="p-6 rounded-2xl bg-white border border-[#E5E7EB] shadow-nexus-xs space-y-3">
              <h2 className="font-semibold text-base flex items-center gap-2 text-[#111827]">
                <KeyRound className="w-4 h-4 text-[#7C3AED]" /> Change Password
              </h2>
              <div className="grid sm:grid-cols-2 gap-3">
                <input
                  type="password"
                  required
                  placeholder="Current password"
                  value={pwForm.current_password}
                  onChange={(e) => setPwForm({ ...pwForm, current_password: e.target.value })}
                  className="px-3 py-2 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] focus:bg-white focus:border-[#7C3AED] focus:outline-none text-sm text-[#111827]"
                />
                <input
                  type="password"
                  required
                  placeholder="New password (min 10 chars)"
                  value={pwForm.new_password}
                  onChange={(e) => setPwForm({ ...pwForm, new_password: e.target.value })}
                  className="px-3 py-2 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] focus:bg-white focus:border-[#7C3AED] focus:outline-none text-sm text-[#111827]"
                />
              </div>
              <button type="submit" className="px-4 py-2 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs font-semibold transition">
                Update Password
              </button>
            </form>

            <div className="p-6 rounded-2xl bg-white border border-[#E5E7EB] shadow-nexus-xs space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <h2 className="font-semibold text-base text-[#111827]">Active Sessions ({sessions.length})</h2>
                <button type="button" onClick={handleLogoutOthers} className="text-xs font-medium text-rose-600 hover:underline">
                  Sign out all other sessions
                </button>
              </div>
              <div className="space-y-2">
                {sessions.map((s) => {
                  const DevIcon = s.device_category === 'Mobile' ? Smartphone : s.device_category === 'Tablet' ? Tablet : Monitor;
                  const modelLabel = [s.device_brand, s.device_model].filter((x) => x && x !== 'Not Available').join(' ');
                  return (
                    <div key={s.id} className="p-3 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] text-xs flex items-center justify-between gap-3">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <DevIcon className="w-4 h-4 text-[#7C3AED] shrink-0 mt-0.5" />
                        <div className="min-w-0">
                          <div className="font-medium text-[#111827] truncate">
                            {s.browser_name || 'Unknown'} {s.browser_version && s.browser_version !== 'Not Available' ? s.browser_version : ''} · {s.os_name || 'Unknown'} {s.os_version && s.os_version !== 'Not Available' ? s.os_version : ''}
                          </div>
                          <div className="text-[11px] text-[#6B7280] truncate">
                            {s.device_category || 'Unknown'} {modelLabel ? `· ${modelLabel}` : ''} · Method: {(s.auth_method || 'session').replace('_', ' ')} · {s.approx_location || 'Undisclosed'}
                          </div>
                          <div className="text-[11px] text-[#6B7280]">
                            Screen: {s.screen_resolution || 'Not Available'} · Active: {s.last_seen_at ? new Date(s.last_seen_at).toLocaleString() : '—'}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {s.is_current ? (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-medium">Current</span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleRevokeSession(s.session_id || s.id)}
                            className="px-2.5 py-1 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-medium transition"
                          >
                            Sign out
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="p-6 rounded-2xl bg-white border border-[#E5E7EB] shadow-nexus-xs space-y-3">
              <div>
                <h2 className="font-semibold text-base flex items-center gap-2 text-[#111827]">
                  <Smartphone className="w-4 h-4 text-[#7C3AED]" /> Recognized Devices ({devices.length})
                </h2>
                <p className="text-[11px] text-[#6B7280] mt-0.5">
                  First-party browser device identifiers stored for your security. Client-reported device details show Not Available when restricted by your browser.
                </p>
              </div>
              {devices.length === 0 ? (
                <div className="text-xs text-[#6B7280]">No recognized devices recorded yet.</div>
              ) : (
                <div className="space-y-2">
                  {devices.map((d) => {
                    const DevIcon = d.device_category === 'Mobile' ? Smartphone : d.device_category === 'Tablet' ? Tablet : Monitor;
                    const modelLabel = [d.device_brand, d.device_model].filter((x) => x && x !== 'Not Available').join(' ');
                    return (
                      <div key={d.id} className="p-3 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] text-xs flex items-center justify-between gap-3">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <DevIcon className="w-4 h-4 text-[#7C3AED] shrink-0 mt-0.5" />
                          <div className="min-w-0">
                            <div className="font-medium text-[#111827] flex items-center gap-2 flex-wrap">
                              <span>{modelLabel || `${d.os_name} ${d.device_category}`}</span>
                              {d.is_current && <span className="px-2 py-0.5 rounded-full bg-[#F5F3FF] border border-[#DDD6FE] text-[#6D28D9] text-[10px] font-medium">This Browser</span>}
                            </div>
                            <div className="text-[11px] text-[#6B7280]">
                              {d.os_name} ({d.os_version}) · {d.browser_name} ({d.browser_version}) · {d.screen_resolution} · {d.timezone}
                            </div>
                            <div className="text-[11px] text-[#6B7280]">
                              Logins: {d.login_count} · Active sessions: {d.active_sessions} · Last seen: {new Date(d.last_login_at).toLocaleString()}
                            </div>
                          </div>
                        </div>
                        {!d.is_current && (
                          <button
                            type="button"
                            onClick={() => handleRemoveDevice(d.id)}
                            className="p-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 shrink-0 transition"
                            title="Remove device & sign out sessions"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {recentLogins.length > 0 && (
                <div className="pt-2 border-t border-[#E5E7EB] space-y-1.5">
                  <div className="text-xs font-semibold text-[#111827]">Recent Login Activity</div>
                  {recentLogins.slice(0, 5).map((lh) => (
                    <div key={lh.id} className="text-[11px] text-[#6B7280] flex items-center justify-between gap-2">
                      <span className="truncate">
                        {lh.outcome.toUpperCase()} via {lh.auth_method.replace('_', ' ')} · {lh.browser_name} on {lh.os_name} ({lh.device_category}) · {lh.approx_location}
                      </span>
                      <span className="shrink-0">{new Date(lh.login_at).toLocaleString()}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {tab === 'privacy' && (
          <div className="space-y-4">
            <div className="p-6 rounded-2xl bg-white border border-[#E5E7EB] shadow-nexus-xs space-y-4">
              <div>
                <h2 className="font-semibold text-base text-[#111827]">Transparent Privacy &amp; Activity Consent</h2>
                <p className="text-xs text-[#6B7280] mt-0.5">
                  Policy version {user?.privacy_notice_version || '2026.12'}. Essential security, login, and error logs protect account safety. Optional activity and search logs require your consent below.
                </p>
              </div>
              <div className="space-y-2.5 text-xs">
                <div className="p-3 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] flex items-center justify-between gap-3">
                  <div>
                    <div className="font-medium text-[#111827]">Navigation &amp; Feature Telemetry</div>
                    <div className="text-[11px] text-[#6B7280]">Pages visited, feature counts, and session duration inside NexusAI.</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleToggleConsentFlag('analytics_consent', analyticsConsent, setAnalyticsConsent, 'Feature analytics enabled.', 'Feature analytics disabled.')}
                    className={`px-3 py-1.5 rounded-xl font-semibold border shrink-0 transition ${analyticsConsent ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-white border-[#E5E7EB] text-[#6B7280]'}`}
                  >
                    {analyticsConsent ? 'Enabled' : 'Disabled'}
                  </button>
                </div>

                <div className="p-3 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] flex items-center justify-between gap-3">
                  <div>
                    <div className="font-medium text-[#111827]">Permitted Search Query History</div>
                    <div className="text-[11px] text-[#6B7280]">Allows recording your in-app search queries (Prompt Library, Research, Knowledge Base). Off by default.</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleToggleConsentFlag('search_analytics_consent', searchConsent, setSearchConsent, 'Search query analytics enabled.', 'Search query analytics disabled (queries redacted).')}
                    className={`px-3 py-1.5 rounded-xl font-semibold border shrink-0 transition ${searchConsent ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-white border-[#E5E7EB] text-[#6B7280]'}`}
                  >
                    {searchConsent ? 'Enabled' : 'Disabled'}
                  </button>
                </div>

                <div className="p-3 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] flex items-center justify-between gap-3">
                  <div>
                    <div className="font-medium text-[#111827]">Explicit Support Chat Sharing</div>
                    <div className="text-[11px] text-[#6B7280]">Private chats stay hidden by default. Enable here and click Share on a specific chat if an administrator needs to inspect it for support.</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleToggleConsentFlag('shared_support_access', sharedSupport, setSharedSupport, 'Support chat sharing permission enabled (only explicitly shared chats are visible).', 'All chats locked as private.')}
                    className={`px-3 py-1.5 rounded-xl font-semibold border shrink-0 transition ${sharedSupport ? 'bg-[#F5F3FF] border-[#DDD6FE] text-[#6D28D9]' : 'bg-white border-[#E5E7EB] text-[#6B7280]'}`}
                  >
                    {sharedSupport ? 'Allowed' : 'Private Only'}
                  </button>
                </div>

                <div className="p-3 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] flex items-center justify-between gap-3">
                  <div>
                    <div className="font-medium text-[#111827] flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-[#7C3AED]" /> Sign-In Location Protection
                    </div>
                    <div className="text-[11px] text-[#6B7280]">
                      Records approximate city/state/country on login when you explicitly allow browser geolocation. Never tracks in background or after logout. Status: <strong className="uppercase">{locationConsent}</strong>.
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleToggleLocationConsent}
                    className={`px-3 py-1.5 rounded-xl font-semibold border shrink-0 transition ${
                      locationConsent === 'granted'
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                        : 'bg-white border-[#E5E7EB] text-[#6B7280]'
                    }`}
                  >
                    {locationConsent === 'granted' ? 'Enabled' : 'Disabled'}
                  </button>
                </div>

                <div className="p-3 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] flex items-center justify-between gap-3">
                  <div>
                    <div className="font-medium text-[#111827]">Retain Exact Coordinates (Optional)</div>
                    <div className="text-[11px] text-[#6B7280]">
                      Off by default (stores rounded city-level coordinates only). Disabling immediately clears exact coordinates from stored records.
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleToggleConsentFlag('retain_precise_coordinates', retainPreciseCoords, setRetainPreciseCoords, 'Exact coordinate retention enabled.', 'Reverted to city-level approximate coordinates and scrubbed stored exact points.')}
                    className={`px-3 py-1.5 rounded-xl font-semibold border shrink-0 transition ${
                      retainPreciseCoords
                        ? 'bg-amber-50 border-amber-200 text-amber-800'
                        : 'bg-white border-[#E5E7EB] text-[#6B7280]'
                    }`}
                  >
                    {retainPreciseCoords ? 'Exact GPS' : 'City-Level Only'}
                  </button>
                </div>
              </div>
              <div className="p-3.5 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] text-[11px] text-[#4B5563] space-y-1">
                <div>• What we record when consented: page paths, feature usage, file metadata (name, type, byte size, pages), and permitted searches.</div>
                <div>• Consent-based login location: collected ONLY upon sign-in with your browser permission (`navigator.geolocation`), reverse-geocoded to city/district/state/country/postal code via OpenStreetMap for account security &amp; authorized admin audit review, and retained per configurable retention policy. Refusing does not block login and never triggers hidden IP tracking.</div>
                <div>• Security device &amp; session metadata: browser/OS names &amp; versions, device category/model (client-reported; shown as Not Available when restricted), screen resolution, language, timezone, random first-party device token, and login/logout timestamps.</div>
                <div>• Strictly NEVER collected or exposed: IMEI, MAC addresses, hardware serial numbers, continuous background GPS tracking, post-logout location, invasive device fingerprints, passwords, API keys, auth tokens, raw camera frames, biometric embeddings, private clipboard contents, or keystrokes.</div>
              </div>
              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={handleClearActivity}
                  className="px-4 py-2 rounded-xl border border-[#E5E7EB] hover:border-[#7C3AED] bg-white text-xs font-medium text-[#111827] inline-flex items-center gap-2 transition"
                >
                  <Trash2 className="w-4 h-4" /> Delete My Non-Essential Activity &amp; Search History
                </button>
                <button
                  type="button"
                  onClick={handleDeleteLocations}
                  className="px-4 py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-medium inline-flex items-center gap-2 transition"
                >
                  <MapPin className="w-4 h-4" /> Withdraw Location Consent &amp; Delete History
                </button>
              </div>
              {locationHistory.length > 0 && (
                <div className="pt-3 border-t border-[#E5E7EB] space-y-1.5">
                  <div className="text-xs font-semibold text-[#111827]">Your Recent Recorded Sign-In Location Events</div>
                  {locationHistory.slice(0, 6).map((loc) => (
                    <div key={loc.id} className="text-[11px] text-[#4B5563] p-2 rounded-lg bg-[#F8F9FC] border border-[#E5E7EB] flex flex-wrap justify-between gap-2">
                      <span>
                        <strong className="uppercase text-[#6D28D9]">{loc.consent_status}</strong> · {loc.display_location || 'No coordinates recorded'} ({loc.precision_level}) · {loc.browser_name} / {loc.os_name}
                      </span>
                      <span className="text-[#6B7280]">{new Date(loc.created_at).toLocaleString()}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <BrowserControlSettings user={user} />

            <div className="p-6 rounded-2xl bg-white border border-[#E5E7EB] shadow-nexus-xs space-y-3">
              <h2 className="font-semibold text-base text-[#111827]">Export &amp; History Controls</h2>
              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={handleExport}
                  className="px-4 py-2 rounded-xl border border-[#E5E7EB] hover:border-[#7C3AED] bg-white text-xs font-medium text-[#111827] inline-flex items-center gap-2 transition"
                >
                  <Download className="w-4 h-4" /> Export All Conversations (JSON)
                </button>
                <button
                  type="button"
                  onClick={handleClearHistory}
                  className="px-4 py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-medium inline-flex items-center gap-2 transition"
                >
                  <Trash2 className="w-4 h-4" /> Clear Chat History
                </button>
              </div>
            </div>

            <form onSubmit={handleDeleteAccount} className="p-6 rounded-2xl bg-white border border-rose-200 shadow-nexus-xs space-y-3">
              <h2 className="font-semibold text-base text-rose-700">Delete Account</h2>
              <p className="text-xs text-[#6B7280]">Confirm your password to permanently erase your account, conversations, and Knowledge Base.</p>
              <div className="flex flex-wrap gap-3">
                <input
                  type="password"
                  value={deletePw}
                  onChange={(e) => setDeletePw(e.target.value)}
                  placeholder="Confirm password"
                  className="px-3 py-2 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] focus:bg-white focus:border-rose-400 focus:outline-none text-sm text-[#111827]"
                />
                <button type="submit" className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold transition">
                  Delete Account Permanently
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  );
}
