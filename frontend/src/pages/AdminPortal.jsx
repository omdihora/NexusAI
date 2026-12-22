import {useAgentPage,field,choice,toggle,button,text} from '../features/voice-agent/registry';
import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Cpu,
  Download,
  FileSpreadsheet,
  FileText,
  Globe,
  KeyRound,
  Laptop,
  LayoutDashboard,
  Lock,
  LogOut,
  MapPin,
  Menu,
  Mic,
  Monitor,
  Radio,
  RefreshCw,
  ScanFace,
  Search,
  Settings,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Tablet,
  Users,
  Video,
  X,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { NexusMark } from '../components/Brand';
import LanguageSelector from '../components/LanguageSelector';
import ProtectedImage from '../components/ProtectedImage';
import LoginLocationsMap from '../components/LoginLocationsMap';
import { useAuth } from '../context/AuthContext';
import { getUiLanguageMode, setUiLanguagePreference } from '../i18n';
import { api, rootHttp } from '../services/api';
import AdminAuthGate from './admin/AdminAuthGate';
import AdminInterviewsSection from './admin/AdminInterviewsSection';
import AdminVoiceSection from './admin/AdminVoiceSection';
import AdminUserDrawer from './admin/AdminUserDrawer';

const NAV = [
  { id: 'overview', labelKey: 'admin.nav.overview', defaultLabel: 'Overview', icon: LayoutDashboard },
  { id: 'users', labelKey: 'admin.nav.users', defaultLabel: 'User Management', icon: Users },
  { id: 'activity', labelKey: 'admin.nav.live', defaultLabel: 'Live Activity', icon: Activity },
  { id: 'security', labelKey: 'admin.nav.security', defaultLabel: 'Auth & Security', icon: ShieldAlert },
  { id: 'ai', labelKey: 'admin.nav.ai', defaultLabel: 'AI Analytics', icon: Cpu },
  { id: 'api_health', labelKey: 'admin.nav.apiHealth', defaultLabel: 'API Health & Models', icon: Shield },
  { id: 'files', labelKey: 'admin.nav.files', defaultLabel: 'File Uploads', icon: FileText },
  { id: 'devices', labelKey: 'admin.nav.devices', defaultLabel: 'Devices & Login Activity', icon: Smartphone },
  { id: 'locations', labelKey: 'admin.nav.locations', defaultLabel: 'Login Locations', icon: MapPin },
  { id: 'interviews', labelKey: 'admin.nav.interviews', defaultLabel: 'Interviews & Live', icon: Video },
  { id: 'voice', labelKey: 'admin.nav.voice', defaultLabel: 'Voice ID', icon: Mic },
  { id: 'sessions', labelKey: 'admin.nav.sessions', defaultLabel: 'Active Sessions', icon: Laptop },
  { id: 'audit', labelKey: 'admin.nav.audit', defaultLabel: 'System & Audit Trail', icon: ShieldCheck },
  { id: 'settings', labelKey: 'admin.nav.settings', defaultLabel: 'Platform Settings & 2FA', icon: Settings },
];

const PIE_COLORS = ['#7C3AED', '#4F46E5', '#0EA5E9', '#10B981', '#F59E0B'];

function fmtDate(val) {
  if (!val) return '—';
  return new Date(val).toLocaleString();
}

function fmtBytes(bytes) {
  const b = Number(bytes || 0);
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / (1024 * 1024)).toFixed(2)} MB`;
}

export default function AdminPortal() {
  const { t } = useTranslation();
  const { user, refreshMe } = useAuth();
  const [uiLang, setUiLang] = useState(() => getUiLanguageMode());
  const [authState, setAuthState] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [section, setSection] = useState('overview');
  const [sidebarOpen, setSidebarOpen] = useState(() => window.innerWidth >= 1024);

  const [days, setDays] = useState(14);
  const [overview, setOverview] = useState(null);
  const [usersData, setUsersData] = useState({ results: [], pagination: { page: 1, total_pages: 1, total: 0 } });
  const [userQuery, setUserQuery] = useState('');
  const [userStatus, setUserStatus] = useState('');
  const [userRole, setUserRole] = useState('');
  const [userOnline, setUserOnline] = useState('');
  const [userPage, setUserPage] = useState(1);
  const [selectedUserId, setSelectedUserId] = useState(null);

  const [activityData, setActivityData] = useState({ results: [], pagination: { page: 1, total_pages: 1, total: 0 } });
  const [actFilters, setActFilters] = useState({ q: '', category: '', status: '', date_from: '', date_to: '' });
  const [actPage, setActPage] = useState(1);
  const [livePolling, setLivePolling] = useState(true);

  const [securityData, setSecurityData] = useState(null);
  const [aiData, setAiData] = useState(null);
  const [apiHealth, setApiHealth] = useState(null);
  const [apiFilterProvider, setApiFilterProvider] = useState('all');
  const [testingScopeKey, setTestingScopeKey] = useState('');
  const [probeSummary, setProbeSummary] = useState(null);
  const [filesData, setFilesData] = useState(null);
  const [sessionsData, setSessionsData] = useState({ results: [], pagination: { page: 1, total: 0 } });
  const [devicesActivity, setDevicesActivity] = useState({ kpis: null, filter_options: { os: [], browsers: [], auth_methods: [] }, results: [], pagination: { page: 1, total_pages: 1, total: 0 } });
  const [devicesTab, setDevicesTab] = useState('logins');
  const [devFilters, setDevFilters] = useState({
    q: '', device_type: '', os: '', browser: '', auth_method: '', session_status: '', outcome: '', date_from: '', date_to: '',
  });
  const [devPage, setDevPage] = useState(1);
  const [locationsData, setLocationsData] = useState({ summary: null, by_country: [], by_state: [], by_city: [], map_markers: [], latest_per_user: [], results: [], pagination: { page: 1, total_pages: 1, total: 0 } });
  const [locFilters, setLocFilters] = useState({
    q: '', consent_status: '', country: '', state: '', city: '', device_type: '', auth_method: '', date_from: '', date_to: '',
  });
  const [locPage, setLocPage] = useState(1);
  const [auditData, setAuditData] = useState({ results: [], pagination: { page: 1, total: 0 } });
  const [auditVerify, setAuditVerify] = useState(null);
  const [settingsData, setSettingsData] = useState(null);

  // 2FA setup states
  const [totpSetup, setTotpSetup] = useState(null);
  const [totpCode, setTotpCode] = useState('');
  const [disablePw, setDisablePw] = useState('');

  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const checkAdminAuth = useCallback(async () => {
    setAuthLoading(true);
    try {
      const res = await api('admin/auth/status/');
      setAuthState(res);
    } catch (e) {
      setError(e.message);
    } finally {
      setAuthLoading(false);
    }
  }, []);

  useEffect(() => {
    checkAdminAuth();
  }, [checkAdminAuth]);

  const loadSectionData = useCallback(async () => {
    if (!authState?.admin_session_verified) return;
    setError('');
    try {
      if (section === 'overview') {
        const res = await api(`admin/overview/?days=${days}`);
        setOverview(res);
      } else if (section === 'users') {
        const qs = new URLSearchParams({ page: String(userPage), page_size: '20' });
        if (userQuery) qs.set('q', userQuery);
        if (userStatus) qs.set('status', userStatus);
        if (userRole) qs.set('role', userRole);
        if (userOnline) qs.set('online', userOnline);
        const res = await api(`admin/users/?${qs.toString()}`);
        setUsersData(res);
      } else if (section === 'activity') {
        const qs = new URLSearchParams({ page: String(actPage), page_size: '25' });
        Object.entries(actFilters).forEach(([k, v]) => {
          if (v) qs.set(k, v);
        });
        const res = await api(`admin/activity/?${qs.toString()}`);
        setActivityData(res);
      } else if (section === 'security') {
        setSecurityData(await api('admin/security/'));
      } else if (section === 'ai') {
        setAiData(await api(`admin/ai-analytics/?days=${days}`));
      } else if (section === 'api_health') {
        setApiHealth(await api(`admin/api-health/?days=${days}`));
      } else if (section === 'files') {
        setFilesData(await api('admin/files-analytics/'));
      } else if (section === 'sessions') {
        setSessionsData(await api('admin/sessions/'));
      } else if (section === 'devices') {
        const qs = new URLSearchParams({ tab: devicesTab, page: String(devPage), page_size: '25' });
        Object.entries(devFilters).forEach(([k, v]) => {
          if (v) qs.set(k, v);
        });
        setDevicesActivity(await api(`admin/devices-activity/?${qs.toString()}`));
      } else if (section === 'locations') {
        const qs = new URLSearchParams({ page: String(locPage), page_size: '25' });
        Object.entries(locFilters).forEach(([k, v]) => {
          if (v) qs.set(k, v);
        });
        setLocationsData(await api(`admin/login-locations/?${qs.toString()}`));
      } else if (section === 'audit') {
        const [trail, ov] = await Promise.all([api('admin/audit-trail/'), api(`admin/overview/?days=${days}`)]);
        setAuditData(trail);
        setOverview(ov);
      } else if (section === 'settings') {
        setSettingsData(await api('admin/settings/'));
      }
    } catch (e) {
      setError(e.message);
    }
  }, [authState?.admin_session_verified, section, days, userPage, userQuery, userStatus, userRole, userOnline, actPage, actFilters, devicesTab, devPage, devFilters, locPage, locFilters]);

  useEffect(() => {
    loadSectionData();
  }, [loadSectionData]);

  // Efficient polling on Live Activity or Overview (compatible with Render free tier)
  useEffect(() => {
    if (!authState?.admin_session_verified || !livePolling) return undefined;
    if (section !== 'activity' && section !== 'overview') return undefined;
    const timer = setInterval(() => {
      loadSectionData().catch(() => {});
    }, 5000);
    return () => clearInterval(timer);
  }, [authState?.admin_session_verified, livePolling, section, loadSectionData]);

  const handleAdminLogout = async () => {
    await api('admin/auth/logout/', 'POST', {});
    await checkAdminAuth();
  };

  const runApiHealthTest = async (scope, provider = '', modelId = '') => {
    const k = scope === 'all' ? 'all' : (scope === 'provider' ? `provider:${provider}` : `model:${provider}::${modelId}`);
    setTestingScopeKey(k);
    setError('');
    setNotice('');
    try {
      const res = await api('admin/api-health/test/', 'POST', { scope, provider, model_id: modelId });
      if (res?.health) setApiHealth(res.health);
      const tested = res?.probe_results?.tested || [];
      setProbeSummary(res?.probe_results || null);
      const passed = tested.filter((x) => x.ok).length;
      setNotice(`Live API verification complete: ${passed}/${tested.length} model(s) passed.`);
    } catch (e) {
      setError(e.message || 'API health test failed.');
    } finally {
      setTestingScopeKey('');
    }
  };

  const triggerExport = async (report, fmt) => {
    setError('');
    try {
      const qs = new URLSearchParams({ report, file_format: fmt });
      if (actFilters.date_from) qs.set('date_from', actFilters.date_from);
      if (actFilters.date_to) qs.set('date_to', actFilters.date_to);
      const res = await rootHttp.get(`/api/v1/admin/export/?${qs.toString()}`, { responseType: 'blob' });
      const blob = new Blob([res.data], { type: res.headers['content-type'] || 'application/octet-stream' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `nexus_${report}.${fmt}`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError(e.message || 'Export failed.');
    }
  };

  const handleRevokeSession = async (metaId) => {
    setError('');
    setNotice('');
    try {
      const res = await api(`admin/sessions/${metaId}/revoke/`, 'POST', {});
      setNotice(res.message);
      await loadSectionData();
    } catch (e) {
      setError(e.message);
    }
  };

  const handleRevokeTrackedSession = async (sessionId) => {
    setError('');
    setNotice('');
    try {
      const res = await api(`admin/device-sessions/${sessionId}/revoke/`, 'POST', {});
      setNotice(res.message);
      await loadSectionData();
    } catch (e) {
      setError(e.message);
    }
  };

  const handleForceLogoutUser = async (userId, email) => {
    if (!window.confirm(`Force sign out ALL active sessions for ${email}?`)) return;
    setError('');
    setNotice('');
    try {
      const res = await api(`admin/users/${userId}/force-logout/`, 'POST', {});
      setNotice(res.message);
      await loadSectionData();
    } catch (e) {
      setError(e.message);
    }
  };

  const handleVerifyAuditChain = async () => {
    try {
      const res = await api('admin/audit-trail/verify/');
      setAuditVerify(res);
    } catch (e) {
      setError(e.message);
    }
  };

  const handleToggleSetting = async (field) => {
    if (!settingsData) return;
    if (field === 'maintenance_mode' && !settingsData.maintenance_mode) {
      if (!window.confirm('Enable Maintenance Mode? This will block all non-admin users with HTTP 503 until turned off.')) {
        return;
      }
    }
    setError('');
    setNotice('');
    try {
      const updated = await api('admin/settings/', 'PATCH', { [field]: !settingsData[field] });
      setSettingsData(updated);
      setNotice(`Updated ${field.replace(/_/g, ' ')}.`);
    } catch (e) {
      setError(e.message);
    }
  };

  const handleSaveNumericSettings = async (e) => {
    e.preventDefault();
    if (!settingsData) return;
    setError('');
    setNotice('');
    try {
      const updated = await api('admin/settings/', 'PATCH', {
        default_daily_ai_requests: Number(settingsData.default_daily_ai_requests),
        default_daily_tokens: Number(settingsData.default_daily_tokens),
        max_upload_mb: Number(settingsData.max_upload_mb),
        activity_retention_days: Number(settingsData.activity_retention_days),
        api_log_retention_days: Number(settingsData.api_log_retention_days),
        device_retention_days: Number(settingsData.device_retention_days || 180),
      });
      setSettingsData(updated);
      setNotice('Global limits & retention settings saved.');
    } catch (e) {
      setError(e.message);
    }
  };

  const handleRetentionPurge = async () => {
    if (!window.confirm('Delete activity and API logs older than your configured retention window?')) return;
    try {
      const res = await api('admin/retention/purge/', 'POST', {});
      setNotice(res.message);
    } catch (e) {
      setError(e.message);
    }
  };

  const handleStart2FA = async () => {
    setError('');
    try {
      const res = await api('admin/auth/2fa/setup/', 'POST', {});
      setTotpSetup(res);
    } catch (e) {
      setError(e.message);
    }
  };

  const handleEnable2FA = async (e) => {
    e.preventDefault();
    setError('');
    try {
      await api('admin/auth/2fa/enable/', 'POST', { code: totpCode });
      setTotpSetup(null);
      setTotpCode('');
      setNotice('Two-Factor Authentication enabled for your admin account.');
      await checkAdminAuth();
    } catch (e) {
      setError(e.message);
    }
  };

  const handleDisable2FA = async (e) => {
    e.preventDefault();
    setError('');
    try {
      await api('admin/auth/2fa/disable/', 'POST', { password: disablePw });
      setDisablePw('');
      setNotice('Two-Factor Authentication disabled.');
      await checkAdminAuth();
    } catch (e) {
      setError(e.message);
    }
  };

  useAgentPage('admin',{ready:!authLoading,verified:!!authState?.admin_session_verified,
    fields:authState?.admin_session_verified?{section:choice(section,setSection,['overview','users','activity','security','ai','api_health','files','devices','locations','interviews','sessions','audit']),
      query:field(userQuery,v=>{setUserQuery(v);setUserPage(1)},text.catch(''))}:{}
  });

  if (authLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-white text-[#6B7280] text-sm gap-2">
        <NexusMark size={24} className="animate-pulse" /> {t('admin.verifying', 'Verifying administrator authorization…')}
      </div>
    );
  }

  if (!authState?.admin_session_verified) {
    return (
      <AdminAuthGate
        authState={authState}
        user={user}
        onVerified={async () => {
          await refreshMe();
          await checkAdminAuth();
        }}
      />
    );
  }

  const s = overview?.summary;

  return (
    <div className="h-[100dvh] flex bg-[#F8F9FC] text-[#111827] overflow-hidden">
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-black/25 backdrop-blur-[1px] z-30 lg:hidden"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      <aside
        className={`fixed lg:static inset-y-0 left-0 z-40 w-68 shrink-0 bg-white border-r border-[#E5E7EB] flex flex-col transition-transform duration-200 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:hidden'
        }`}
      >
        <div className="p-4 border-b border-[#E5E7EB] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-white border border-[#E5E7EB] shadow-nexus-xs flex items-center justify-center p-1.5">
              <NexusMark size={24} />
            </div>
            <div>
              <div className="text-sm font-bold tracking-tight">{t('admin.portalTitle', 'Nexus Admin')}</div>
              <div className="text-[10px] text-[#7C3AED] uppercase font-semibold">{t('admin.portalSub', '{{role}} Portal', { role: authState.role })}</div>
            </div>
          </div>
          <button type="button" onClick={() => setSidebarOpen(false)} className="lg:hidden p-1.5 rounded-lg">
            <X className="w-4 h-4" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto p-3 space-y-1">
          {NAV.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setSection(item.id);
                  if (window.innerWidth < 1024) setSidebarOpen(false);
                }}
                className={`w-full px-3 py-2.5 rounded-xl text-xs font-medium flex items-center gap-2.5 transition ${
                  active
                    ? 'bg-[#F5F3FF] text-[#6D28D9] border border-[#DDD6FE] font-semibold'
                    : 'text-[#6B7280] hover:text-[#111827] hover:bg-white'
                }`}
              >
                <Icon className={`w-4 h-4 ${active ? 'text-[#7C3AED]' : ''}`} />
                {t(item.labelKey, item.defaultLabel)}
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-[#E5E7EB] space-y-2 text-xs">
          <Link
            to="/app/chat"
            className="w-full px-3 py-2 rounded-xl border border-[#E5E7EB] hover:border-violet-500 flex items-center gap-2 text-[#6B7280] hover:text-[#111827]"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> {t('admin.backWorkspace', 'Back to User Workspace')}
          </Link>
          <button
            type="button"
            onClick={handleAdminLogout}
            className="w-full px-3 py-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 flex items-center justify-center gap-1.5 font-medium"
          >
            <Lock className="w-3.5 h-3.5" /> {t('admin.lockSession', 'Lock Admin Session')}
          </button>
        </div>
      </aside>

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-14 shrink-0 px-4 bg-white border-b border-[#E5E7EB] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setSidebarOpen((v) => !v)}
              className="p-2 rounded-lg border border-[#E5E7EB] hover:border-violet-500"
              aria-label={t('topbar.toggleSidebar', 'Toggle admin sidebar')}
            >
              <Menu className="w-4 h-4" />
            </button>
            <h1 className="text-sm font-semibold">
              {(() => {
                const activeNav = NAV.find((n) => n.id === section);
                return activeNav ? t(activeNav.labelKey, activeNav.defaultLabel) : '';
              })()}
            </h1>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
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
            {(section === 'overview' || section === 'activity') && (
              <button
                type="button"
                onClick={() => setLivePolling((v) => !v)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-medium border inline-flex items-center gap-1.5 ${
                  livePolling
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                    : 'bg-white border-[#E5E7EB] text-[#6B7280]'
                }`}
              >
                <Radio className={`w-3 h-3 ${livePolling ? 'animate-pulse' : ''}`} />
                {livePolling ? 'Live 5s Polling' : 'Paused'}
              </button>
            )}
            <select
              value={days}
              onChange={(e) => setDays(Number(e.target.value))}
              className="text-xs px-2.5 py-1.5 rounded-lg bg-white border border-[#E5E7EB]"
              aria-label="Analytics range"
            >
              <option value={1}>Last 24h</option>
              <option value={7}>Last 7 days</option>
              <option value={14}>Last 14 days</option>
              <option value={30}>Last 30 days</option>
              <option value={90}>Last 90 days</option>
            </select>
            <button
              type="button"
              onClick={() => loadSectionData()}
              className="p-2 rounded-lg border border-[#E5E7EB] hover:border-violet-500"
              aria-label="Refresh telemetry"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">
          {error && <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs">{error}</div>}
          {notice && <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs">{notice}</div>}

          {section === 'overview' && overview && (
            <div className="space-y-6 max-w-7xl mx-auto">
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
                {[
                  ['Total Users', s.total_users, `${s.active_accounts} active · ${s.suspended_accounts} susp`],
                  ['Online Now', s.online_now, `${s.active_sessions} active sessions`],
                  ['Conversations / Msgs', `${s.total_conversations}`, `${s.total_messages} messages`],
                  ['AI Requests', s.total_ai_requests, `${s.total_tokens.toLocaleString()} tokens`],
                  ['Uploads / Agents', s.total_uploads, `${s.agent_executions} agent runs`],
                  ['Face Auth / Security', `${s.face_auth_success} ok`, `${s.face_auth_failed} fail · ${s.api_errors} API err`],
                ].map(([title, val, sub]) => (
                  <div key={title} className="p-4 rounded-2xl bg-white border border-[#E5E7EB]">
                    <div className="text-[11px] text-[#6B7280]">{title}</div>
                    <div className="text-2xl font-bold mt-1">{val}</div>
                    <div className="text-[10px] text-[#7C3AED] mt-1">{sub}</div>
                  </div>
                ))}
              </div>

              <div className="grid lg:grid-cols-3 gap-6">
                <div className="lg:col-span-2 p-5 rounded-2xl bg-white border border-[#E5E7EB] space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="font-semibold text-sm">Platform Activity & AI Volume ({days}d)</h2>
                    <div className="flex gap-2">
                      <button type="button" onClick={() => triggerExport('activity', 'csv')} className="text-[11px] px-2.5 py-1 rounded-lg border border-[#E5E7EB] hover:border-violet-500 inline-flex items-center gap-1">
                        <Download className="w-3 h-3" /> CSV
                      </button>
                      <button type="button" onClick={() => triggerExport('activity', 'xlsx')} className="text-[11px] px-2.5 py-1 rounded-lg border border-[#E5E7EB] hover:border-cyan-500 inline-flex items-center gap-1">
                        <FileSpreadsheet className="w-3 h-3" /> Excel
                      </button>
                    </div>
                  </div>
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={overview.timeseries}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
                        <XAxis dataKey="date" stroke="#6B7280" fontSize={11} />
                        <YAxis stroke="#6B7280" fontSize={11} />
                        <Tooltip contentStyle={{ backgroundColor: "#FFFFFF", borderColor: "#E5E7EB", borderRadius: 12, fontSize: 12 }} />
                        <Area type="monotone" dataKey="events" stroke="#7C3AED" fill="#7C3AED" fillOpacity={0.22} name="Activity Events" />
                        <Area type="monotone" dataKey="ai_calls" stroke="#0EA5E9" fill="#0EA5E9" fillOpacity={0.18} name="AI Calls" />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="p-5 rounded-2xl bg-white border border-[#E5E7EB] space-y-3">
                  <h2 className="font-semibold text-sm flex items-center gap-2">
                    <Cpu className="w-4 h-4 text-[#7C3AED]" /> System Health
                  </h2>
                  <div className="space-y-2.5 text-xs">
                    <div className="p-3 rounded-xl bg-[#F8F9FC] border flex justify-between">
                      <span className="text-[#6B7280]">Backend Memory (RSS)</span>
                      <span className="font-mono font-semibold">{overview.system.process_rss_mb} MB</span>
                    </div>
                    <div className="p-3 rounded-xl bg-[#F8F9FC] border flex justify-between">
                      <span className="text-[#6B7280]">DB Query Latency</span>
                      <span className="font-mono font-semibold">{overview.system.db_latency_ms} ms ({overview.system.db_vendor})</span>
                    </div>
                    <div className="p-3 rounded-xl bg-[#F8F9FC] border flex justify-between">
                      <span className="text-[#6B7280]">Face Recognition Engine</span>
                      <span className="font-semibold text-[#7C3AED]">{overview.system.face_engine}</span>
                    </div>
                    <div className="p-3 rounded-xl bg-[#F8F9FC] border flex justify-between">
                      <span className="text-[#6B7280]">Avg AI Response</span>
                      <span className="font-mono font-semibold">{s.avg_ai_latency_ms} ms</span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="grid lg:grid-cols-2 gap-6">
                <div className="p-5 rounded-2xl bg-white border border-[#E5E7EB] space-y-3">
                  <h2 className="font-semibold text-sm">Top Features Used</h2>
                  <div className="h-56">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={overview.feature_usage}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
                        <XAxis dataKey="feature" stroke="#6B7280" fontSize={11} />
                        <YAxis stroke="#6B7280" fontSize={11} />
                        <Tooltip contentStyle={{ backgroundColor: "#FFFFFF", borderColor: "#E5E7EB", borderRadius: 12, fontSize: 12 }} />
                        <Bar dataKey="count" fill="#4F46E5" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="p-5 rounded-2xl bg-white border border-[#E5E7EB] space-y-3">
                  <h2 className="font-semibold text-sm">Device & Client Distribution</h2>
                  <div className="h-56">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie data={overview.device_breakdown} dataKey="count" nameKey="device_type" outerRadius={80} label>
                          {overview.device_breakdown.map((_, i) => (
                            <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                          ))}
                        </Pie>
                        <Tooltip contentStyle={{ backgroundColor: "#FFFFFF", borderColor: "#E5E7EB", borderRadius: 12, fontSize: 12 }} />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>
            </div>
          )}

          {section === 'users' && (
            <div className="space-y-4 max-w-7xl mx-auto">
              <div className="flex flex-wrap items-center gap-2.5 justify-between">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-[#6B7280] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={userQuery}
                      onChange={(e) => {
                        setUserQuery(e.target.value);
                        setUserPage(1);
                      }}
                      placeholder="Search email or name…"
                      className="pl-9 pr-3 py-1.5 rounded-xl bg-white border text-xs"
                    />
                  </div>
                  <select value={userStatus} onChange={(e) => { setUserStatus(e.target.value); setUserPage(1); }} className="px-2.5 py-1.5 rounded-xl bg-white border text-xs">
                    <option value="">All Statuses</option>
                    <option value="active">Active</option>
                    <option value="suspended">Suspended</option>
                    <option value="deactivated">Deactivated</option>
                  </select>
                  <select value={userRole} onChange={(e) => { setUserRole(e.target.value); setUserPage(1); }} className="px-2.5 py-1.5 rounded-xl bg-white border text-xs">
                    <option value="">All Roles</option>
                    <option value="user">User</option>
                    <option value="moderator">Moderator</option>
                    <option value="admin">Admin</option>
                    <option value="superadmin">SuperAdmin</option>
                  </select>
                  <select value={userOnline} onChange={(e) => { setUserOnline(e.target.value); setUserPage(1); }} className="px-2.5 py-1.5 rounded-xl bg-white border text-xs">
                    <option value="">Online & Offline</option>
                    <option value="true">Online Now</option>
                    <option value="false">Offline</option>
                  </select>
                </div>

                <div className="flex gap-2">
                  <button type="button" onClick={() => triggerExport('users', 'csv')} className="px-3 py-1.5 rounded-xl border border-[#E5E7EB] hover:border-violet-500 text-xs inline-flex items-center gap-1.5">
                    <Download className="w-3.5 h-3.5" /> Export CSV
                  </button>
                  <button type="button" onClick={() => triggerExport('users', 'xlsx')} className="px-3 py-1.5 rounded-xl border border-[#E5E7EB] hover:border-cyan-500 text-xs inline-flex items-center gap-1.5">
                    <FileSpreadsheet className="w-3.5 h-3.5" /> Export Excel
                  </button>
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-white border border-[#E5E7EB] overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-left text-[#6B7280] border-b border-[#E5E7EB]">
                      <th className="py-2.5 px-2">ID / User</th>
                      <th className="py-2.5 px-2">Status &amp; Active Feature</th>
                      <th className="py-2.5 px-2">Role / Account</th>
                      <th className="py-2.5 px-2">AI Calls / Tokens</th>
                      <th className="py-2.5 px-2">Registered</th>
                      <th className="py-2.5 px-2">Last Active</th>
                    </tr>
                  </thead>
                  <tbody>
                    {usersData.results.map((u) => (
                      <tr
                        key={u.id}
                        onClick={() => setSelectedUserId(u.id)}
                        className="border-b border-[#E5E7EB]/50 hover:bg-violet-500/10 cursor-pointer transition"
                      >
                        <td className="py-2.5 px-2">
                          <div className="flex items-center gap-2.5">
                            {u.has_face_photo && u.face_photo_url ? (
                              <ProtectedImage
                                src={u.face_photo_url}
                                alt={u.name || u.email}
                                className="w-9 h-9 rounded-full object-cover border border-cyan-500/40 shrink-0"
                                fallback={
                                  <div className="w-9 h-9 rounded-full bg-violet-600/25 border border-violet-500/30 flex items-center justify-center text-xs font-bold text-violet-200 shrink-0">
                                    {(u.name || u.email || '?')[0].toUpperCase()}
                                  </div>
                                }
                              />
                            ) : (
                              <div className="w-9 h-9 rounded-full bg-[#F3F4F6] border border-[#E5E7EB] flex items-center justify-center text-xs font-semibold text-[#374151] shrink-0">
                                {(u.name || u.email || '?')[0].toUpperCase()}
                              </div>
                            )}
                            <div className="min-w-0">
                              <div className="font-semibold text-[#111827] truncate">
                                <span className="font-mono text-[10px] text-[#7C3AED] mr-1.5">#{u.id}</span>
                                {u.name || u.email}
                              </div>
                              <div className="text-[11px] text-[#6B7280] truncate">{u.email}</div>
                            </div>
                          </div>
                        </td>
                        <td className="py-2.5 px-2">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${u.is_online ? 'bg-emerald-50 text-emerald-700' : 'bg-[#F3F4F6] text-slate-400'}`}>
                            {u.is_online ? 'Online' : 'Offline'}
                          </span>
                          {u.is_online && u.current_page && (
                            <div className="text-[10px] font-mono text-[#7C3AED] mt-0.5 truncate max-w-[160px]">{u.current_page}</div>
                          )}
                        </td>
                        <td className="py-2.5 px-2 capitalize">
                          <span className="font-medium text-[#6D28D9]">{u.role}</span> ·{' '}
                          <span className={u.account_status === 'active' ? 'text-emerald-700' : 'text-rose-700'}>{u.account_status}</span>
                        </td>
                        <td className="py-2.5 px-2 font-mono">{u.ai_requests} / {(u.tokens_consumed || 0).toLocaleString()}</td>
                        <td className="py-2.5 px-2 text-[#6B7280]">{fmtDate(u.date_joined)}</td>
                        <td className="py-2.5 px-2 text-[#6B7280]">{fmtDate(u.last_activity_at || u.last_login)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                {usersData.pagination.total_pages > 1 && (
                  <div className="flex items-center justify-between text-xs pt-3">
                    <button type="button" disabled={userPage <= 1} onClick={() => setUserPage((p) => p - 1)} className="px-3 py-1 rounded-lg border border-[#E5E7EB] disabled:opacity-40">Prev</button>
                    <span className="text-[#6B7280]">Page {usersData.pagination.page} / {usersData.pagination.total_pages} ({usersData.pagination.total} users)</span>
                    <button type="button" disabled={userPage >= usersData.pagination.total_pages} onClick={() => setUserPage((p) => p + 1)} className="px-3 py-1 rounded-lg border border-[#E5E7EB] disabled:opacity-40">Next</button>
                  </div>
                )}
              </div>
            </div>
          )}

          {section === 'activity' && (
            <div className="space-y-4 max-w-7xl mx-auto">
              <div className="p-4 rounded-2xl bg-white border border-[#E5E7EB] space-y-2.5">
                <div className="flex items-center justify-between">
                  <h2 className="text-xs font-semibold uppercase tracking-wider text-emerald-700 flex items-center gap-1.5">
                    <Radio className="w-3.5 h-3.5 animate-pulse" /> Active Users Right Now ({(activityData.active_users || []).length})
                  </h2>
                  <span className="text-[11px] text-[#6B7280]">Updated every 5s via efficient polling</span>
                </div>
                {(activityData.active_users || []).length === 0 ? (
                  <div className="text-xs text-[#6B7280]">No other users active in the last 5 minutes.</div>
                ) : (
                  <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {activityData.active_users.map((au, i) => (
                      <button
                        key={`${au.user_id}-${i}`}
                        type="button"
                        onClick={() => setSelectedUserId(au.user_id)}
                        className="p-3 rounded-xl bg-[#F8F9FC] border hover:border-cyan-400 text-left text-xs space-y-1 transition"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-[#111827] truncate">{au.user_name || au.user_email}</span>
                          <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 text-[10px]">Live</span>
                        </div>
                        <div className="text-[11px] font-mono text-[#7C3AED] truncate">{au.last_path || '/app/chat'}</div>
                        <div className="text-[10px] text-[#6B7280]">
                          {au.browser} · {au.os} ({au.device_type}) · {Math.round((au.duration_seconds || 0) / 60)}m
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap gap-2 items-center justify-between">
                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    placeholder="Filter email, action, path…"
                    value={actFilters.q}
                    onChange={(e) => { setActFilters({ ...actFilters, q: e.target.value }); setActPage(1); }}
                    className="px-3 py-1.5 rounded-xl bg-white border text-xs"
                  />
                  <select
                    value={actFilters.category}
                    onChange={(e) => { setActFilters({ ...actFilters, category: e.target.value }); setActPage(1); }}
                    className="px-2.5 py-1.5 rounded-xl bg-white border text-xs"
                  >
                    <option value="">All Categories</option>
                    {['auth', 'navigation', 'search', 'chat', 'agent', 'arena', 'research', 'knowledge', 'file', 'security', 'account', 'error', 'privacy'].map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                  <select
                    value={actFilters.status}
                    onChange={(e) => { setActFilters({ ...actFilters, status: e.target.value }); setActPage(1); }}
                    className="px-2.5 py-1.5 rounded-xl bg-white border text-xs"
                  >
                    <option value="">All Statuses</option>
                    <option value="success">Success</option>
                    <option value="warning">Warning</option>
                    <option value="error">Error</option>
                  </select>
                  <input type="date" value={actFilters.date_from} onChange={(e) => setActFilters({ ...actFilters, date_from: e.target.value })} className="px-2.5 py-1.5 rounded-xl bg-white border text-xs" />
                  <input type="date" value={actFilters.date_to} onChange={(e) => setActFilters({ ...actFilters, date_to: e.target.value })} className="px-2.5 py-1.5 rounded-xl bg-white border text-xs" />
                </div>
                <div className="flex gap-2">
                  <button type="button" onClick={() => triggerExport('activity', 'csv')} className="px-3 py-1.5 rounded-xl border border-[#E5E7EB] text-xs inline-flex items-center gap-1"><Download className="w-3.5 h-3.5" /> CSV</button>
                  <button type="button" onClick={() => triggerExport('activity', 'xlsx')} className="px-3 py-1.5 rounded-xl border border-[#E5E7EB] text-xs inline-flex items-center gap-1"><FileSpreadsheet className="w-3.5 h-3.5" /> Excel</button>
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-white border border-[#E5E7EB] overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-left text-[#6B7280] border-b border-[#E5E7EB]">
                      <th className="py-2 px-2">Time</th>
                      <th className="py-2 px-2">User</th>
                      <th className="py-2 px-2">Category / Action</th>
                      <th className="py-2 px-2">Path / Feature</th>
                      <th className="py-2 px-2">Client / Location</th>
                      <th className="py-2 px-2">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activityData.results.map((ev) => (
                      <tr key={ev.id} className="border-b border-[#E5E7EB]/50">
                        <td className="py-2 px-2 text-[#6B7280] whitespace-nowrap">{fmtDate(ev.created_at)}</td>
                        <td className="py-2 px-2">
                          {ev.user_id ? (
                            <button type="button" onClick={() => setSelectedUserId(ev.user_id)} className="text-[#6D28D9] hover:underline">
                              {ev.user_email}
                            </button>
                          ) : ev.user_email}
                        </td>
                        <td className="py-2 px-2">
                          <span className="px-1.5 py-0.5 rounded bg-[#F5F3FF] text-[#6D28D9] text-[10px] mr-1.5 uppercase">{ev.category}</span>
                          <span className="font-medium">{ev.action}</span>
                        </td>
                        <td className="py-2 px-2 font-mono text-[11px]">{ev.path || ev.feature}</td>
                        <td className="py-2 px-2 text-[#6B7280]">{ev.browser} / {ev.os} · {ev.approx_location}</td>
                        <td className="py-2 px-2">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] ${
                            ev.status === 'error' ? 'bg-rose-50 text-rose-700' : ev.status === 'warning' ? 'bg-amber-50 text-amber-800' : 'bg-emerald-50 text-emerald-700'
                          }`}>
                            {ev.status_code} ({ev.duration_ms}ms)
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {section === 'security' && securityData && (
            <div className="space-y-6 max-w-7xl mx-auto">
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                {[
                  ['Enrolled Face IDs', securityData.face_summary.enrolled],
                  ['Face Logins (24h)', securityData.face_summary.login_success_24h],
                  ['Face Failures (24h)', securityData.face_summary.login_failed_24h],
                  ['Spoof Blocks (24h)', securityData.face_summary.spoof_blocked_24h],
                  ['Active Passkeys', securityData.face_summary.passkeys_active],
                ].map(([label, val]) => (
                  <div key={label} className="p-4 rounded-2xl bg-white border border-[#E5E7EB]">
                    <div className="text-[11px] text-[#6B7280]">{label}</div>
                    <div className="text-2xl font-bold mt-1">{val}</div>
                  </div>
                ))}
              </div>

              {securityData.face_performance && (
                <div className="p-4 rounded-2xl bg-white border border-[#E5E7EB] space-y-3">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <h2 className="text-sm font-semibold flex items-center gap-2">
                      <Cpu className="w-4 h-4 text-[#7C3AED]" /> Face ID Pipeline Performance Telemetry ({securityData.face_performance.sample_count} measured scan(s))
                    </h2>
                    <span className="text-[11px] text-[#7C3AED] font-mono">
                      Template Cache Hit Rate: {securityData.face_performance.cache_hit_rate_pct}%
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5 text-xs">
                    {[
                      ['Camera Init', `${securityData.face_performance.avg_camera_init_ms} ms`],
                      ['MediaPipe Detect', `${securityData.face_performance.avg_face_detect_ms} ms`],
                      ['ROI Crop & Prep', `${securityData.face_performance.avg_frame_prep_ms} ms`],
                      ['OpenCV Prep', `${securityData.face_performance.avg_preprocess_ms} ms`],
                      ['Model Inference', `${securityData.face_performance.avg_inference_ms} ms`],
                      ['DB Lookup / Update', `${securityData.face_performance.avg_db_query_ms} ms`],
                      ['Total Server Auth', `${securityData.face_performance.avg_total_server_ms} ms`],
                    ].map(([k, v]) => (
                      <div key={k} className="p-2.5 rounded-xl bg-[#F8F9FC] border">
                        <div className="text-[10px] text-[#6B7280]">{k}</div>
                        <div className="text-sm font-bold font-mono mt-0.5">{v}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {securityData.email_summary && (
                <div className="p-4 rounded-2xl bg-white border border-[#E5E7EB] space-y-3">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <h2 className="text-sm font-semibold flex items-center gap-2">
                      <Shield className="w-4 h-4 text-[#7C3AED]" /> Resend Email Delivery, OTP &amp; Free-Tier Quota
                    </h2>
                    <div className="flex items-center gap-2 flex-wrap text-[11px]">
                      <span className="px-2 py-0.5 rounded bg-[#F5F3FF] text-[#6D28D9] font-mono">
                        From: {securityData.email_summary.from_email}
                      </span>
                      <span className={`px-2 py-0.5 rounded font-semibold uppercase ${
                        securityData.email_summary.runtime_mode === 'production'
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-amber-50 text-amber-800'
                      }`}>
                        Mode: {securityData.email_summary.runtime_mode}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-[#F5F3FF] text-[#7C3AED] font-mono">
                        Webhook: {securityData.email_summary.webhook_configured ? 'Verified Active' : 'Secret Unset'}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5 text-xs">
                    {[
                      ['Daily API Quota', `${securityData.email_summary.daily_used} / ${securityData.email_summary.daily_limit}`],
                      ['Monthly API Quota', `${securityData.email_summary.monthly_used} / ${securityData.email_summary.monthly_limit}`],
                      ['Delivered (Webhook)', securityData.email_summary.delivered_count],
                      ['Bounced / Failed', securityData.email_summary.bounced_failed_count],
                      ['Verified OTPs', securityData.email_summary.verified_count],
                      ['Failed OTP Attempts', securityData.email_summary.failed_attempts],
                      ['Brute-Force Locks', securityData.email_summary.brute_force_locks],
                    ].map(([k, v]) => (
                      <div key={k} className="p-2.5 rounded-xl bg-[#F8F9FC] border">
                        <div className="text-[10px] text-[#6B7280]">{k}</div>
                        <div className="text-sm font-bold font-mono mt-0.5">{v}</div>
                      </div>
                    ))}
                  </div>

                  {(securityData.email_logs || []).length > 0 && (
                    <div className="overflow-x-auto pt-1">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="text-left text-[#6B7280] border-b border-[#E5E7EB]">
                            <th className="py-1.5 px-2">Time</th>
                            <th className="py-1.5 px-2">Recipient Email</th>
                            <th className="py-1.5 px-2">Category</th>
                            <th className="py-1.5 px-2">Mode</th>
                            <th className="py-1.5 px-2">Delivery Status</th>
                            <th className="py-1.5 px-2">OTP Outcome</th>
                            <th className="py-1.5 px-2">Attempts</th>
                          </tr>
                        </thead>
                        <tbody>
                          {securityData.email_logs.map((row) => (
                            <tr key={row.id} className="border-b border-[#E5E7EB]/40">
                              <td className="py-1.5 px-2 text-[#6B7280] whitespace-nowrap">{fmtDate(row.created_at)}</td>
                              <td className="py-1.5 px-2">{row.recipient_email || '—'}</td>
                              <td className="py-1.5 px-2">
                                <span className="px-1.5 py-0.5 rounded bg-[#F5F3FF] text-[#6D28D9] text-[10px] font-semibold">
                                  {row.category}
                                </span>
                              </td>
                              <td className="py-1.5 px-2 uppercase text-[10px]">{row.mode}</td>
                              <td className="py-1.5 px-2">
                                <span className={`px-2 py-0.5 rounded-full text-[10px] ${
                                  row.delivery_status === 'delivered'
                                    ? 'bg-emerald-50 text-emerald-700'
                                    : ['bounced', 'failed', 'error', 'quota_blocked'].includes(row.delivery_status)
                                    ? 'bg-rose-50 text-rose-700'
                                    : 'bg-[#F5F3FF] text-[#7C3AED]'
                                }`}>
                                  {row.delivery_status}
                                </span>
                                {row.error_detail && (
                                  <div className="text-[10px] text-rose-700 mt-0.5 max-w-xs truncate" title={row.error_detail}>
                                    {row.error_detail}
                                  </div>
                                )}
                              </td>
                              <td className="py-1.5 px-2">
                                {row.verification_outcome ? (
                                  <span className={`px-2 py-0.5 rounded-full text-[10px] ${
                                    row.verification_outcome === 'verified'
                                      ? 'bg-emerald-50 text-emerald-700'
                                      : ['locked', 'expired'].includes(row.verification_outcome)
                                      ? 'bg-rose-50 text-rose-700'
                                      : row.verification_outcome === 'failed_attempt'
                                      ? 'bg-amber-50 text-amber-800'
                                      : 'bg-[#E5E7EB]/60 text-[#374151]'
                                  }`}>
                                    {row.verification_outcome}
                                  </span>
                                ) : '—'}
                              </td>
                              <td className="py-1.5 px-2 font-mono">{row.attempts_count}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {securityData.suspicious_sources.length > 0 && (
                <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 space-y-2">
                  <h3 className="text-xs font-semibold text-amber-800 flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4" /> Repeated Auth Failure Sources (Last 24h, Salted IP Hash)
                  </h3>
                  <div className="grid sm:grid-cols-3 gap-2 text-xs">
                    {securityData.suspicious_sources.map((src) => (
                      <div key={src.ip_hash} className="p-2.5 rounded-xl bg-[#F8F9FC] border flex justify-between">
                        <span className="font-mono">{src.ip_hash}</span>
                        <span className="text-rose-700 font-semibold">{src.failures} failures</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="p-4 rounded-2xl bg-white border border-[#E5E7EB] overflow-x-auto">
                <h2 className="text-sm font-semibold mb-3 flex items-center gap-2"><ScanFace className="w-4 h-4 text-[#7C3AED]" /> Authentication, Liveness &amp; Anti-Spoofing Event Logs</h2>
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-left text-[#6B7280] border-b border-[#E5E7EB]">
                      <th className="py-2 pr-2">Time</th>
                      <th className="py-2 pr-2">User / Target</th>
                      <th className="py-2 pr-2">Event</th>
                      <th className="py-2 pr-2">Device</th>
                      <th className="py-2 pr-2">Sanitized Reason / Telemetry</th>
                      <th className="py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {securityData.results.map((e) => {
                      const isSpoof = String(e.action || '').includes('spoof');
                      const isSuccess = String(e.action || '') === 'auth.face_login' && e.status === 'success';
                      return (
                        <tr key={e.id} className="border-b border-[#E5E7EB]/50 align-top">
                          <td className="py-2 pr-2 text-[#6B7280] whitespace-nowrap">{fmtDate(e.created_at)}</td>
                          <td className="py-2 pr-2">{e.user_email}</td>
                          <td className="py-2 pr-2">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                              isSpoof
                                ? 'bg-rose-50 text-rose-700 border-rose-200'
                                : isSuccess
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : e.status === 'warning'
                                ? 'bg-amber-50 text-amber-800 border-amber-200'
                                : 'bg-[#F8F9FC] text-[#374151] border-[#E5E7EB]'
                            }`}>
                              {e.action}
                            </span>
                          </td>
                          <td className="py-2 pr-2 text-[11px] text-[#374151]">
                            {[e.browser, e.os, e.device_type].filter(Boolean).join(' · ') || '—'}
                          </td>
                          <td className="py-2 pr-2 font-mono text-[11px] text-[#6B7280] max-w-md break-words">{JSON.stringify(e.metadata)}</td>
                          <td className="py-2">{e.status_code}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {section === 'ai' && aiData && (
            <div className="space-y-6 max-w-7xl mx-auto">
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => triggerExport('ai_usage', 'csv')} className="px-3 py-1.5 rounded-xl border border-[#E5E7EB] text-xs inline-flex items-center gap-1"><Download className="w-3.5 h-3.5" /> CSV</button>
                <button type="button" onClick={() => triggerExport('ai_usage', 'xlsx')} className="px-3 py-1.5 rounded-xl border border-[#E5E7EB] text-xs inline-flex items-center gap-1"><FileSpreadsheet className="w-3.5 h-3.5" /> Excel</button>
              </div>

              <div className="grid lg:grid-cols-2 gap-6">
                <div className="p-5 rounded-2xl bg-white border border-[#E5E7EB] space-y-3">
                  <h2 className="text-sm font-semibold">AI Calls & Errors by Provider</h2>
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={aiData.by_provider}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
                        <XAxis dataKey="provider" stroke="#6B7280" fontSize={11} />
                        <YAxis stroke="#6B7280" fontSize={11} />
                        <Tooltip contentStyle={{ backgroundColor: "#FFFFFF", borderColor: "#E5E7EB", borderRadius: 12, fontSize: 12 }} />
                        <Bar dataKey="calls" fill="#7C3AED" radius={[6, 6, 0, 0]} />
                        <Bar dataKey="errors" fill="#f43f5e" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="p-5 rounded-2xl bg-white border border-[#E5E7EB] overflow-x-auto">
                  <h2 className="text-sm font-semibold mb-3">Top Models & Token Consumption</h2>
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="text-left text-[#6B7280] border-b border-[#E5E7EB]">
                        <th className="py-2">Model</th>
                        <th className="py-2">Calls</th>
                        <th className="py-2">Tokens</th>
                        <th className="py-2">Avg ms</th>
                      </tr>
                    </thead>
                    <tbody>
                      {aiData.by_model.map((m, idx) => (
                        <tr key={idx} className="border-b border-[#E5E7EB]/50">
                          <td className="py-2">{m.provider} · {m.model_id}</td>
                          <td className="py-2">{m.calls} ({m.errors} err)</td>
                          <td className="py-2 font-mono">{(m.tokens || 0).toLocaleString()}</td>
                          <td className="py-2">{Math.round(m.avg_ms || 0)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="p-5 rounded-2xl bg-white border border-[#E5E7EB] overflow-x-auto">
                <h2 className="text-sm font-semibold mb-3">Recent Provider / API Errors</h2>
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-left text-[#6B7280] border-b border-[#E5E7EB]">
                      <th className="py-2">Time</th>
                      <th className="py-2">User</th>
                      <th className="py-2">Provider / Endpoint</th>
                      <th className="py-2">Error Message</th>
                    </tr>
                  </thead>
                  <tbody>
                    {aiData.recent_errors.map((err) => (
                      <tr key={err.id} className="border-b border-[#E5E7EB]/50">
                        <td className="py-2 text-[#6B7280]">{fmtDate(err.created_at)}</td>
                        <td className="py-2">{err.user__email || 'system'}</td>
                        <td className="py-2">{err.provider} · {err.endpoint} ({err.status_code})</td>
                        <td className="py-2 text-rose-700">{err.error_message || 'Provider error'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {aiData.multilingual_analytics && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    {[
                      [t('admin.trackedCalls', 'Language-Tracked Calls'), aiData.multilingual_analytics.total_tracked || 0],
                      [t('admin.nonEnglish', 'Non-English Outputs'), aiData.multilingual_analytics.non_english_requests || 0],
                      [t('admin.translations', 'Translation Requests'), aiData.multilingual_analytics.translation_requests || 0],
                    ].map(([lbl, val]) => (
                      <div key={lbl} className="p-4 rounded-2xl bg-white border border-[#E5E7EB]">
                        <div className="text-[11px] text-[#6B7280]">{lbl}</div>
                        <div className="text-xl font-bold mt-1">{val}</div>
                      </div>
                    ))}
                  </div>

                  <div className="grid lg:grid-cols-2 gap-6">
                    <div className="p-5 rounded-2xl bg-white border border-[#E5E7EB] space-y-3">
                      <h2 className="text-sm font-semibold">{t('admin.requestedLanguages', 'Requested Output Languages')}</h2>
                      {aiData.multilingual_analytics.target_languages?.length ? (
                        <div className="h-56">
                          <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={aiData.multilingual_analytics.target_languages}>
                              <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
                              <XAxis dataKey="name" stroke="#6B7280" fontSize={11} />
                              <YAxis stroke="#6B7280" fontSize={11} />
                              <Tooltip contentStyle={{ backgroundColor: "#FFFFFF", borderColor: "#E5E7EB", borderRadius: 12, fontSize: 12 }} />
                              <Bar dataKey="calls" fill="#0EA5E9" radius={[6, 6, 0, 0]} />
                              <Bar dataKey="errors" fill="#f43f5e" radius={[6, 6, 0, 0]} />
                            </BarChart>
                          </ResponsiveContainer>
                        </div>
                      ) : (
                        <p className="text-xs text-[#6B7280]">No language-tagged AI requests yet.</p>
                      )}
                    </div>

                    <div className="p-5 rounded-2xl bg-white border border-[#E5E7EB] overflow-x-auto">
                      <h2 className="text-sm font-semibold mb-3">{t('admin.detectedLanguages', 'Detected Input Languages & Model Performance')}</h2>
                      <div className="flex flex-wrap gap-1.5 mb-3">
                        {(aiData.multilingual_analytics.detected_languages || []).map((dl) => (
                          <span key={dl.detected_language} className="px-2 py-0.5 rounded-full text-[11px] bg-[#F5F3FF] text-[#6D28D9] border border-violet-500/25">
                            {dl.name}: {dl.calls}
                          </span>
                        ))}
                      </div>
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="text-left text-[#6B7280] border-b border-[#E5E7EB]">
                            <th className="py-2">Language</th>
                            <th className="py-2">Provider / Model</th>
                            <th className="py-2">Calls</th>
                            <th className="py-2">Avg ms</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(aiData.multilingual_analytics.model_performance || []).map((row, i) => (
                            <tr key={i} className="border-b border-[#E5E7EB]/50">
                              <td className="py-2">{row.language_name} ({row.target_language})</td>
                              <td className="py-2">{row.provider} · {row.model_id}</td>
                              <td className="py-2">{row.calls} ({row.errors} err)</td>
                              <td className="py-2">{Math.round(row.avg_ms || 0)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {aiData.web_search_analytics && (
                <div className="space-y-4 pt-2 border-t border-[#E5E7EB]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold flex items-center gap-2">
                      <Globe className="w-4 h-4 text-[#7C3AED]" /> Universal Real-Time Web Search &amp; Grounding Monitor
                    </h2>
                    <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                      Free-Tier Only · Paid APIs: {aiData.web_search_analytics.config?.enable_paid_apis ? 'ON' : 'BLOCKED'}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
                    {[
                      ['Total Web Searches', aiData.web_search_analytics.total_searches || 0],
                      ['Live News Queries', aiData.web_search_analytics.news_searches || 0],
                      ['Outdated Filtered', aiData.web_search_analytics.rejected_outdated_total || 0],
                      ['Cache Hit Rate', `${aiData.web_search_analytics.mem_cache_stats?.hit_rate_pct ?? aiData.web_search_analytics.db_cache_hit_rate_pct ?? 0}%`],
                      ['Avg Search Latency', `${aiData.web_search_analytics.avg_duration_ms || 0} ms`],
                      ['Failed Searches', aiData.web_search_analytics.failed_searches || 0],
                    ].map(([lbl, val]) => (
                      <div key={lbl} className="p-4 rounded-2xl bg-white border border-[#E5E7EB]">
                        <div className="text-[11px] text-[#6B7280]">{lbl}</div>
                        <div className="text-xl font-bold mt-1">{val}</div>
                      </div>
                    ))}
                  </div>

                  {Array.isArray(aiData.web_search_analytics.by_news_category) && aiData.web_search_analytics.by_news_category.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="text-[#6B7280] text-[11px]">News Categories:</span>
                      {aiData.web_search_analytics.by_news_category.map((row) => (
                        <span
                          key={row.news_category}
                          className="px-2.5 py-1 rounded-full bg-[#F8F9FC] border border-[#E5E7EB] text-[11px]"
                        >
                          {row.news_category}: <strong>{row.searches}</strong>
                          {row.rejected > 0 ? <span className="text-amber-800 ml-1">({row.rejected} stale blocked)</span> : null}
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="grid lg:grid-cols-2 gap-6">
                    <div className="p-5 rounded-2xl bg-white border border-[#E5E7EB] space-y-3">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-[#6B7280]">Provider Health, Quotas &amp; Circuit Breakers</h3>
                      <div className="space-y-2 text-xs">
                        <div className="flex justify-between p-2 rounded-lg bg-[#F8F9FC] border border-[#E5E7EB]">
                          <span>Google Search Grounding (Today)</span>
                          <span className="font-mono text-[#7C3AED]">
                            {aiData.web_search_analytics.quotas?.google_grounding_today || 0} / {aiData.web_search_analytics.quotas?.google_grounding_daily_limit || 450}
                          </span>
                        </div>
                        <div className="flex justify-between p-2 rounded-lg bg-[#F8F9FC] border border-[#E5E7EB]">
                          <span>Tavily Free Tier (Today)</span>
                          <span className="font-mono text-[#6D28D9]">
                            {aiData.web_search_analytics.quotas?.tavily_today || 0} / {aiData.web_search_analytics.quotas?.tavily_daily_limit || 30}
                          </span>
                        </div>
                        {Object.entries(aiData.web_search_analytics.circuit_breakers || {}).map(([pname, cb]) => (
                          <div key={pname} className="flex justify-between p-2 rounded-lg bg-[#F8F9FC] border border-[#E5E7EB]">
                            <span className="font-medium">{pname}</span>
                            <span className={cb.state === 'open' ? 'text-rose-700' : 'text-emerald-700'}>
                              {cb.state.toUpperCase()} ({cb.total_ok} ok / {cb.total_err} err)
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="p-5 rounded-2xl bg-white border border-[#E5E7EB] overflow-x-auto">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-[#6B7280] mb-3">Search Usage by AI Model</h3>
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="text-left text-[#6B7280] border-b border-[#E5E7EB]">
                            <th className="py-2">Model</th>
                            <th className="py-2">Searches</th>
                            <th className="py-2">Avg Sources</th>
                            <th className="py-2">Errors</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(aiData.web_search_analytics.by_model || []).map((row, idx) => (
                            <tr key={idx} className="border-b border-[#E5E7EB]/50">
                              <td className="py-2">{row.model_id}</td>
                              <td className="py-2 font-mono">{row.searches}</td>
                              <td className="py-2">{Number(row.avg_sources || 0).toFixed(1)}</td>
                              <td className="py-2 text-rose-700">{row.errors}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {aiData.web_search_analytics.image_search_analytics && (
                    <div className="p-5 rounded-2xl bg-white border border-[#E5E7EB] space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-[#6B7280]">
                          Visual Discovery &amp; Image Search Usage
                        </h3>
                        <span className="text-[11px] text-[#6B7280]">
                          Keyless Providers: DDGS Images · Openverse · Wikimedia Commons
                        </span>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5 text-xs">
                        {[
                          ['Image Searches', aiData.web_search_analytics.image_search_analytics.total_image_searches || 0],
                          ['Similar Lookups', aiData.web_search_analytics.image_search_analytics.similar_image_searches || 0],
                          ['Successful', aiData.web_search_analytics.image_search_analytics.successful_searches || 0],
                          ['Cache Hits', aiData.web_search_analytics.image_search_analytics.cache_hits || 0],
                          ['Avg Latency', `${aiData.web_search_analytics.image_search_analytics.avg_duration_ms || 0} ms`],
                          ['Failed', aiData.web_search_analytics.image_search_analytics.failed_searches || 0],
                        ].map(([lbl, val]) => (
                          <div key={lbl} className="p-3 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB]">
                            <div className="text-[11px] text-[#6B7280]">{lbl}</div>
                            <div className="text-base font-bold mt-0.5 text-[#111827]">{val}</div>
                          </div>
                        ))}
                      </div>
                          {Array.isArray(aiData.web_search_analytics.image_search_analytics.recent_errors) &&
                        aiData.web_search_analytics.image_search_analytics.recent_errors.length > 0 && (
                          <div className="space-y-1 pt-1">
                            <div className="text-[11px] font-medium text-rose-700">Sanitized Image Search Errors</div>
                            {aiData.web_search_analytics.image_search_analytics.recent_errors.slice(0, 5).map((err) => (
                              <div key={err.id} className="text-[11px] px-2.5 py-1.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 flex justify-between gap-2">
                                <span className="truncate">{err.intent} · {err.provider_used}: {err.error_message || 'No valid images'}</span>
                                <span className="shrink-0 font-mono">{err.duration_ms}ms</span>
                              </div>
                            ))}
                          </div>
                        )}
                    </div>
                  )}

                  {Array.isArray(aiData.web_search_analytics.recent_diagnostics) &&
                    aiData.web_search_analytics.recent_diagnostics.length > 0 && (
                      <div className="p-5 rounded-2xl bg-white border border-[#E5E7EB] overflow-x-auto space-y-3">
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-[#6B7280]">
                          Recent Search, Grounding &amp; Rendering Diagnostics
                        </h3>
                        <table className="w-full text-xs">
                          <thead>
                            <tr className="text-left text-[#6B7280] border-b border-[#E5E7EB]">
                              <th className="py-2 pr-2">Intent</th>
                              <th className="py-2 pr-2">Providers</th>
                              <th className="py-2 pr-2">Google Grounding</th>
                              <th className="py-2 pr-2">Valid / Stale</th>
                              <th className="py-2 pr-2">Cards / Context</th>
                              <th className="py-2 pr-2">Latency</th>
                              <th className="py-2">Outcome</th>
                            </tr>
                          </thead>
                          <tbody>
                            {aiData.web_search_analytics.recent_diagnostics.slice(0, 12).map((d) => {
                              const det = d.diagnostics_detail || {};
                              const gStat = det.grounding_status || 'not_attempted';
                              const gHttp = det.grounding_http_status ? ` (HTTP ${det.grounding_http_status})` : '';
                              return (
                                <tr key={d.id} className="border-b border-[#E5E7EB]/50">
                                  <td className="py-2 pr-2 font-medium text-[#111827]">{d.intent}</td>
                                  <td className="py-2 pr-2 text-[#4B5563] max-w-[160px] truncate">{d.provider_used || 'none'}</td>
                                  <td className="py-2 pr-2 text-[11px]">
                                    <span className={gStat === 'eligible_ok' ? 'text-emerald-700 font-semibold' : 'text-[#6B7280]'}>
                                      {gStat}{gHttp}
                                    </span>
                                  </td>
                                  <td className="py-2 pr-2 font-mono">{d.source_count} / {d.rejected_count}</td>
                                  <td className="py-2 pr-2 text-[11px] text-[#4B5563]">
                                    {(det.rich_card_types || []).join(', ') || 'text'} · {det.context_chars || 0}c
                                  </td>
                                  <td className="py-2 pr-2 font-mono">{d.duration_ms} ms</td>
                                  <td className="py-2">
                                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${d.success ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-rose-50 text-rose-700 border border-rose-200'}`}>
                                      {det.validation_outcome || (d.success ? 'ok' : 'failed')}
                                    </span>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                </div>
              )}

              {aiData.assistant_aggregates && (
                <div className="space-y-3 pt-2 border-t border-[#E5E7EB]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold">Personal Life Assistant Aggregate Telemetry (Privacy-Safe)</h2>
                    <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-[#F5F3FF] text-[#6D28D9] border border-[#DDD6FE]">
                      Private memories/journals/goals remain inaccessible to admins
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                    {[
                      ['Active Memories (Total)', aiData.assistant_aggregates.total_memories || 0],
                      ['Memory Opt-In Users', aiData.assistant_aggregates.memory_enabled_users || 0],
                      ['Planned / Completed Tasks', `${aiData.assistant_aggregates.total_tasks || 0} / ${aiData.assistant_aggregates.completed_tasks || 0}`],
                      ['Goals & Habits Tracked', `${aiData.assistant_aggregates.total_goals || 0} / ${aiData.assistant_aggregates.total_habits || 0}`],
                      ['Reminders Scheduled / Sent', `${aiData.assistant_aggregates.scheduled_reminders || 0} / ${aiData.assistant_aggregates.reminder_deliveries || 0}`],
                    ].map(([lbl, val]) => (
                      <div key={lbl} className="p-4 rounded-2xl bg-white border border-[#E5E7EB]">
                        <div className="text-[11px] text-[#6B7280]">{lbl}</div>
                        <div className="text-lg font-bold mt-1">{val}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {aiData.memory_health && (
                <div className="space-y-3 pt-2 border-t border-[#E5E7EB]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold">Memory System Health (Operational Only)</h2>
                    <span className={`text-[11px] px-2.5 py-0.5 rounded-full border font-medium ${
                      aiData.memory_health.db_connected
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-rose-50 text-rose-700 border-rose-200'
                    }`}>
                      DB {aiData.memory_health.db_connected ? `Connected (${aiData.memory_health.db_vendor}, ${aiData.memory_health.db_latency_ms}ms)` : 'Disconnected'}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
                    {[
                      ['Memories', aiData.memory_health.totals?.active_memories ?? 0],
                      ['Embeddings', aiData.memory_health.totals?.memory_embeddings ?? 0],
                      ['Sources', aiData.memory_health.totals?.memory_sources ?? 0],
                      ['Versions', aiData.memory_health.totals?.memory_versions ?? 0],
                      ['Conversations', aiData.memory_health.totals?.conversations ?? 0],
                      ['Temp Chats', aiData.memory_health.totals?.temporary_conversations ?? 0],
                    ].map(([lbl, val]) => (
                      <div key={lbl} className="p-3.5 rounded-2xl bg-white border border-[#E5E7EB]">
                        <div className="text-[11px] text-[#6B7280]">{lbl}</div>
                        <div className="text-lg font-bold mt-1">{val}</div>
                      </div>
                    ))}
                  </div>
                  {Array.isArray(aiData.memory_health.recent_errors) && aiData.memory_health.recent_errors.length > 0 && (
                    <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 space-y-1.5 text-xs">
                      <div className="font-semibold text-rose-800">Recent Sanitized Memory Pipeline Errors</div>
                      {aiData.memory_health.recent_errors.slice(0, 5).map((e, i) => (
                        <div key={i} className="flex flex-wrap justify-between gap-2 text-[11px] text-rose-700">
                          <span>{e.operation} ({e.provider_used || 'unknown'}): {e.error_message}</span>
                          <span>{e.created_at ? new Date(e.created_at).toLocaleString() : ''}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {section === 'api_health' && apiHealth && (
            <div className="space-y-6 max-w-7xl mx-auto">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-[#111827]">Centralized API Health &amp; Model Verification</h2>
                  <p className="text-xs text-[#6B7280]">
                    Strict zero-cost free-tier enforcement · Keys are masked and never exposed outside backend environment variables.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={!!testingScopeKey}
                    onClick={() => runApiHealthTest('all')}
                    className="px-4 py-2 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 transition"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${testingScopeKey === 'all' ? 'animate-spin' : ''}`} />
                    {testingScopeKey === 'all' ? 'Testing All APIs…' : 'Test All APIs'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                {[
                  ['Configured Providers', apiHealth.summary?.configured_providers ?? 0],
                  ['Operational Providers', apiHealth.summary?.operational_providers ?? 0],
                  ['Selectable Free Models', apiHealth.summary?.selectable_models ?? 0],
                  ['Blocked / Deprecated', apiHealth.summary?.blocked_models ?? 0],
                  ['Total Tracked Models', apiHealth.summary?.total_models ?? 0],
                ].map(([lbl, val]) => (
                  <div key={lbl} className="p-4 rounded-2xl bg-white border border-[#E5E7EB]">
                    <div className="text-[11px] text-[#6B7280]">{lbl}</div>
                    <div className="text-2xl font-bold mt-1">{val}</div>
                  </div>
                ))}
              </div>

              {probeSummary?.tested?.length > 0 && (
                <div className="p-4 rounded-2xl bg-[#F8F9FC] border border-[#E5E7EB] space-y-2">
                  <div className="text-xs font-semibold text-[#111827]">Latest Live Generation Probe Results</div>
                  <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs">
                    {probeSummary.tested.map((item, idx) => (
                      <div key={`${item.provider}-${item.model_id}-${idx}`} className="p-2.5 rounded-xl bg-white border border-[#E5E7EB] flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-medium truncate">{item.provider} · {item.model_id}</div>
                          <div className={`text-[11px] truncate ${item.ok ? 'text-emerald-700' : 'text-rose-700'}`}>
                            {item.ok ? `Passed (${item.latency_ms} ms) · "${item.sample}"` : `${item.status}: ${item.error}`}
                          </div>
                        </div>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-medium shrink-0 ${item.ok ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-rose-50 text-rose-700 border border-rose-200'}`}>
                          {item.ok ? 'PASS' : 'FAIL'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
                {(apiHealth.providers || []).map((p) => {
                  const busyProv = testingScopeKey === `provider:${p.id}`;
                  const statusTone =
                    p.status === 'operational'
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : p.status === 'unavailable'
                      ? 'bg-rose-50 text-rose-700 border-rose-200'
                      : p.status === 'disabled'
                      ? 'bg-[#F3F4F6] text-[#6B7280] border-[#E5E7EB]'
                      : 'bg-amber-50 text-amber-800 border-amber-200';
                  return (
                    <div key={p.id} className="p-4 rounded-2xl bg-white border border-[#E5E7EB] flex flex-col justify-between gap-3">
                      <div className="space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="text-sm font-semibold text-[#111827]">{p.name}</div>
                            <div className="text-[11px] font-mono text-[#6B7280]">{p.key_env}: {p.masked_key}</div>
                          </div>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase border ${statusTone}`}>
                            {p.status}
                          </span>
                        </div>
                        <div className="text-[11px] text-[#6B7280]">{p.status_reason}</div>
                        <div className="grid grid-cols-2 gap-2 text-[11px] pt-1">
                          <div className="p-2 rounded-lg bg-[#F8F9FC] border border-[#E5E7EB]">
                            <span className="text-[#6B7280]">Selectable:</span>{' '}
                            <strong className="text-[#111827]">{p.selectable_models}/{p.total_models}</strong>
                          </div>
                          <div className="p-2 rounded-lg bg-[#F8F9FC] border border-[#E5E7EB]">
                            <span className="text-[#6B7280]">Avg Latency:</span>{' '}
                            <strong className="text-[#111827]">{p.avg_latency_ms} ms</strong>
                          </div>
                          <div className="p-2 rounded-lg bg-[#F8F9FC] border border-[#E5E7EB]">
                            <span className="text-[#6B7280]">Calls / Err:</span>{' '}
                            <strong className="text-[#111827]">{p.calls} / {p.errors}</strong>
                          </div>
                          <div className="p-2 rounded-lg bg-[#F8F9FC] border border-[#E5E7EB]">
                            <span className="text-[#6B7280]">Tokens:</span>{' '}
                            <strong className="text-[#111827]">{(p.tokens || 0).toLocaleString()}</strong>
                          </div>
                        </div>
                        {p.quota_info && Object.keys(p.quota_info).length > 0 && (
                          <div className="text-[11px] font-mono text-[#6D28D9] bg-[#F5F3FF] border border-[#DDD6FE] rounded-lg px-2.5 py-1.5">
                            Free Tier: {String(p.quota_info.is_free_tier ?? true)} · Usage: {p.quota_info.usage ?? 0} · Limit: {p.quota_info.limit ?? 'Free'}
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        disabled={!p.enabled || !!testingScopeKey}
                        onClick={() => runApiHealthTest('provider', p.id)}
                        className="w-full py-1.5 px-3 rounded-xl border border-[#E5E7EB] hover:border-[#7C3AED] bg-[#F8F9FC] hover:bg-white text-xs font-medium text-[#111827] disabled:opacity-50 inline-flex items-center justify-center gap-1.5 transition"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${busyProv ? 'animate-spin' : ''}`} />
                        {busyProv ? `Testing ${p.name}…` : 'Test API'}
                      </button>
                    </div>
                  );
                })}
              </div>

              {apiHealth.auxiliary?.length > 0 && (
                <div className="p-5 rounded-2xl bg-white border border-[#E5E7EB] space-y-3">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[#6B7280]">Auxiliary Services (Email OTP, OAuth, Search Grounding)</h3>
                  <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                    {apiHealth.auxiliary.map((aux) => (
                      <div key={aux.id} className="p-3 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-[#111827]">{aux.name}</span>
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-medium border ${
                            aux.status === 'operational'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : aux.status === 'unconfigured' || aux.status === 'disabled'
                              ? 'bg-[#F3F4F6] text-[#6B7280] border-[#E5E7EB]'
                              : 'bg-rose-50 text-rose-700 border-rose-200'
                          }`}>
                            {aux.status}
                          </span>
                        </div>
                        <div className="font-mono text-[10px] text-[#6B7280]">{aux.masked_key}</div>
                        <div className="text-[11px] text-[#374151]">{aux.detail || '—'}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="p-5 rounded-2xl bg-white border border-[#E5E7EB] space-y-3 overflow-x-auto">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-[#111827]">Discovered &amp; Verified Free-Tier Model Registry</h3>
                  <select
                    value={apiFilterProvider}
                    onChange={(e) => setApiFilterProvider(e.target.value)}
                    className="h-8 px-3 rounded-lg bg-[#F8F9FC] border border-[#E5E7EB] text-xs"
                  >
                    <option value="all">All Providers</option>
                    {(apiHealth.providers || []).map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </select>
                </div>
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-left text-[#6B7280] border-b border-[#E5E7EB]">
                      <th className="py-2 pr-3">Provider / Model</th>
                      <th className="py-2 pr-3">Status</th>
                      <th className="py-2 pr-3">Capabilities &amp; Ctx</th>
                      <th className="py-2 pr-3">Stats (OK / Fail · ms)</th>
                      <th className="py-2 pr-3">Last Verified / Error</th>
                      <th className="py-2 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(apiHealth.models || [])
                      .filter((m) => apiFilterProvider === 'all' || m.provider === apiFilterProvider)
                      .map((m) => {
                        const rowBusy = testingScopeKey === `model:${m.provider}::${m.model_id}`;
                        const badgeCls =
                          m.status === 'operational'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : m.status === 'rate_limited'
                            ? 'bg-amber-50 text-amber-800 border-amber-200'
                            : m.status === 'untested' || m.status === 'disabled'
                            ? 'bg-[#F3F4F6] text-[#6B7280] border-[#E5E7EB]'
                            : 'bg-rose-50 text-rose-700 border-rose-200';
                        return (
                          <tr key={`${m.provider}::${m.model_id}`} className="border-b border-[#E5E7EB]/60 align-top">
                            <td className="py-2.5 pr-3">
                              <div className="font-semibold text-[#111827]">{m.model_id}</div>
                              <div className="text-[11px] text-[#6B7280]">{m.provider_name}</div>
                            </td>
                            <td className="py-2.5 pr-3 space-y-1">
                              <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold border ${badgeCls}`}>
                                {m.status}
                              </span>
                              <div className="text-[10px] text-[#6B7280]">
                                {m.available_for_selection ? 'Selectable' : 'Blocked'}
                              </div>
                            </td>
                            <td className="py-2.5 pr-3">
                              <div className="flex flex-wrap gap-1 mb-1">
                                {m.supports_streaming && <span className="px-1.5 py-0.5 rounded bg-[#F5F3FF] text-[#6D28D9] text-[10px]">stream</span>}
                                {m.supports_multimodal && <span className="px-1.5 py-0.5 rounded bg-sky-50 text-sky-700 text-[10px]">vision</span>}
                                {m.supports_tools && <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 text-[10px]">tools</span>}
                              </div>
                              <div className="text-[10px] text-[#6B7280] font-mono">
                                {m.context_window ? `${Number(m.context_window).toLocaleString()} ctx` : '—'}
                              </div>
                            </td>
                            <td className="py-2.5 pr-3 font-mono text-[11px]">
                              <div>{m.success_count} ok / {m.failure_count} err</div>
                              <div className="text-[#6B7280]">{m.last_latency_ms || 0} ms · {(m.recent_tokens || 0).toLocaleString()} tok</div>
                            </td>
                            <td className="py-2.5 pr-3 max-w-xs">
                              <div className="text-[10px] text-[#6B7280]">
                                {m.last_checked_at ? `Checked: ${fmtDate(m.last_checked_at)}` : 'Not yet probed'}
                              </div>
                              {m.last_error && (
                                <div className="text-[11px] text-rose-700 truncate" title={m.last_error}>{m.last_error}</div>
                              )}
                            </td>
                            <td className="py-2.5 text-right">
                              <button
                                type="button"
                                disabled={!!testingScopeKey}
                                onClick={() => runApiHealthTest('model', m.provider, m.model_id)}
                                className="px-2.5 py-1 rounded-lg border border-[#E5E7EB] hover:border-[#7C3AED] bg-white text-[11px] font-medium disabled:opacity-50 inline-flex items-center gap-1"
                              >
                                <RefreshCw className={`w-3 h-3 ${rowBusy ? 'animate-spin' : ''}`} />
                                Test Model
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {section === 'files' && filesData && (
            <div className="space-y-6 max-w-7xl mx-auto">
              <div className="flex justify-between items-center flex-wrap gap-2">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 flex-1">
                  {[
                    ['Chat Attachments', filesData.summary.chat_attachments],
                    ['Knowledge Docs', filesData.summary.knowledge_documents],
                    ['Scanned OCR Pages', filesData.summary.scanned_ocr_files],
                    ['Downloads & Exports', filesData.summary.downloads_and_exports],
                  ].map(([l, v]) => (
                    <div key={l} className="p-4 rounded-2xl bg-white border border-[#E5E7EB]">
                      <div className="text-[11px] text-[#6B7280]">{l}</div>
                      <div className="text-xl font-bold mt-1">{v}</div>
                    </div>
                  ))}
                </div>
                <div className="flex gap-2">
                  <button type="button" onClick={() => triggerExport('files', 'csv')} className="px-3 py-1.5 rounded-xl border border-[#E5E7EB] text-xs inline-flex items-center gap-1"><Download className="w-3.5 h-3.5" /> CSV</button>
                  <button type="button" onClick={() => triggerExport('files', 'xlsx')} className="px-3 py-1.5 rounded-xl border border-[#E5E7EB] text-xs inline-flex items-center gap-1"><FileSpreadsheet className="w-3.5 h-3.5" /> Excel</button>
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-white border border-[#E5E7EB] overflow-x-auto">
                <p className="text-[11px] text-[#6B7280] mb-3">
                  Privacy Guarantee: Only file metadata (name, extension, MIME, byte size, page count, OCR flag) is exposed; extracted text and file bytes are never displayed here. Total storage: {fmtBytes(filesData.summary.total_bytes)}.
                </p>
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-left text-[#6B7280] border-b border-[#E5E7EB]">
                      <th className="py-2">Filename</th>
                      <th className="py-2">User</th>
                      <th className="py-2">Type / Size</th>
                      <th className="py-2">Pages / OCR</th>
                      <th className="py-2">Uploaded</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filesData.chat_files.map((f) => (
                      <tr key={f.id} className="border-b border-[#E5E7EB]/50">
                        <td className="py-2 font-medium">{f.filename}</td>
                        <td className="py-2">{f.user_email}</td>
                        <td className="py-2">{f.kind} ({f.ext}) · {fmtBytes(f.file_size)}</td>
                        <td className="py-2">{f.page_count}p {f.is_scanned ? '· OCR' : ''}</td>
                        <td className="py-2 text-[#6B7280]">{fmtDate(f.created_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {section === 'devices' && (
            <div className="space-y-4 max-w-7xl mx-auto">
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
                {[
                  ['Mobile Users', devicesActivity.kpis?.mobile_users ?? 0, Smartphone, 'text-[#7C3AED]'],
                  ['Desktop Users', devicesActivity.kpis?.desktop_users ?? 0, Monitor, 'text-[#7C3AED]'],
                  ['Tablet Users', devicesActivity.kpis?.tablet_users ?? 0, Tablet, 'text-indigo-400'],
                  ['Active Sessions', devicesActivity.kpis?.active_sessions ?? 0, Laptop, 'text-emerald-400'],
                  ['New Devices (7d)', devicesActivity.kpis?.new_devices ?? 0, ShieldCheck, 'text-amber-400'],
                  ['Suspicious Logins (7d)', devicesActivity.kpis?.suspicious_logins ?? 0, AlertTriangle, 'text-rose-400'],
                ].map(([label, val, IconCmp, color]) => (
                  <div key={label} className="p-3.5 rounded-2xl bg-white border border-[#E5E7EB]">
                    <div className="flex items-center justify-between text-[11px] text-[#6B7280] mb-1">
                      <span>{label}</span>
                      <IconCmp className={`w-3.5 h-3.5 ${color}`} />
                    </div>
                    <div className="text-lg font-bold">{val}</div>
                  </div>
                ))}
              </div>

              <div className="p-4 rounded-2xl bg-white border border-[#E5E7EB] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      ['logins', 'Login History'],
                      ['devices', 'Recognized Devices'],
                      ['sessions', 'Active & Past Sessions'],
                    ].map(([tid, label]) => (
                      <button
                        key={tid}
                        type="button"
                        onClick={() => { setDevicesTab(tid); setDevPage(1); }}
                        className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition ${
                          devicesTab === tid
                            ? 'bg-[#F5F3FF] border-[#7C3AED] text-[#6D28D9] font-semibold'
                            : 'bg-[#F8F9FC] border-[#E5E7EB] text-[#6B7280] hover:text-[#111827]'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    <button type="button" onClick={() => triggerExport(devicesTab === 'devices' ? 'devices' : 'logins', 'csv')} className="px-3 py-1.5 rounded-xl border border-[#E5E7EB] text-xs inline-flex items-center gap-1">
                      <Download className="w-3.5 h-3.5" /> CSV
                    </button>
                    <button type="button" onClick={() => triggerExport(devicesTab === 'devices' ? 'devices' : 'logins', 'xlsx')} className="px-3 py-1.5 rounded-xl border border-[#E5E7EB] text-xs inline-flex items-center gap-1">
                      <FileSpreadsheet className="w-3.5 h-3.5" /> Excel
                    </button>
                    <button type="button" onClick={() => loadSectionData()} className="p-1.5 rounded-xl border border-[#E5E7EB]" title="Refresh">
                      <RefreshCw className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-8 gap-2 text-xs">
                  <input
                    type="text"
                    placeholder="User email, name, model..."
                    value={devFilters.q}
                    onChange={(e) => { setDevFilters({ ...devFilters, q: e.target.value }); setDevPage(1); }}
                    className="col-span-2 px-2.5 py-1.5 rounded-xl bg-[#F8F9FC] border"
                  />
                  <select value={devFilters.device_type} onChange={(e) => { setDevFilters({ ...devFilters, device_type: e.target.value }); setDevPage(1); }} className="px-2 py-1.5 rounded-xl bg-[#F8F9FC] border">
                    <option value="">All Types</option>
                    <option value="Desktop">Desktop</option>
                    <option value="Mobile">Mobile</option>
                    <option value="Tablet">Tablet</option>
                    <option value="API / Client">API / Client</option>
                    <option value="Unknown">Unknown</option>
                  </select>
                  <select value={devFilters.os} onChange={(e) => { setDevFilters({ ...devFilters, os: e.target.value }); setDevPage(1); }} className="px-2 py-1.5 rounded-xl bg-[#F8F9FC] border">
                    <option value="">All OS</option>
                    {(devicesActivity.filter_options?.os || []).map((o) => <option key={o} value={o}>{o}</option>)}
                  </select>
                  <select value={devFilters.browser} onChange={(e) => { setDevFilters({ ...devFilters, browser: e.target.value }); setDevPage(1); }} className="px-2 py-1.5 rounded-xl bg-[#F8F9FC] border">
                    <option value="">All Browsers</option>
                    {(devicesActivity.filter_options?.browsers || []).map((b) => <option key={b} value={b}>{b}</option>)}
                  </select>
                  <select value={devFilters.auth_method} onChange={(e) => { setDevFilters({ ...devFilters, auth_method: e.target.value }); setDevPage(1); }} className="px-2 py-1.5 rounded-xl bg-[#F8F9FC] border">
                    <option value="">All Auth Methods</option>
                    <option value="password">Password</option>
                    <option value="email_otp">Email OTP</option>
                    <option value="google">Google</option>
                    <option value="face_recognition">Face ID</option>
                    <option value="passkey">Passkey</option>
                  </select>
                  <select value={devFilters.session_status} onChange={(e) => { setDevFilters({ ...devFilters, session_status: e.target.value }); setDevPage(1); }} className="px-2 py-1.5 rounded-xl bg-[#F8F9FC] border">
                    <option value="">All Session States</option>
                    <option value="active">Active</option>
                    <option value="logged_out">Logged Out</option>
                    <option value="revoked">Revoked</option>
                    <option value="expired">Expired</option>
                  </select>
                  {devicesTab === 'logins' ? (
                    <select value={devFilters.outcome} onChange={(e) => { setDevFilters({ ...devFilters, outcome: e.target.value }); setDevPage(1); }} className="px-2 py-1.5 rounded-xl bg-[#F8F9FC] border">
                      <option value="">All Outcomes</option>
                      <option value="success">Success</option>
                      <option value="failed">Failed</option>
                      <option value="suspicious">Suspicious</option>
                      <option value="new_device">New Device</option>
                      <option value="blocked">Blocked</option>
                    </select>
                  ) : (
                    <input
                      type="date"
                      value={devFilters.date_from}
                      onChange={(e) => { setDevFilters({ ...devFilters, date_from: e.target.value }); setDevPage(1); }}
                      className="px-2 py-1.5 rounded-xl bg-[#F8F9FC] border"
                    />
                  )}
                </div>

                <div className="text-[11px] text-[#6B7280]">
                  Device specs reflect unverified client-reported headers &amp; User-Agent Client Hints. Restricted browser models/versions display cleanly as Not Available or Unknown.
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="text-left text-[#6B7280] border-b border-[#E5E7EB]">
                        <th className="py-2 pr-3">User</th>
                        <th className="py-2 pr-3">Device Specs (Unverified Client Info)</th>
                        <th className="py-2 pr-3">OS &amp; Browser</th>
                        <th className="py-2 pr-3">Auth / Outcome</th>
                        <th className="py-2 pr-3">Location / Screen</th>
                        <th className="py-2 pr-3">Timeline</th>
                        <th className="py-2">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(devicesActivity.results || []).length === 0 ? (
                        <tr><td colSpan={7} className="py-6 text-center text-[#6B7280]">No matching device or login activity records.</td></tr>
                      ) : (devicesActivity.results || []).map((row) => {
                        const DevIcon = row.device_category === 'Mobile' ? Smartphone : row.device_category === 'Tablet' ? Tablet : Monitor;
                        const modelStr = [row.device_brand, row.device_model].filter((x) => x && x !== 'Not Available').join(' ');
                        return (
                          <tr key={`${devicesTab}-${row.id}`} className="border-b border-[#E5E7EB]/50 align-top">
                            <td className="py-2.5 pr-3">
                              {row.user_id ? (
                                <button type="button" onClick={() => setSelectedUserId(row.user_id)} className="text-left text-[#6D28D9] hover:underline font-medium">
                                  <div>{row.user_name || row.user_email}</div>
                                  <div className="text-[10px] text-[#6B7280] font-normal">{row.user_email}</div>
                                </button>
                              ) : (
                                <span className="text-[#6B7280]">{row.user_email || 'Anonymous'}</span>
                              )}
                            </td>
                            <td className="py-2.5 pr-3">
                              <div className="flex items-center gap-1.5 font-medium">
                                <DevIcon className="w-3.5 h-3.5 text-[#7C3AED] shrink-0" />
                                <span>{row.device_category || 'Unknown'}</span>
                              </div>
                              <div className="text-[11px] text-[#6B7280]">{modelStr || 'Model Not Available'}</div>
                              {row.device_id && <div className="text-[10px] font-mono text-[#6B7280]">ID: {row.device_id.slice(0, 12)}…</div>}
                            </td>
                            <td className="py-2.5 pr-3">
                              <div>{row.os_name || 'Unknown'} {row.os_version && row.os_version !== 'Not Available' ? row.os_version : ''}</div>
                              <div className="text-[11px] text-[#6B7280]">{row.browser_name || 'Unknown'} {row.browser_version && row.browser_version !== 'Not Available' ? row.browser_version : ''}</div>
                            </td>
                            <td className="py-2.5 pr-3">
                              {devicesTab === 'devices' ? (
                                <div>
                                  <span className="px-2 py-0.5 rounded-full bg-[#F5F3FF] text-[#7C3AED] text-[10px] font-medium">
                                    {row.login_count} login(s)
                                  </span>
                                  <div className="text-[10px] text-[#6B7280] mt-1">{row.active_sessions} active</div>
                                </div>
                              ) : (
                                <div className="space-y-1">
                                  <div className="flex flex-wrap gap-1">
                                    <span className="px-1.5 py-0.5 rounded bg-[#F5F3FF] text-[#6D28D9] text-[10px] uppercase">{(row.auth_method || '').replace('_', ' ')}</span>
                                    <span className={`px-1.5 py-0.5 rounded text-[10px] uppercase ${
                                      (row.outcome === 'success' || row.status === 'active')
                                        ? 'bg-emerald-50 text-emerald-700'
                                        : (row.is_suspicious || row.status === 'revoked' || row.outcome === 'failed')
                                          ? 'bg-rose-50 text-rose-700'
                                          : 'bg-[#F3F4F6] text-[#374151]'
                                    }`}>
                                      {row.status || row.outcome}
                                    </span>
                                  </div>
                                  {row.is_new_device && <div className="text-[10px] text-amber-800">New Device</div>}
                                  {row.is_suspicious && <div className="text-[10px] text-rose-700">{row.suspicious_reason || 'Suspicious Signal'}</div>}
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 pr-3">
                              <div>{row.approx_location || 'Undisclosed / Proxy'}</div>
                              <div className="text-[10px] text-[#6B7280]">{row.screen_resolution || 'Not Available'} · {row.browser_language || 'Unknown'}</div>
                              <div className="text-[10px] text-[#6B7280]">{row.timezone || 'UTC'}</div>
                            </td>
                            <td className="py-2.5 pr-3 text-[11px] text-[#6B7280] whitespace-nowrap">
                              {devicesTab === 'devices' ? (
                                <>
                                  <div>First: {fmtDate(row.first_login_at)}</div>
                                  <div>Last: {fmtDate(row.last_login_at)}</div>
                                </>
                              ) : (
                                <>
                                  <div>In: {fmtDate(row.login_at)}</div>
                                  {row.last_active_at && <div>Seen: {fmtDate(row.last_active_at)}</div>}
                                  {row.logout_at && <div>Out: {fmtDate(row.logout_at)}</div>}
                                </>
                              )}
                            </td>
                            <td className="py-2.5">
                              <div className="flex flex-col gap-1 items-start">
                                {devicesTab === 'sessions' && row.status === 'active' && !row.is_current && (
                                  <button
                                    type="button"
                                    onClick={() => handleRevokeTrackedSession(row.id)}
                                    className="px-2 py-0.5 rounded-lg border border-rose-200 text-rose-700 hover:bg-rose-50 text-[10px]"
                                  >
                                    Revoke Session
                                  </button>
                                )}
                                {row.user_id && (
                                  <button
                                    type="button"
                                    onClick={() => handleForceLogoutUser(row.user_id, row.user_email)}
                                    className="px-2 py-0.5 rounded-lg border border-amber-200 text-amber-800 hover:bg-amber-50 text-[10px] inline-flex items-center gap-1"
                                  >
                                    <LogOut className="w-3 h-3" /> Force Logout
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {devicesActivity.pagination?.total_pages > 1 && (
                  <div className="flex items-center justify-between text-xs pt-2">
                    <span className="text-[#6B7280]">
                      Page {devicesActivity.pagination.page} of {devicesActivity.pagination.total_pages} ({devicesActivity.pagination.total} records)
                    </span>
                    <div className="flex gap-2">
                      <button type="button" disabled={devPage <= 1} onClick={() => setDevPage((p) => p - 1)} className="px-3 py-1 rounded-lg border border-[#E5E7EB] disabled:opacity-40">Prev</button>
                      <button type="button" disabled={devPage >= devicesActivity.pagination.total_pages} onClick={() => setDevPage((p) => p + 1)} className="px-3 py-1 rounded-lg border border-[#E5E7EB] disabled:opacity-40">Next</button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {section === 'locations' && (
            <div className="space-y-6 max-w-7xl mx-auto">
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                {[
                  ['Location Events', locationsData.summary?.total_records ?? 0, 'Consent & status logs'],
                  ['Shared Granted', locationsData.summary?.granted_count ?? 0, `${locationsData.summary?.sharing_rate_pct ?? 0}% share rate`],
                  ['Denied / Withdrawn', locationsData.summary?.denied_count ?? 0, 'No IP bypass performed'],
                  ['Skipped / Unavailable', (locationsData.summary?.skipped_count ?? 0) + (locationsData.summary?.unavailable_count ?? 0), 'Non-blocking sign-in'],
                  ['Countries / Cities', `${locationsData.summary?.unique_countries ?? 0} / ${locationsData.summary?.unique_cities ?? 0}`, 'Distinct granted regions'],
                  ['Unusual Alerts', locationsData.summary?.unusual_alerts_count ?? 0, 'Advisory geographic shifts'],
                ].map(([lbl, val, sub]) => (
                  <div key={lbl} className="p-4 rounded-2xl bg-white border border-[#E5E7EB]">
                    <div className="text-[11px] text-[#6B7280]">{lbl}</div>
                    <div className="text-xl font-bold mt-1 text-[#111827]">{val}</div>
                    <div className="text-[10px] text-[#6B7280] mt-0.5">{sub}</div>
                  </div>
                ))}
              </div>

              <div className="p-4 sm:p-5 rounded-2xl bg-white border border-[#E5E7EB] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold text-[#111827] flex items-center gap-2">
                      <MapPin className="w-4 h-4 text-[#7C3AED]" /> Interactive Consented Login Map
                    </h2>
                    <p className="text-[11px] text-[#6B7280]">
                      Displays approximate city-level markers by default using OpenStreetMap. Browser coordinates are advisory security signals, not proof of identity.
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <button type="button" onClick={() => triggerExport('login_locations', 'csv')} className="px-3 py-1.5 rounded-xl border border-[#E5E7EB] hover:border-[#7C3AED] text-xs inline-flex items-center gap-1">
                      <Download className="w-3.5 h-3.5" /> CSV
                    </button>
                    <button type="button" onClick={() => triggerExport('login_locations', 'xlsx')} className="px-3 py-1.5 rounded-xl border border-[#E5E7EB] hover:border-[#7C3AED] text-xs inline-flex items-center gap-1">
                      <FileSpreadsheet className="w-3.5 h-3.5" /> Excel
                    </button>
                  </div>
                </div>
                <LoginLocationsMap markers={locationsData.map_markers || []} height={330} />
              </div>

              <div className="grid lg:grid-cols-3 gap-4">
                {[
                  ['Top Countries', locationsData.by_country || [], (r) => `${r.country}${r.country_code ? ` (${r.country_code})` : ''}`],
                  ['Top States / Regions', locationsData.by_state || [], (r) => `${r.state}${r.country ? `, ${r.country}` : ''}`],
                  ['Top Cities', locationsData.by_city || [], (r) => `${r.city}${r.state ? `, ${r.state}` : ''}`],
                ].map(([heading, rows, labelFn]) => (
                  <div key={heading} className="p-4 rounded-2xl bg-white border border-[#E5E7EB] space-y-2.5">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-[#6B7280]">{heading}</h3>
                    {rows.length === 0 ? (
                      <div className="text-xs text-[#6B7280] py-4 text-center">No granted city/country records yet.</div>
                    ) : (
                      <div className="space-y-1.5 text-xs">
                        {rows.slice(0, 8).map((row, idx) => (
                          <div key={idx} className="flex items-center justify-between gap-2 p-2 rounded-lg bg-[#F8F9FC] border border-[#E5E7EB]">
                            <span className="truncate font-medium text-[#111827]">{labelFn(row)}</span>
                            <span className="px-2 py-0.5 rounded-full bg-[#F5F3FF] text-[#6D28D9] font-mono text-[11px] shrink-0">{row.logins}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              <div className="p-4 sm:p-5 rounded-2xl bg-white border border-[#E5E7EB] space-y-4">
                <div className="flex flex-wrap gap-2 items-center text-xs">
                  <input
                    value={locFilters.q}
                    onChange={(e) => {
                      setLocFilters({ ...locFilters, q: e.target.value });
                      setLocPage(1);
                    }}
                    placeholder="Filter user, city, state, country…"
                    className="flex-1 min-w-[180px] px-3 py-1.5 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB]"
                  />
                  <select
                    value={locFilters.consent_status}
                    onChange={(e) => {
                      setLocFilters({ ...locFilters, consent_status: e.target.value });
                      setLocPage(1);
                    }}
                    className="px-2.5 py-1.5 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB]"
                  >
                    <option value="">All Permission Status</option>
                    <option value="granted">Granted</option>
                    <option value="denied">Denied</option>
                    <option value="skipped">Skipped</option>
                    <option value="unavailable">Unavailable</option>
                    <option value="timeout">Timeout</option>
                  </select>
                  <select
                    value={locFilters.device_type}
                    onChange={(e) => {
                      setLocFilters({ ...locFilters, device_type: e.target.value });
                      setLocPage(1);
                    }}
                    className="px-2.5 py-1.5 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB]"
                  >
                    <option value="">All Devices</option>
                    <option value="Desktop">Desktop</option>
                    <option value="Mobile">Mobile</option>
                    <option value="Tablet">Tablet</option>
                  </select>
                  <select
                    value={locFilters.auth_method}
                    onChange={(e) => {
                      setLocFilters({ ...locFilters, auth_method: e.target.value });
                      setLocPage(1);
                    }}
                    className="px-2.5 py-1.5 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB]"
                  >
                    <option value="">All Auth Methods</option>
                    <option value="password">Password</option>
                    <option value="email_otp">Email OTP</option>
                    <option value="google">Google</option>
                    <option value="face_recognition">Face ID</option>
                    <option value="passkey">Passkey</option>
                  </select>
                  <input
                    type="date"
                    value={locFilters.date_from}
                    onChange={(e) => {
                      setLocFilters({ ...locFilters, date_from: e.target.value });
                      setLocPage(1);
                    }}
                    className="px-2.5 py-1.5 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB]"
                  />
                  <input
                    type="date"
                    value={locFilters.date_to}
                    onChange={(e) => {
                      setLocFilters({ ...locFilters, date_to: e.target.value });
                      setLocPage(1);
                    }}
                    className="px-2.5 py-1.5 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB]"
                  />
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="text-left text-[#6B7280] border-b border-[#E5E7EB]">
                        <th className="py-2 pr-3">User</th>
                        <th className="py-2 pr-3">Location &amp; Coordinates</th>
                        <th className="py-2 pr-3">Consent / Precision</th>
                        <th className="py-2 pr-3">Device &amp; Auth</th>
                        <th className="py-2">Captured / Logged</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(locationsData.results || []).length === 0 ? (
                        <tr>
                          <td colSpan={5} className="py-8 text-center text-[#6B7280]">
                            No login location records matching the current filters.
                          </td>
                        </tr>
                      ) : (
                        locationsData.results.map((loc) => (
                          <tr key={loc.id} className="border-b border-[#E5E7EB]/60 hover:bg-[#F8F9FC]/60">
                            <td className="py-2.5 pr-3">
                              <button type="button" onClick={() => setSelectedUserId(loc.user_id)} className="text-[#6D28D9] hover:underline font-semibold text-left">
                                {loc.user_name || loc.user_email}
                              </button>
                              <div className="text-[11px] text-[#6B7280]">{loc.user_email}</div>
                            </td>
                            <td className="py-2.5 pr-3">
                              <div className="font-medium text-[#111827] flex items-center gap-1.5 flex-wrap">
                                <span>{loc.display_location || (loc.consent_status === 'granted' ? 'Coordinates captured' : 'Location not shared')}</span>
                                {loc.is_unusual_location && (
                                  <span className="px-1.5 py-0.5 rounded bg-rose-50 border border-rose-200 text-rose-700 text-[10px] font-semibold">
                                    Unusual
                                  </span>
                                )}
                              </div>
                              {loc.latitude !== null && loc.longitude !== null && (
                                <div className="text-[11px] text-[#6B7280] font-mono">
                                  {loc.latitude}, {loc.longitude}
                                  {loc.accuracy_meters != null ? ` (±${Math.round(loc.accuracy_meters)}m)` : ''}
                                  {loc.postal_code ? ` · ${loc.postal_code}` : ''}
                                </div>
                              )}
                              {loc.unusual_reason && (
                                <div className="text-[10px] text-rose-700">{loc.unusual_reason}</div>
                              )}
                            </td>
                            <td className="py-2.5 pr-3">
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                                  loc.consent_status === 'granted'
                                    ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                                    : loc.consent_status === 'denied'
                                    ? 'bg-rose-50 border-rose-200 text-rose-700'
                                    : 'bg-amber-50 border-amber-200 text-amber-800'
                                }`}
                              >
                                {loc.consent_status.toUpperCase()}
                              </span>
                              <div className="text-[10px] text-[#6B7280] mt-0.5">
                                {loc.precision_level} · browser: {loc.permission_state}
                              </div>
                            </td>
                            <td className="py-2.5 pr-3 text-[#374151]">
                              <div>{loc.device_category} · {loc.browser_name} / {loc.os_name}</div>
                              <div className="text-[10px] text-[#6B7280] uppercase">{loc.auth_method.replace('_', ' ')}</div>
                            </td>
                            <td className="py-2.5 text-[11px] text-[#6B7280]">
                              {fmtDate(loc.captured_at || loc.created_at)}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                {locationsData.pagination?.total_pages > 1 && (
                  <div className="flex items-center justify-between text-xs pt-2">
                    <span className="text-[#6B7280]">
                      Page {locationsData.pagination.page} of {locationsData.pagination.total_pages} ({locationsData.pagination.total} records)
                    </span>
                    <div className="flex gap-2">
                      <button type="button" disabled={locPage <= 1} onClick={() => setLocPage((p) => p - 1)} className="px-3 py-1 rounded-lg border border-[#E5E7EB] disabled:opacity-40">Prev</button>
                      <button type="button" disabled={locPage >= locationsData.pagination.total_pages} onClick={() => setLocPage((p) => p + 1)} className="px-3 py-1 rounded-lg border border-[#E5E7EB] disabled:opacity-40">Next</button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {section === 'interviews' && (
            <AdminInterviewsSection onSelectUser={(uid) => setSelectedUserId(uid)} />
          )}

          {section === 'voice' && (
            <AdminVoiceSection onSelectUser={(uid) => setSelectedUserId(uid)} />
          )}

          {section === 'sessions' && (
            <div className="p-4 rounded-2xl bg-white border border-[#E5E7EB] max-w-7xl mx-auto overflow-x-auto">
              <h2 className="text-sm font-semibold mb-3">Live User Sessions ({sessionsData.results.length})</h2>
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-[#6B7280] border-b border-[#E5E7EB]">
                    <th className="py-2">User</th>
                    <th className="py-2">Client / Location</th>
                    <th className="py-2">Last Path</th>
                    <th className="py-2">Duration / Status</th>
                    <th className="py-2">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {sessionsData.results.map((sess) => (
                    <tr key={sess.id} className="border-b border-[#E5E7EB]/50">
                      <td className="py-2">
                        <button type="button" onClick={() => setSelectedUserId(sess.user_id)} className="text-[#6D28D9] hover:underline font-medium">
                          {sess.user_email}
                        </button>
                      </td>
                      <td className="py-2">{sess.browser} · {sess.os} ({sess.device_type}) · {sess.approx_location}</td>
                      <td className="py-2 font-mono text-[11px]">{sess.last_path || '/'}</td>
                      <td className="py-2">
                        {Math.round(sess.duration_seconds / 60)}m ·{' '}
                        <span className={sess.is_online ? 'text-emerald-700' : 'text-[#6B7280]'}>
                          {sess.is_online ? 'Online' : 'Idle'}
                        </span>
                      </td>
                      <td className="py-2">
                        {sess.is_current ? (
                          <span className="text-[11px] text-[#7C3AED]">Current Admin Session</span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleRevokeSession(sess.id)}
                            className="px-2.5 py-1 rounded-lg border border-rose-200 text-rose-700 hover:bg-rose-50 text-[11px]"
                          >
                            Revoke
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {section === 'audit' && (
            <div className="space-y-4 max-w-7xl mx-auto">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleVerifyAuditChain}
                    className="px-4 py-2 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <ShieldCheck className="w-4 h-4" /> Verify SHA-256 Tamper-Resistance Chain
                  </button>
                  {auditVerify && (
                    <span className={`px-3 py-1.5 rounded-xl text-xs font-medium border ${
                      auditVerify.valid
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                        : 'bg-rose-50 border-rose-200 text-rose-700'
                    }`}>
                      {auditVerify.valid
                        ? `Verified Intact (${auditVerify.checked_count} entries)`
                        : `Chain Broken at Entry #${auditVerify.broken_id}`}
                    </span>
                  )}
                </div>
                <div className="flex gap-2">
                  <button type="button" onClick={() => triggerExport('audit', 'csv')} className="px-3 py-1.5 rounded-xl border border-[#E5E7EB] text-xs inline-flex items-center gap-1"><Download className="w-3.5 h-3.5" /> CSV</button>
                  <button type="button" onClick={() => triggerExport('audit', 'xlsx')} className="px-3 py-1.5 rounded-xl border border-[#E5E7EB] text-xs inline-flex items-center gap-1"><FileSpreadsheet className="w-3.5 h-3.5" /> Excel</button>
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-white border border-[#E5E7EB] overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-left text-[#6B7280] border-b border-[#E5E7EB]">
                      <th className="py-2">ID</th>
                      <th className="py-2">Actor</th>
                      <th className="py-2">Action</th>
                      <th className="py-2">Target</th>
                      <th className="py-2">Hash Chain</th>
                      <th className="py-2">Time</th>
                    </tr>
                  </thead>
                  <tbody>
                    {auditData.results.map((a) => (
                      <tr key={a.id} className="border-b border-[#E5E7EB]/50">
                        <td className="py-2 font-mono">#{a.id}</td>
                        <td className="py-2">{a.actor_email} ({a.actor_role})</td>
                        <td className="py-2 font-semibold text-[#6D28D9]">{a.action}</td>
                        <td className="py-2">{a.target_label || '—'}</td>
                        <td className="py-2 font-mono text-[10px] text-[#6B7280]">{a.prev_hash} → {a.entry_hash}</td>
                        <td className="py-2 text-[#6B7280]">{fmtDate(a.created_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {section === 'settings' && settingsData && (
            <div className="space-y-6 max-w-5xl mx-auto">
              <div className="p-5 rounded-2xl bg-white border border-[#E5E7EB] space-y-4">
                <h2 className="text-sm font-semibold">Feature Availability & Security Toggles</h2>
                <div className="grid sm:grid-cols-3 gap-3">
                  {[
                    ['feature_chat', 'AI Chat'],
                    ['feature_agents', 'AI Agents'],
                    ['feature_arena', 'Model Arena'],
                    ['feature_research', 'Research Workspace'],
                    ['feature_knowledge', 'Knowledge Base / RAG'],
                    ['feature_prompts', 'Prompt Library'],
                    ['feature_voice', 'Voice Input & TTS'],
                    ['feature_web_search', 'Universal Live Web Search'],
                    ['feature_face_auth', 'Camera Face Auth'],
                    ['feature_passkeys', 'WebAuthn Passkeys'],
                    ['feature_registration', 'New Registrations'],
                    ['require_admin_2fa', 'Recommend/Enforce 2FA Policy'],
                    ['maintenance_mode', 'Maintenance Mode'],
                  ].map(([key, label]) => {
                    const active = Boolean(settingsData[key]);
                    const isDanger = key === 'maintenance_mode';
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => handleToggleSetting(key)}
                        className={`p-3 rounded-xl border text-left text-xs flex items-center justify-between transition ${
                          active
                            ? (isDanger
                                ? 'bg-rose-50 border-rose-200 text-rose-800'
                                : 'bg-emerald-50 border-emerald-200 text-emerald-800')
                            : 'bg-[#F8F9FC] border-[#E5E7EB] text-[#6B7280]'
                        }`}
                      >
                        <span>{isDanger ? `${label} (Blocks Users)` : label}</span>
                        <span className="font-semibold">{active ? 'ON' : 'OFF'}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <form onSubmit={handleSaveNumericSettings} className="p-5 rounded-2xl bg-white border border-[#E5E7EB] space-y-4">
                <h2 className="text-sm font-semibold">Global AI Usage Limits & Data Retention</h2>
                <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                  <div>
                    <label className="text-[#6B7280] block mb-1">Daily AI Requests / User</label>
                    <input type="number" value={settingsData.default_daily_ai_requests} onChange={(e) => setSettingsData({ ...settingsData, default_daily_ai_requests: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-[#F8F9FC] border" />
                  </div>
                  <div>
                    <label className="text-[#6B7280] block mb-1">Daily Token Budget / User</label>
                    <input type="number" value={settingsData.default_daily_tokens} onChange={(e) => setSettingsData({ ...settingsData, default_daily_tokens: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-[#F8F9FC] border" />
                  </div>
                  <div>
                    <label className="text-[#6B7280] block mb-1">Activity Retention (Days)</label>
                    <input type="number" value={settingsData.activity_retention_days} onChange={(e) => setSettingsData({ ...settingsData, activity_retention_days: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-[#F8F9FC] border" />
                  </div>
                  <div>
                    <label className="text-[#6B7280] block mb-1">Device &amp; Login Retention (Days)</label>
                    <input type="number" value={settingsData.device_retention_days ?? 180} onChange={(e) => setSettingsData({ ...settingsData, device_retention_days: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-[#F8F9FC] border" />
                  </div>
                  <div>
                    <label className="text-[#6B7280] block mb-1">Location Retention (Days)</label>
                    <input type="number" value={settingsData.location_retention_days ?? 90} onChange={(e) => setSettingsData({ ...settingsData, location_retention_days: e.target.value })} className="w-full px-3 py-2 rounded-xl bg-[#F8F9FC] border" />
                  </div>
                </div>
                <div className="flex flex-wrap gap-3">
                  <button type="submit" className="px-4 py-2 rounded-xl bg-violet-600 text-white text-xs font-semibold">
                    Save Limits & Retention
                  </button>
                  <button type="button" onClick={handleRetentionPurge} className="px-4 py-2 rounded-xl border border-amber-200 text-amber-800 text-xs font-semibold">
                    Run Retention Purge Now
                  </button>
                </div>
              </form>

              <div className="p-5 rounded-2xl bg-white border border-[#E5E7EB] space-y-4">
                <h2 className="text-sm font-semibold flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-[#7C3AED]" /> Administrator Two-Factor Authentication (TOTP)
                </h2>
                {authState.two_factor_enabled ? (
                  <form onSubmit={handleDisable2FA} className="space-y-3">
                    <div className="text-xs text-emerald-700 flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4" /> TOTP Two-Factor Authentication is ACTIVE on your admin account.
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <input type="password" required value={disablePw} onChange={(e) => setDisablePw(e.target.value)} placeholder="Confirm admin password to disable 2FA" className="px-3 py-2 rounded-xl bg-[#F8F9FC] border text-xs" />
                      <button type="submit" className="px-4 py-2 rounded-xl border border-rose-200 text-rose-700 text-xs font-semibold">Disable 2FA</button>
                    </div>
                  </form>
                ) : (
                  <div className="space-y-3">
                    {!totpSetup ? (
                      <button type="button" onClick={handleStart2FA} className="px-4 py-2 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs font-semibold">
                        Configure Authenticator App (2FA)
                      </button>
                    ) : (
                      <form onSubmit={handleEnable2FA} className="space-y-3 text-xs">
                        <div className="p-3 rounded-xl bg-[#F8F9FC] border space-y-1">
                          <div className="text-[#6B7280]">Add this secret key to Google Authenticator, Authy, or Microsoft Authenticator:</div>
                          <div className="font-mono text-sm font-bold text-[#7C3AED] select-all">{totpSetup.secret}</div>
                          <div className="text-[11px] text-[#6B7280] break-all">{totpSetup.otpauth_uri}</div>
                        </div>
                        <div className="flex gap-2">
                          <input type="text" required maxLength={6} value={totpCode} onChange={(e) => setTotpCode(e.target.value)} placeholder="Enter 6-digit code" className="px-3 py-2 rounded-xl bg-[#F8F9FC] border text-xs font-mono" />
                          <button type="submit" className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold">Verify & Enable 2FA</button>
                        </div>
                      </form>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </main>
      </div>

      {selectedUserId && (
        <AdminUserDrawer
          userId={selectedUserId}
          actorRole={authState.role}
          onClose={() => setSelectedUserId(null)}
          onUserMutated={() => loadSectionData()}
        />
      )}
    </div>
  );
}
