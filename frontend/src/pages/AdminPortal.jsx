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
  KeyRound,
  Laptop,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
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
  Sparkles,
  Tablet,
  Users,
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
import LanguageSelector from '../components/LanguageSelector';
import ProtectedImage from '../components/ProtectedImage';
import { useAuth } from '../context/AuthContext';
import { getUiLanguageMode, setUiLanguagePreference } from '../i18n';
import { api, rootHttp } from '../services/api';
import AdminAuthGate from './admin/AdminAuthGate';
import AdminUserDrawer from './admin/AdminUserDrawer';

const NAV = [
  { id: 'overview', labelKey: 'admin.nav.overview', defaultLabel: 'Overview', icon: LayoutDashboard },
  { id: 'users', labelKey: 'admin.nav.users', defaultLabel: 'User Management', icon: Users },
  { id: 'activity', labelKey: 'admin.nav.live', defaultLabel: 'Live Activity', icon: Activity },
  { id: 'security', labelKey: 'admin.nav.security', defaultLabel: 'Auth & Security', icon: ShieldAlert },
  { id: 'ai', labelKey: 'admin.nav.ai', defaultLabel: 'AI Analytics', icon: Sparkles },
  { id: 'files', labelKey: 'admin.nav.files', defaultLabel: 'File Uploads', icon: FileText },
  { id: 'devices', labelKey: 'admin.nav.devices', defaultLabel: 'Devices & Login Activity', icon: Smartphone },
  { id: 'sessions', labelKey: 'admin.nav.sessions', defaultLabel: 'Active Sessions', icon: Laptop },
  { id: 'audit', labelKey: 'admin.nav.audit', defaultLabel: 'System & Audit Trail', icon: ShieldCheck },
  { id: 'settings', labelKey: 'admin.nav.settings', defaultLabel: 'Platform Settings & 2FA', icon: Settings },
];

const PIE_COLORS = ['#8b5cf6', '#22d3ee', '#6366f1', '#10b981', '#f59e0b'];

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
  const [filesData, setFilesData] = useState(null);
  const [sessionsData, setSessionsData] = useState({ results: [], pagination: { page: 1, total: 0 } });
  const [devicesActivity, setDevicesActivity] = useState({ kpis: null, filter_options: { os: [], browsers: [], auth_methods: [] }, results: [], pagination: { page: 1, total_pages: 1, total: 0 } });
  const [devicesTab, setDevicesTab] = useState('logins');
  const [devFilters, setDevFilters] = useState({
    q: '', device_type: '', os: '', browser: '', auth_method: '', session_status: '', outcome: '', date_from: '', date_to: '',
  });
  const [devPage, setDevPage] = useState(1);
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
  }, [authState?.admin_session_verified, section, days, userPage, userQuery, userStatus, userRole, userOnline, actPage, actFilters, devicesTab, devPage, devFilters]);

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

  if (authLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#08090D] text-slate-300 text-sm gap-2">
        <Sparkles className="w-5 h-5 text-violet-400 animate-spin" /> {t('admin.verifying', 'Verifying administrator authorization…')}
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
    <div className="h-[100dvh] flex bg-[#08090D] text-slate-100 overflow-hidden">
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-black/60 z-30 lg:hidden"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      <aside
        className={`fixed lg:static inset-y-0 left-0 z-40 w-68 shrink-0 nexus-surface border-r border-[var(--border-color)] flex flex-col transition-transform duration-200 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full lg:hidden'
        }`}
      >
        <div className="p-4 border-b border-[var(--border-color)] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-violet-600 to-cyan-500 flex items-center justify-center">
              <Shield className="w-5 h-5 text-white" />
            </div>
            <div>
              <div className="text-sm font-bold tracking-tight">{t('admin.portalTitle', 'Nexus Admin')}</div>
              <div className="text-[10px] text-cyan-400 uppercase font-semibold">{t('admin.portalSub', '{{role}} Portal', { role: authState.role })}</div>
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
                    ? 'bg-gradient-to-r from-violet-600/25 to-indigo-600/15 text-white border border-violet-500/40'
                    : 'nexus-muted hover:text-white hover:bg-white/5'
                }`}
              >
                <Icon className={`w-4 h-4 ${active ? 'text-violet-400' : ''}`} />
                {t(item.labelKey, item.defaultLabel)}
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-[var(--border-color)] space-y-2 text-xs">
          <Link
            to="/app/chat"
            className="w-full px-3 py-2 rounded-xl border border-[var(--border-color)] hover:border-violet-500 flex items-center gap-2 nexus-muted hover:text-white"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> {t('admin.backWorkspace', 'Back to User Workspace')}
          </Link>
          <button
            type="button"
            onClick={handleAdminLogout}
            className="w-full px-3 py-2 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 flex items-center justify-center gap-1.5 font-medium"
          >
            <Lock className="w-3.5 h-3.5" /> {t('admin.lockSession', 'Lock Admin Session')}
          </button>
        </div>
      </aside>

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-14 shrink-0 px-4 nexus-surface border-b border-[var(--border-color)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setSidebarOpen((v) => !v)}
              className="p-2 rounded-lg border border-[var(--border-color)] hover:border-violet-500"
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
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                    : 'nexus-card border-[var(--border-color)] nexus-muted'
                }`}
              >
                <Radio className={`w-3 h-3 ${livePolling ? 'animate-pulse' : ''}`} />
                {livePolling ? 'Live 5s Polling' : 'Paused'}
              </button>
            )}
            <select
              value={days}
              onChange={(e) => setDays(Number(e.target.value))}
              className="text-xs px-2.5 py-1.5 rounded-lg nexus-card border border-[var(--border-color)]"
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
              className="p-2 rounded-lg border border-[var(--border-color)] hover:border-violet-500"
              aria-label="Refresh telemetry"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">
          {error && <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs">{error}</div>}
          {notice && <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs">{notice}</div>}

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
                  <div key={title} className="p-4 rounded-2xl nexus-card border border-[var(--border-color)]">
                    <div className="text-[11px] nexus-muted">{title}</div>
                    <div className="text-2xl font-bold mt-1">{val}</div>
                    <div className="text-[10px] text-cyan-400 mt-1">{sub}</div>
                  </div>
                ))}
              </div>

              <div className="grid lg:grid-cols-3 gap-6">
                <div className="lg:col-span-2 p-5 rounded-2xl nexus-card border border-[var(--border-color)] space-y-3">
                  <div className="flex items-center justify-between">
                    <h2 className="font-semibold text-sm">Platform Activity & AI Volume ({days}d)</h2>
                    <div className="flex gap-2">
                      <button type="button" onClick={() => triggerExport('activity', 'csv')} className="text-[11px] px-2.5 py-1 rounded-lg border border-[var(--border-color)] hover:border-violet-500 inline-flex items-center gap-1">
                        <Download className="w-3 h-3" /> CSV
                      </button>
                      <button type="button" onClick={() => triggerExport('activity', 'xlsx')} className="text-[11px] px-2.5 py-1 rounded-lg border border-[var(--border-color)] hover:border-cyan-500 inline-flex items-center gap-1">
                        <FileSpreadsheet className="w-3 h-3" /> Excel
                      </button>
                    </div>
                  </div>
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={overview.timeseries}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#252833" />
                        <XAxis dataKey="date" stroke="#94a3b8" fontSize={11} />
                        <YAxis stroke="#94a3b8" fontSize={11} />
                        <Tooltip />
                        <Area type="monotone" dataKey="events" stroke="#8b5cf6" fill="#8b5cf6" fillOpacity={0.22} name="Activity Events" />
                        <Area type="monotone" dataKey="ai_calls" stroke="#22d3ee" fill="#22d3ee" fillOpacity={0.18} name="AI Calls" />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="p-5 rounded-2xl nexus-card border border-[var(--border-color)] space-y-3">
                  <h2 className="font-semibold text-sm flex items-center gap-2">
                    <Cpu className="w-4 h-4 text-cyan-400" /> System Health
                  </h2>
                  <div className="space-y-2.5 text-xs">
                    <div className="p-3 rounded-xl nexus-surface border flex justify-between">
                      <span className="nexus-muted">Backend Memory (RSS)</span>
                      <span className="font-mono font-semibold">{overview.system.process_rss_mb} MB</span>
                    </div>
                    <div className="p-3 rounded-xl nexus-surface border flex justify-between">
                      <span className="nexus-muted">DB Query Latency</span>
                      <span className="font-mono font-semibold">{overview.system.db_latency_ms} ms ({overview.system.db_vendor})</span>
                    </div>
                    <div className="p-3 rounded-xl nexus-surface border flex justify-between">
                      <span className="nexus-muted">Face Recognition Engine</span>
                      <span className="font-semibold text-cyan-300">{overview.system.face_engine}</span>
                    </div>
                    <div className="p-3 rounded-xl nexus-surface border flex justify-between">
                      <span className="nexus-muted">Avg AI Response</span>
                      <span className="font-mono font-semibold">{s.avg_ai_latency_ms} ms</span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="grid lg:grid-cols-2 gap-6">
                <div className="p-5 rounded-2xl nexus-card border border-[var(--border-color)] space-y-3">
                  <h2 className="font-semibold text-sm">Top Features Used</h2>
                  <div className="h-56">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={overview.feature_usage}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#252833" />
                        <XAxis dataKey="feature" stroke="#94a3b8" fontSize={11} />
                        <YAxis stroke="#94a3b8" fontSize={11} />
                        <Tooltip />
                        <Bar dataKey="count" fill="#6366f1" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="p-5 rounded-2xl nexus-card border border-[var(--border-color)] space-y-3">
                  <h2 className="font-semibold text-sm">Device & Client Distribution</h2>
                  <div className="h-56">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie data={overview.device_breakdown} dataKey="count" nameKey="device_type" outerRadius={80} label>
                          {overview.device_breakdown.map((_, i) => (
                            <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                          ))}
                        </Pie>
                        <Tooltip />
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
                    <Search className="w-3.5 h-3.5 nexus-muted absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={userQuery}
                      onChange={(e) => {
                        setUserQuery(e.target.value);
                        setUserPage(1);
                      }}
                      placeholder="Search email or name…"
                      className="pl-9 pr-3 py-1.5 rounded-xl nexus-card border text-xs"
                    />
                  </div>
                  <select value={userStatus} onChange={(e) => { setUserStatus(e.target.value); setUserPage(1); }} className="px-2.5 py-1.5 rounded-xl nexus-card border text-xs">
                    <option value="">All Statuses</option>
                    <option value="active">Active</option>
                    <option value="suspended">Suspended</option>
                    <option value="deactivated">Deactivated</option>
                  </select>
                  <select value={userRole} onChange={(e) => { setUserRole(e.target.value); setUserPage(1); }} className="px-2.5 py-1.5 rounded-xl nexus-card border text-xs">
                    <option value="">All Roles</option>
                    <option value="user">User</option>
                    <option value="moderator">Moderator</option>
                    <option value="admin">Admin</option>
                    <option value="superadmin">SuperAdmin</option>
                  </select>
                  <select value={userOnline} onChange={(e) => { setUserOnline(e.target.value); setUserPage(1); }} className="px-2.5 py-1.5 rounded-xl nexus-card border text-xs">
                    <option value="">Online & Offline</option>
                    <option value="true">Online Now</option>
                    <option value="false">Offline</option>
                  </select>
                </div>

                <div className="flex gap-2">
                  <button type="button" onClick={() => triggerExport('users', 'csv')} className="px-3 py-1.5 rounded-xl border border-[var(--border-color)] hover:border-violet-500 text-xs inline-flex items-center gap-1.5">
                    <Download className="w-3.5 h-3.5" /> Export CSV
                  </button>
                  <button type="button" onClick={() => triggerExport('users', 'xlsx')} className="px-3 py-1.5 rounded-xl border border-[var(--border-color)] hover:border-cyan-500 text-xs inline-flex items-center gap-1.5">
                    <FileSpreadsheet className="w-3.5 h-3.5" /> Export Excel
                  </button>
                </div>
              </div>

              <div className="p-4 rounded-2xl nexus-card border border-[var(--border-color)] overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-left nexus-muted border-b border-[var(--border-color)]">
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
                        className="border-b border-[var(--border-color)]/50 hover:bg-violet-500/10 cursor-pointer transition"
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
                              <div className="w-9 h-9 rounded-full bg-white/5 border border-white/10 flex items-center justify-center text-xs font-semibold text-slate-300 shrink-0">
                                {(u.name || u.email || '?')[0].toUpperCase()}
                              </div>
                            )}
                            <div className="min-w-0">
                              <div className="font-semibold text-white truncate">
                                <span className="font-mono text-[10px] text-cyan-300 mr-1.5">#{u.id}</span>
                                {u.name || u.email}
                              </div>
                              <div className="text-[11px] nexus-muted truncate">{u.email}</div>
                            </div>
                          </div>
                        </td>
                        <td className="py-2.5 px-2">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${u.is_online ? 'bg-emerald-500/20 text-emerald-300' : 'bg-slate-500/20 text-slate-400'}`}>
                            {u.is_online ? 'Online' : 'Offline'}
                          </span>
                          {u.is_online && u.current_page && (
                            <div className="text-[10px] font-mono text-cyan-300 mt-0.5 truncate max-w-[160px]">{u.current_page}</div>
                          )}
                        </td>
                        <td className="py-2.5 px-2 capitalize">
                          <span className="font-medium text-violet-300">{u.role}</span> ·{' '}
                          <span className={u.account_status === 'active' ? 'text-emerald-300' : 'text-rose-300'}>{u.account_status}</span>
                        </td>
                        <td className="py-2.5 px-2 font-mono">{u.ai_requests} / {(u.tokens_consumed || 0).toLocaleString()}</td>
                        <td className="py-2.5 px-2 nexus-muted">{fmtDate(u.date_joined)}</td>
                        <td className="py-2.5 px-2 nexus-muted">{fmtDate(u.last_activity_at || u.last_login)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                {usersData.pagination.total_pages > 1 && (
                  <div className="flex items-center justify-between text-xs pt-3">
                    <button type="button" disabled={userPage <= 1} onClick={() => setUserPage((p) => p - 1)} className="px-3 py-1 rounded-lg border border-[var(--border-color)] disabled:opacity-40">Prev</button>
                    <span className="nexus-muted">Page {usersData.pagination.page} / {usersData.pagination.total_pages} ({usersData.pagination.total} users)</span>
                    <button type="button" disabled={userPage >= usersData.pagination.total_pages} onClick={() => setUserPage((p) => p + 1)} className="px-3 py-1 rounded-lg border border-[var(--border-color)] disabled:opacity-40">Next</button>
                  </div>
                )}
              </div>
            </div>
          )}

          {section === 'activity' && (
            <div className="space-y-4 max-w-7xl mx-auto">
              <div className="p-4 rounded-2xl nexus-card border border-[var(--border-color)] space-y-2.5">
                <div className="flex items-center justify-between">
                  <h2 className="text-xs font-semibold uppercase tracking-wider text-emerald-300 flex items-center gap-1.5">
                    <Radio className="w-3.5 h-3.5 animate-pulse" /> Active Users Right Now ({(activityData.active_users || []).length})
                  </h2>
                  <span className="text-[11px] nexus-muted">Updated every 5s via efficient polling</span>
                </div>
                {(activityData.active_users || []).length === 0 ? (
                  <div className="text-xs nexus-muted">No other users active in the last 5 minutes.</div>
                ) : (
                  <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {activityData.active_users.map((au, i) => (
                      <button
                        key={`${au.user_id}-${i}`}
                        type="button"
                        onClick={() => setSelectedUserId(au.user_id)}
                        className="p-3 rounded-xl nexus-surface border hover:border-cyan-400 text-left text-xs space-y-1 transition"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-white truncate">{au.user_name || au.user_email}</span>
                          <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px]">Live</span>
                        </div>
                        <div className="text-[11px] font-mono text-cyan-300 truncate">{au.last_path || '/app/chat'}</div>
                        <div className="text-[10px] nexus-muted">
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
                    className="px-3 py-1.5 rounded-xl nexus-card border text-xs"
                  />
                  <select
                    value={actFilters.category}
                    onChange={(e) => { setActFilters({ ...actFilters, category: e.target.value }); setActPage(1); }}
                    className="px-2.5 py-1.5 rounded-xl nexus-card border text-xs"
                  >
                    <option value="">All Categories</option>
                    {['auth', 'navigation', 'search', 'chat', 'agent', 'arena', 'research', 'knowledge', 'file', 'security', 'account', 'error', 'privacy'].map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                  <select
                    value={actFilters.status}
                    onChange={(e) => { setActFilters({ ...actFilters, status: e.target.value }); setActPage(1); }}
                    className="px-2.5 py-1.5 rounded-xl nexus-card border text-xs"
                  >
                    <option value="">All Statuses</option>
                    <option value="success">Success</option>
                    <option value="warning">Warning</option>
                    <option value="error">Error</option>
                  </select>
                  <input type="date" value={actFilters.date_from} onChange={(e) => setActFilters({ ...actFilters, date_from: e.target.value })} className="px-2.5 py-1.5 rounded-xl nexus-card border text-xs" />
                  <input type="date" value={actFilters.date_to} onChange={(e) => setActFilters({ ...actFilters, date_to: e.target.value })} className="px-2.5 py-1.5 rounded-xl nexus-card border text-xs" />
                </div>
                <div className="flex gap-2">
                  <button type="button" onClick={() => triggerExport('activity', 'csv')} className="px-3 py-1.5 rounded-xl border border-[var(--border-color)] text-xs inline-flex items-center gap-1"><Download className="w-3.5 h-3.5" /> CSV</button>
                  <button type="button" onClick={() => triggerExport('activity', 'xlsx')} className="px-3 py-1.5 rounded-xl border border-[var(--border-color)] text-xs inline-flex items-center gap-1"><FileSpreadsheet className="w-3.5 h-3.5" /> Excel</button>
                </div>
              </div>

              <div className="p-4 rounded-2xl nexus-card border border-[var(--border-color)] overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-left nexus-muted border-b border-[var(--border-color)]">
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
                      <tr key={ev.id} className="border-b border-[var(--border-color)]/50">
                        <td className="py-2 px-2 nexus-muted whitespace-nowrap">{fmtDate(ev.created_at)}</td>
                        <td className="py-2 px-2">
                          {ev.user_id ? (
                            <button type="button" onClick={() => setSelectedUserId(ev.user_id)} className="text-violet-300 hover:underline">
                              {ev.user_email}
                            </button>
                          ) : ev.user_email}
                        </td>
                        <td className="py-2 px-2">
                          <span className="px-1.5 py-0.5 rounded bg-violet-500/15 text-violet-300 text-[10px] mr-1.5 uppercase">{ev.category}</span>
                          <span className="font-medium">{ev.action}</span>
                        </td>
                        <td className="py-2 px-2 font-mono text-[11px]">{ev.path || ev.feature}</td>
                        <td className="py-2 px-2 nexus-muted">{ev.browser} / {ev.os} · {ev.approx_location}</td>
                        <td className="py-2 px-2">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] ${
                            ev.status === 'error' ? 'bg-rose-500/20 text-rose-300' : ev.status === 'warning' ? 'bg-amber-500/20 text-amber-300' : 'bg-emerald-500/20 text-emerald-300'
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
                  <div key={label} className="p-4 rounded-2xl nexus-card border border-[var(--border-color)]">
                    <div className="text-[11px] nexus-muted">{label}</div>
                    <div className="text-2xl font-bold mt-1">{val}</div>
                  </div>
                ))}
              </div>

              {securityData.face_performance && (
                <div className="p-4 rounded-2xl nexus-card border border-[var(--border-color)] space-y-3">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <h2 className="text-sm font-semibold flex items-center gap-2">
                      <Cpu className="w-4 h-4 text-violet-400" /> Face ID Pipeline Performance Telemetry ({securityData.face_performance.sample_count} measured scan(s))
                    </h2>
                    <span className="text-[11px] text-cyan-300 font-mono">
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
                      <div key={k} className="p-2.5 rounded-xl nexus-surface border">
                        <div className="text-[10px] nexus-muted">{k}</div>
                        <div className="text-sm font-bold font-mono mt-0.5">{v}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {securityData.email_summary && (
                <div className="p-4 rounded-2xl nexus-card border border-[var(--border-color)] space-y-3">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <h2 className="text-sm font-semibold flex items-center gap-2">
                      <Shield className="w-4 h-4 text-cyan-400" /> Resend Email Delivery, OTP &amp; Free-Tier Quota
                    </h2>
                    <div className="flex items-center gap-2 flex-wrap text-[11px]">
                      <span className="px-2 py-0.5 rounded bg-violet-500/15 text-violet-300 font-mono">
                        From: {securityData.email_summary.from_email}
                      </span>
                      <span className={`px-2 py-0.5 rounded font-semibold uppercase ${
                        securityData.email_summary.runtime_mode === 'production'
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : 'bg-amber-500/15 text-amber-300'
                      }`}>
                        Mode: {securityData.email_summary.runtime_mode}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-cyan-500/15 text-cyan-300 font-mono">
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
                      <div key={k} className="p-2.5 rounded-xl nexus-surface border">
                        <div className="text-[10px] nexus-muted">{k}</div>
                        <div className="text-sm font-bold font-mono mt-0.5">{v}</div>
                      </div>
                    ))}
                  </div>

                  {(securityData.email_logs || []).length > 0 && (
                    <div className="overflow-x-auto pt-1">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="text-left nexus-muted border-b border-[var(--border-color)]">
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
                            <tr key={row.id} className="border-b border-[var(--border-color)]/40">
                              <td className="py-1.5 px-2 nexus-muted whitespace-nowrap">{fmtDate(row.created_at)}</td>
                              <td className="py-1.5 px-2">{row.recipient_email || '—'}</td>
                              <td className="py-1.5 px-2">
                                <span className="px-1.5 py-0.5 rounded bg-violet-500/15 text-violet-300 text-[10px] font-semibold">
                                  {row.category}
                                </span>
                              </td>
                              <td className="py-1.5 px-2 uppercase text-[10px]">{row.mode}</td>
                              <td className="py-1.5 px-2">
                                <span className={`px-2 py-0.5 rounded-full text-[10px] ${
                                  row.delivery_status === 'delivered'
                                    ? 'bg-emerald-500/20 text-emerald-300'
                                    : ['bounced', 'failed', 'error', 'quota_blocked'].includes(row.delivery_status)
                                    ? 'bg-rose-500/20 text-rose-300'
                                    : 'bg-cyan-500/20 text-cyan-300'
                                }`}>
                                  {row.delivery_status}
                                </span>
                                {row.error_detail && (
                                  <div className="text-[10px] text-rose-300 mt-0.5 max-w-xs truncate" title={row.error_detail}>
                                    {row.error_detail}
                                  </div>
                                )}
                              </td>
                              <td className="py-1.5 px-2">
                                {row.verification_outcome ? (
                                  <span className={`px-2 py-0.5 rounded-full text-[10px] ${
                                    row.verification_outcome === 'verified'
                                      ? 'bg-emerald-500/20 text-emerald-300'
                                      : ['locked', 'expired'].includes(row.verification_outcome)
                                      ? 'bg-rose-500/20 text-rose-300'
                                      : row.verification_outcome === 'failed_attempt'
                                      ? 'bg-amber-500/20 text-amber-300'
                                      : 'bg-white/10 text-slate-300'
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
                  <h3 className="text-xs font-semibold text-amber-300 flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4" /> Repeated Auth Failure Sources (Last 24h, Salted IP Hash)
                  </h3>
                  <div className="grid sm:grid-cols-3 gap-2 text-xs">
                    {securityData.suspicious_sources.map((src) => (
                      <div key={src.ip_hash} className="p-2.5 rounded-xl nexus-surface border flex justify-between">
                        <span className="font-mono">{src.ip_hash}</span>
                        <span className="text-rose-300 font-semibold">{src.failures} failures</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="p-4 rounded-2xl nexus-card border border-[var(--border-color)] overflow-x-auto">
                <h2 className="text-sm font-semibold mb-3 flex items-center gap-2"><ScanFace className="w-4 h-4 text-cyan-400" /> Authentication & Face ID Event Logs</h2>
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-left nexus-muted border-b border-[var(--border-color)]">
                      <th className="py-2">Time</th>
                      <th className="py-2">User</th>
                      <th className="py-2">Event</th>
                      <th className="py-2">Details (Sanitized)</th>
                      <th className="py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {securityData.results.map((e) => (
                      <tr key={e.id} className="border-b border-[var(--border-color)]/50">
                        <td className="py-2 nexus-muted">{fmtDate(e.created_at)}</td>
                        <td className="py-2">{e.user_email}</td>
                        <td className="py-2 font-medium">{e.action}</td>
                        <td className="py-2 font-mono text-[11px] nexus-muted">{JSON.stringify(e.metadata)}</td>
                        <td className="py-2">{e.status_code}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {section === 'ai' && aiData && (
            <div className="space-y-6 max-w-7xl mx-auto">
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => triggerExport('ai_usage', 'csv')} className="px-3 py-1.5 rounded-xl border border-[var(--border-color)] text-xs inline-flex items-center gap-1"><Download className="w-3.5 h-3.5" /> CSV</button>
                <button type="button" onClick={() => triggerExport('ai_usage', 'xlsx')} className="px-3 py-1.5 rounded-xl border border-[var(--border-color)] text-xs inline-flex items-center gap-1"><FileSpreadsheet className="w-3.5 h-3.5" /> Excel</button>
              </div>

              <div className="grid lg:grid-cols-2 gap-6">
                <div className="p-5 rounded-2xl nexus-card border border-[var(--border-color)] space-y-3">
                  <h2 className="text-sm font-semibold">AI Calls & Errors by Provider</h2>
                  <div className="h-64">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={aiData.by_provider}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#252833" />
                        <XAxis dataKey="provider" stroke="#94a3b8" fontSize={11} />
                        <YAxis stroke="#94a3b8" fontSize={11} />
                        <Tooltip />
                        <Bar dataKey="calls" fill="#8b5cf6" radius={[6, 6, 0, 0]} />
                        <Bar dataKey="errors" fill="#f43f5e" radius={[6, 6, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="p-5 rounded-2xl nexus-card border border-[var(--border-color)] overflow-x-auto">
                  <h2 className="text-sm font-semibold mb-3">Top Models & Token Consumption</h2>
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="text-left nexus-muted border-b border-[var(--border-color)]">
                        <th className="py-2">Model</th>
                        <th className="py-2">Calls</th>
                        <th className="py-2">Tokens</th>
                        <th className="py-2">Avg ms</th>
                      </tr>
                    </thead>
                    <tbody>
                      {aiData.by_model.map((m, idx) => (
                        <tr key={idx} className="border-b border-[var(--border-color)]/50">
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

              <div className="p-5 rounded-2xl nexus-card border border-[var(--border-color)] overflow-x-auto">
                <h2 className="text-sm font-semibold mb-3">Recent Provider / API Errors</h2>
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-left nexus-muted border-b border-[var(--border-color)]">
                      <th className="py-2">Time</th>
                      <th className="py-2">User</th>
                      <th className="py-2">Provider / Endpoint</th>
                      <th className="py-2">Error Message</th>
                    </tr>
                  </thead>
                  <tbody>
                    {aiData.recent_errors.map((err) => (
                      <tr key={err.id} className="border-b border-[var(--border-color)]/50">
                        <td className="py-2 nexus-muted">{fmtDate(err.created_at)}</td>
                        <td className="py-2">{err.user__email || 'system'}</td>
                        <td className="py-2">{err.provider} · {err.endpoint} ({err.status_code})</td>
                        <td className="py-2 text-rose-300">{err.error_message || 'Provider error'}</td>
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
                      <div key={lbl} className="p-4 rounded-2xl nexus-card border border-[var(--border-color)]">
                        <div className="text-[11px] nexus-muted">{lbl}</div>
                        <div className="text-xl font-bold mt-1">{val}</div>
                      </div>
                    ))}
                  </div>

                  <div className="grid lg:grid-cols-2 gap-6">
                    <div className="p-5 rounded-2xl nexus-card border border-[var(--border-color)] space-y-3">
                      <h2 className="text-sm font-semibold">{t('admin.requestedLanguages', 'Requested Output Languages')}</h2>
                      {aiData.multilingual_analytics.target_languages?.length ? (
                        <div className="h-56">
                          <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={aiData.multilingual_analytics.target_languages}>
                              <CartesianGrid strokeDasharray="3 3" stroke="#252833" />
                              <XAxis dataKey="name" stroke="#94a3b8" fontSize={11} />
                              <YAxis stroke="#94a3b8" fontSize={11} />
                              <Tooltip />
                              <Bar dataKey="calls" fill="#22d3ee" radius={[6, 6, 0, 0]} />
                              <Bar dataKey="errors" fill="#f43f5e" radius={[6, 6, 0, 0]} />
                            </BarChart>
                          </ResponsiveContainer>
                        </div>
                      ) : (
                        <p className="text-xs nexus-muted">No language-tagged AI requests yet.</p>
                      )}
                    </div>

                    <div className="p-5 rounded-2xl nexus-card border border-[var(--border-color)] overflow-x-auto">
                      <h2 className="text-sm font-semibold mb-3">{t('admin.detectedLanguages', 'Detected Input Languages & Model Performance')}</h2>
                      <div className="flex flex-wrap gap-1.5 mb-3">
                        {(aiData.multilingual_analytics.detected_languages || []).map((dl) => (
                          <span key={dl.detected_language} className="px-2 py-0.5 rounded-full text-[11px] bg-violet-500/15 text-violet-300 border border-violet-500/25">
                            {dl.name}: {dl.calls}
                          </span>
                        ))}
                      </div>
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="text-left nexus-muted border-b border-[var(--border-color)]">
                            <th className="py-2">Language</th>
                            <th className="py-2">Provider / Model</th>
                            <th className="py-2">Calls</th>
                            <th className="py-2">Avg ms</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(aiData.multilingual_analytics.model_performance || []).map((row, i) => (
                            <tr key={i} className="border-b border-[var(--border-color)]/50">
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
                <div className="space-y-4 pt-2 border-t border-[var(--border-color)]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-sm font-semibold flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-cyan-400" /> Universal Real-Time Web Search &amp; Grounding Monitor
                    </h2>
                    <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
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
                      <div key={lbl} className="p-4 rounded-2xl nexus-card border border-[var(--border-color)]">
                        <div className="text-[11px] nexus-muted">{lbl}</div>
                        <div className="text-xl font-bold mt-1">{val}</div>
                      </div>
                    ))}
                  </div>

                  {Array.isArray(aiData.web_search_analytics.by_news_category) && aiData.web_search_analytics.by_news_category.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="nexus-muted text-[11px]">News Categories:</span>
                      {aiData.web_search_analytics.by_news_category.map((row) => (
                        <span
                          key={row.news_category}
                          className="px-2.5 py-1 rounded-full nexus-surface border border-[var(--border-color)] text-[11px]"
                        >
                          {row.news_category}: <strong>{row.searches}</strong>
                          {row.rejected > 0 ? <span className="text-amber-300 ml-1">({row.rejected} stale blocked)</span> : null}
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="grid lg:grid-cols-2 gap-6">
                    <div className="p-5 rounded-2xl nexus-card border border-[var(--border-color)] space-y-3">
                      <h3 className="text-xs font-semibold uppercase tracking-wider nexus-muted">Provider Health, Quotas &amp; Circuit Breakers</h3>
                      <div className="space-y-2 text-xs">
                        <div className="flex justify-between p-2 rounded-lg nexus-surface border border-[var(--border-color)]">
                          <span>Google Search Grounding (Today)</span>
                          <span className="font-mono text-cyan-300">
                            {aiData.web_search_analytics.quotas?.google_grounding_today || 0} / {aiData.web_search_analytics.quotas?.google_grounding_daily_limit || 450}
                          </span>
                        </div>
                        <div className="flex justify-between p-2 rounded-lg nexus-surface border border-[var(--border-color)]">
                          <span>Tavily Free Tier (Today)</span>
                          <span className="font-mono text-violet-300">
                            {aiData.web_search_analytics.quotas?.tavily_today || 0} / {aiData.web_search_analytics.quotas?.tavily_daily_limit || 30}
                          </span>
                        </div>
                        {Object.entries(aiData.web_search_analytics.circuit_breakers || {}).map(([pname, cb]) => (
                          <div key={pname} className="flex justify-between p-2 rounded-lg nexus-surface border border-[var(--border-color)]">
                            <span className="font-medium">{pname}</span>
                            <span className={cb.state === 'open' ? 'text-rose-300' : 'text-emerald-300'}>
                              {cb.state.toUpperCase()} ({cb.total_ok} ok / {cb.total_err} err)
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>

                    <div className="p-5 rounded-2xl nexus-card border border-[var(--border-color)] overflow-x-auto">
                      <h3 className="text-xs font-semibold uppercase tracking-wider nexus-muted mb-3">Search Usage by AI Model</h3>
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="text-left nexus-muted border-b border-[var(--border-color)]">
                            <th className="py-2">Model</th>
                            <th className="py-2">Searches</th>
                            <th className="py-2">Avg Sources</th>
                            <th className="py-2">Errors</th>
                          </tr>
                        </thead>
                        <tbody>
                          {(aiData.web_search_analytics.by_model || []).map((row, idx) => (
                            <tr key={idx} className="border-b border-[var(--border-color)]/50">
                              <td className="py-2">{row.model_id}</td>
                              <td className="py-2 font-mono">{row.searches}</td>
                              <td className="py-2">{Number(row.avg_sources || 0).toFixed(1)}</td>
                              <td className="py-2 text-rose-300">{row.errors}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}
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
                    <div key={l} className="p-4 rounded-2xl nexus-card border border-[var(--border-color)]">
                      <div className="text-[11px] nexus-muted">{l}</div>
                      <div className="text-xl font-bold mt-1">{v}</div>
                    </div>
                  ))}
                </div>
                <div className="flex gap-2">
                  <button type="button" onClick={() => triggerExport('files', 'csv')} className="px-3 py-1.5 rounded-xl border border-[var(--border-color)] text-xs inline-flex items-center gap-1"><Download className="w-3.5 h-3.5" /> CSV</button>
                  <button type="button" onClick={() => triggerExport('files', 'xlsx')} className="px-3 py-1.5 rounded-xl border border-[var(--border-color)] text-xs inline-flex items-center gap-1"><FileSpreadsheet className="w-3.5 h-3.5" /> Excel</button>
                </div>
              </div>

              <div className="p-4 rounded-2xl nexus-card border border-[var(--border-color)] overflow-x-auto">
                <p className="text-[11px] nexus-muted mb-3">
                  Privacy Guarantee: Only file metadata (name, extension, MIME, byte size, page count, OCR flag) is exposed; extracted text and file bytes are never displayed here. Total storage: {fmtBytes(filesData.summary.total_bytes)}.
                </p>
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-left nexus-muted border-b border-[var(--border-color)]">
                      <th className="py-2">Filename</th>
                      <th className="py-2">User</th>
                      <th className="py-2">Type / Size</th>
                      <th className="py-2">Pages / OCR</th>
                      <th className="py-2">Uploaded</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filesData.chat_files.map((f) => (
                      <tr key={f.id} className="border-b border-[var(--border-color)]/50">
                        <td className="py-2 font-medium">{f.filename}</td>
                        <td className="py-2">{f.user_email}</td>
                        <td className="py-2">{f.kind} ({f.ext}) · {fmtBytes(f.file_size)}</td>
                        <td className="py-2">{f.page_count}p {f.is_scanned ? '· OCR' : ''}</td>
                        <td className="py-2 nexus-muted">{fmtDate(f.created_at)}</td>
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
                  ['Mobile Users', devicesActivity.kpis?.mobile_users ?? 0, Smartphone, 'text-cyan-400'],
                  ['Desktop Users', devicesActivity.kpis?.desktop_users ?? 0, Monitor, 'text-violet-400'],
                  ['Tablet Users', devicesActivity.kpis?.tablet_users ?? 0, Tablet, 'text-indigo-400'],
                  ['Active Sessions', devicesActivity.kpis?.active_sessions ?? 0, Laptop, 'text-emerald-400'],
                  ['New Devices (7d)', devicesActivity.kpis?.new_devices ?? 0, ShieldCheck, 'text-amber-400'],
                  ['Suspicious Logins (7d)', devicesActivity.kpis?.suspicious_logins ?? 0, AlertTriangle, 'text-rose-400'],
                ].map(([label, val, IconCmp, color]) => (
                  <div key={label} className="p-3.5 rounded-2xl nexus-card border border-[var(--border-color)]">
                    <div className="flex items-center justify-between text-[11px] nexus-muted mb-1">
                      <span>{label}</span>
                      <IconCmp className={`w-3.5 h-3.5 ${color}`} />
                    </div>
                    <div className="text-lg font-bold">{val}</div>
                  </div>
                ))}
              </div>

              <div className="p-4 rounded-2xl nexus-card border border-[var(--border-color)] space-y-3">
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
                            ? 'bg-violet-600/25 border-violet-500/50 text-white'
                            : 'nexus-surface border-[var(--border-color)] nexus-muted hover:text-white'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    <button type="button" onClick={() => triggerExport(devicesTab === 'devices' ? 'devices' : 'logins', 'csv')} className="px-3 py-1.5 rounded-xl border border-[var(--border-color)] text-xs inline-flex items-center gap-1">
                      <Download className="w-3.5 h-3.5" /> CSV
                    </button>
                    <button type="button" onClick={() => triggerExport(devicesTab === 'devices' ? 'devices' : 'logins', 'xlsx')} className="px-3 py-1.5 rounded-xl border border-[var(--border-color)] text-xs inline-flex items-center gap-1">
                      <FileSpreadsheet className="w-3.5 h-3.5" /> Excel
                    </button>
                    <button type="button" onClick={() => loadSectionData()} className="p-1.5 rounded-xl border border-[var(--border-color)]" title="Refresh">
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
                    className="col-span-2 px-2.5 py-1.5 rounded-xl nexus-surface border"
                  />
                  <select value={devFilters.device_type} onChange={(e) => { setDevFilters({ ...devFilters, device_type: e.target.value }); setDevPage(1); }} className="px-2 py-1.5 rounded-xl nexus-surface border">
                    <option value="">All Types</option>
                    <option value="Desktop">Desktop</option>
                    <option value="Mobile">Mobile</option>
                    <option value="Tablet">Tablet</option>
                    <option value="API / Client">API / Client</option>
                    <option value="Unknown">Unknown</option>
                  </select>
                  <select value={devFilters.os} onChange={(e) => { setDevFilters({ ...devFilters, os: e.target.value }); setDevPage(1); }} className="px-2 py-1.5 rounded-xl nexus-surface border">
                    <option value="">All OS</option>
                    {(devicesActivity.filter_options?.os || []).map((o) => <option key={o} value={o}>{o}</option>)}
                  </select>
                  <select value={devFilters.browser} onChange={(e) => { setDevFilters({ ...devFilters, browser: e.target.value }); setDevPage(1); }} className="px-2 py-1.5 rounded-xl nexus-surface border">
                    <option value="">All Browsers</option>
                    {(devicesActivity.filter_options?.browsers || []).map((b) => <option key={b} value={b}>{b}</option>)}
                  </select>
                  <select value={devFilters.auth_method} onChange={(e) => { setDevFilters({ ...devFilters, auth_method: e.target.value }); setDevPage(1); }} className="px-2 py-1.5 rounded-xl nexus-surface border">
                    <option value="">All Auth Methods</option>
                    <option value="password">Password</option>
                    <option value="email_otp">Email OTP</option>
                    <option value="google">Google</option>
                    <option value="face_recognition">Face ID</option>
                    <option value="passkey">Passkey</option>
                  </select>
                  <select value={devFilters.session_status} onChange={(e) => { setDevFilters({ ...devFilters, session_status: e.target.value }); setDevPage(1); }} className="px-2 py-1.5 rounded-xl nexus-surface border">
                    <option value="">All Session States</option>
                    <option value="active">Active</option>
                    <option value="logged_out">Logged Out</option>
                    <option value="revoked">Revoked</option>
                    <option value="expired">Expired</option>
                  </select>
                  {devicesTab === 'logins' ? (
                    <select value={devFilters.outcome} onChange={(e) => { setDevFilters({ ...devFilters, outcome: e.target.value }); setDevPage(1); }} className="px-2 py-1.5 rounded-xl nexus-surface border">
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
                      className="px-2 py-1.5 rounded-xl nexus-surface border"
                    />
                  )}
                </div>

                <div className="text-[11px] nexus-muted">
                  Device specs reflect unverified client-reported headers &amp; User-Agent Client Hints. Restricted browser models/versions display cleanly as Not Available or Unknown.
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="text-left nexus-muted border-b border-[var(--border-color)]">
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
                        <tr><td colSpan={7} className="py-6 text-center nexus-muted">No matching device or login activity records.</td></tr>
                      ) : (devicesActivity.results || []).map((row) => {
                        const DevIcon = row.device_category === 'Mobile' ? Smartphone : row.device_category === 'Tablet' ? Tablet : Monitor;
                        const modelStr = [row.device_brand, row.device_model].filter((x) => x && x !== 'Not Available').join(' ');
                        return (
                          <tr key={`${devicesTab}-${row.id}`} className="border-b border-[var(--border-color)]/50 align-top">
                            <td className="py-2.5 pr-3">
                              {row.user_id ? (
                                <button type="button" onClick={() => setSelectedUserId(row.user_id)} className="text-left text-violet-300 hover:underline font-medium">
                                  <div>{row.user_name || row.user_email}</div>
                                  <div className="text-[10px] nexus-muted font-normal">{row.user_email}</div>
                                </button>
                              ) : (
                                <span className="nexus-muted">{row.user_email || 'Anonymous'}</span>
                              )}
                            </td>
                            <td className="py-2.5 pr-3">
                              <div className="flex items-center gap-1.5 font-medium">
                                <DevIcon className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                                <span>{row.device_category || 'Unknown'}</span>
                              </div>
                              <div className="text-[11px] nexus-muted">{modelStr || 'Model Not Available'}</div>
                              {row.device_id && <div className="text-[10px] font-mono nexus-muted">ID: {row.device_id.slice(0, 12)}…</div>}
                            </td>
                            <td className="py-2.5 pr-3">
                              <div>{row.os_name || 'Unknown'} {row.os_version && row.os_version !== 'Not Available' ? row.os_version : ''}</div>
                              <div className="text-[11px] nexus-muted">{row.browser_name || 'Unknown'} {row.browser_version && row.browser_version !== 'Not Available' ? row.browser_version : ''}</div>
                            </td>
                            <td className="py-2.5 pr-3">
                              {devicesTab === 'devices' ? (
                                <div>
                                  <span className="px-2 py-0.5 rounded-full bg-cyan-500/15 text-cyan-300 text-[10px] font-medium">
                                    {row.login_count} login(s)
                                  </span>
                                  <div className="text-[10px] nexus-muted mt-1">{row.active_sessions} active</div>
                                </div>
                              ) : (
                                <div className="space-y-1">
                                  <div className="flex flex-wrap gap-1">
                                    <span className="px-1.5 py-0.5 rounded bg-violet-500/15 text-violet-300 text-[10px] uppercase">{(row.auth_method || '').replace('_', ' ')}</span>
                                    <span className={`px-1.5 py-0.5 rounded text-[10px] uppercase ${
                                      (row.outcome === 'success' || row.status === 'active')
                                        ? 'bg-emerald-500/15 text-emerald-300'
                                        : (row.is_suspicious || row.status === 'revoked' || row.outcome === 'failed')
                                          ? 'bg-rose-500/15 text-rose-300'
                                          : 'bg-slate-500/20 text-slate-300'
                                    }`}>
                                      {row.status || row.outcome}
                                    </span>
                                  </div>
                                  {row.is_new_device && <div className="text-[10px] text-amber-300">New Device</div>}
                                  {row.is_suspicious && <div className="text-[10px] text-rose-300">{row.suspicious_reason || 'Suspicious Signal'}</div>}
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 pr-3">
                              <div>{row.approx_location || 'Undisclosed / Proxy'}</div>
                              <div className="text-[10px] nexus-muted">{row.screen_resolution || 'Not Available'} · {row.browser_language || 'Unknown'}</div>
                              <div className="text-[10px] nexus-muted">{row.timezone || 'UTC'}</div>
                            </td>
                            <td className="py-2.5 pr-3 text-[11px] nexus-muted whitespace-nowrap">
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
                                    className="px-2 py-0.5 rounded-lg border border-rose-500/40 text-rose-300 hover:bg-rose-500/15 text-[10px]"
                                  >
                                    Revoke Session
                                  </button>
                                )}
                                {row.user_id && (
                                  <button
                                    type="button"
                                    onClick={() => handleForceLogoutUser(row.user_id, row.user_email)}
                                    className="px-2 py-0.5 rounded-lg border border-amber-500/40 text-amber-300 hover:bg-amber-500/15 text-[10px] inline-flex items-center gap-1"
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
                    <span className="nexus-muted">
                      Page {devicesActivity.pagination.page} of {devicesActivity.pagination.total_pages} ({devicesActivity.pagination.total} records)
                    </span>
                    <div className="flex gap-2">
                      <button type="button" disabled={devPage <= 1} onClick={() => setDevPage((p) => p - 1)} className="px-3 py-1 rounded-lg border border-[var(--border-color)] disabled:opacity-40">Prev</button>
                      <button type="button" disabled={devPage >= devicesActivity.pagination.total_pages} onClick={() => setDevPage((p) => p + 1)} className="px-3 py-1 rounded-lg border border-[var(--border-color)] disabled:opacity-40">Next</button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {section === 'sessions' && (
            <div className="p-4 rounded-2xl nexus-card border border-[var(--border-color)] max-w-7xl mx-auto overflow-x-auto">
              <h2 className="text-sm font-semibold mb-3">Live User Sessions ({sessionsData.results.length})</h2>
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left nexus-muted border-b border-[var(--border-color)]">
                    <th className="py-2">User</th>
                    <th className="py-2">Client / Location</th>
                    <th className="py-2">Last Path</th>
                    <th className="py-2">Duration / Status</th>
                    <th className="py-2">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {sessionsData.results.map((sess) => (
                    <tr key={sess.id} className="border-b border-[var(--border-color)]/50">
                      <td className="py-2">
                        <button type="button" onClick={() => setSelectedUserId(sess.user_id)} className="text-violet-300 hover:underline font-medium">
                          {sess.user_email}
                        </button>
                      </td>
                      <td className="py-2">{sess.browser} · {sess.os} ({sess.device_type}) · {sess.approx_location}</td>
                      <td className="py-2 font-mono text-[11px]">{sess.last_path || '/'}</td>
                      <td className="py-2">
                        {Math.round(sess.duration_seconds / 60)}m ·{' '}
                        <span className={sess.is_online ? 'text-emerald-300' : 'nexus-muted'}>
                          {sess.is_online ? 'Online' : 'Idle'}
                        </span>
                      </td>
                      <td className="py-2">
                        {sess.is_current ? (
                          <span className="text-[11px] text-cyan-300">Current Admin Session</span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleRevokeSession(sess.id)}
                            className="px-2.5 py-1 rounded-lg border border-rose-500/40 text-rose-300 hover:bg-rose-500/15 text-[11px]"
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
                    className="px-4 py-2 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <ShieldCheck className="w-4 h-4" /> Verify SHA-256 Tamper-Resistance Chain
                  </button>
                  {auditVerify && (
                    <span className={`px-3 py-1.5 rounded-xl text-xs font-medium border ${
                      auditVerify.valid
                        ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                        : 'bg-rose-500/15 border-rose-500/30 text-rose-300'
                    }`}>
                      {auditVerify.valid
                        ? `Verified Intact (${auditVerify.checked_count} entries)`
                        : `Chain Broken at Entry #${auditVerify.broken_id}`}
                    </span>
                  )}
                </div>
                <div className="flex gap-2">
                  <button type="button" onClick={() => triggerExport('audit', 'csv')} className="px-3 py-1.5 rounded-xl border border-[var(--border-color)] text-xs inline-flex items-center gap-1"><Download className="w-3.5 h-3.5" /> CSV</button>
                  <button type="button" onClick={() => triggerExport('audit', 'xlsx')} className="px-3 py-1.5 rounded-xl border border-[var(--border-color)] text-xs inline-flex items-center gap-1"><FileSpreadsheet className="w-3.5 h-3.5" /> Excel</button>
                </div>
              </div>

              <div className="p-4 rounded-2xl nexus-card border border-[var(--border-color)] overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-left nexus-muted border-b border-[var(--border-color)]">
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
                      <tr key={a.id} className="border-b border-[var(--border-color)]/50">
                        <td className="py-2 font-mono">#{a.id}</td>
                        <td className="py-2">{a.actor_email} ({a.actor_role})</td>
                        <td className="py-2 font-semibold text-violet-300">{a.action}</td>
                        <td className="py-2">{a.target_label || '—'}</td>
                        <td className="py-2 font-mono text-[10px] nexus-muted">{a.prev_hash} → {a.entry_hash}</td>
                        <td className="py-2 nexus-muted">{fmtDate(a.created_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {section === 'settings' && settingsData && (
            <div className="space-y-6 max-w-5xl mx-auto">
              <div className="p-5 rounded-2xl nexus-card border border-[var(--border-color)] space-y-4">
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
                                ? 'bg-rose-500/15 border-rose-500/45 text-rose-200'
                                : 'bg-emerald-500/10 border-emerald-500/35 text-emerald-200')
                            : 'nexus-surface border-[var(--border-color)] nexus-muted'
                        }`}
                      >
                        <span>{isDanger ? `${label} (Blocks Users)` : label}</span>
                        <span className="font-semibold">{active ? 'ON' : 'OFF'}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <form onSubmit={handleSaveNumericSettings} className="p-5 rounded-2xl nexus-card border border-[var(--border-color)] space-y-4">
                <h2 className="text-sm font-semibold">Global AI Usage Limits & Data Retention</h2>
                <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                  <div>
                    <label className="nexus-muted block mb-1">Daily AI Requests / User</label>
                    <input type="number" value={settingsData.default_daily_ai_requests} onChange={(e) => setSettingsData({ ...settingsData, default_daily_ai_requests: e.target.value })} className="w-full px-3 py-2 rounded-xl nexus-surface border" />
                  </div>
                  <div>
                    <label className="nexus-muted block mb-1">Daily Token Budget / User</label>
                    <input type="number" value={settingsData.default_daily_tokens} onChange={(e) => setSettingsData({ ...settingsData, default_daily_tokens: e.target.value })} className="w-full px-3 py-2 rounded-xl nexus-surface border" />
                  </div>
                  <div>
                    <label className="nexus-muted block mb-1">Activity Retention (Days)</label>
                    <input type="number" value={settingsData.activity_retention_days} onChange={(e) => setSettingsData({ ...settingsData, activity_retention_days: e.target.value })} className="w-full px-3 py-2 rounded-xl nexus-surface border" />
                  </div>
                  <div>
                    <label className="nexus-muted block mb-1">Device &amp; Login Retention (Days)</label>
                    <input type="number" value={settingsData.device_retention_days ?? 180} onChange={(e) => setSettingsData({ ...settingsData, device_retention_days: e.target.value })} className="w-full px-3 py-2 rounded-xl nexus-surface border" />
                  </div>
                </div>
                <div className="flex flex-wrap gap-3">
                  <button type="submit" className="px-4 py-2 rounded-xl bg-violet-600 text-white text-xs font-semibold">
                    Save Limits & Retention
                  </button>
                  <button type="button" onClick={handleRetentionPurge} className="px-4 py-2 rounded-xl border border-amber-500/40 text-amber-300 text-xs font-semibold">
                    Run Retention Purge Now
                  </button>
                </div>
              </form>

              <div className="p-5 rounded-2xl nexus-card border border-[var(--border-color)] space-y-4">
                <h2 className="text-sm font-semibold flex items-center gap-2">
                  <KeyRound className="w-4 h-4 text-cyan-400" /> Administrator Two-Factor Authentication (TOTP)
                </h2>
                {authState.two_factor_enabled ? (
                  <form onSubmit={handleDisable2FA} className="space-y-3">
                    <div className="text-xs text-emerald-300 flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4" /> TOTP Two-Factor Authentication is ACTIVE on your admin account.
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <input type="password" required value={disablePw} onChange={(e) => setDisablePw(e.target.value)} placeholder="Confirm admin password to disable 2FA" className="px-3 py-2 rounded-xl nexus-surface border text-xs" />
                      <button type="submit" className="px-4 py-2 rounded-xl border border-rose-500/40 text-rose-300 text-xs font-semibold">Disable 2FA</button>
                    </div>
                  </form>
                ) : (
                  <div className="space-y-3">
                    {!totpSetup ? (
                      <button type="button" onClick={handleStart2FA} className="px-4 py-2 rounded-xl bg-cyan-600 text-white text-xs font-semibold">
                        Configure Authenticator App (2FA)
                      </button>
                    ) : (
                      <form onSubmit={handleEnable2FA} className="space-y-3 text-xs">
                        <div className="p-3 rounded-xl nexus-surface border space-y-1">
                          <div className="nexus-muted">Add this secret key to Google Authenticator, Authy, or Microsoft Authenticator:</div>
                          <div className="font-mono text-sm font-bold text-cyan-300 select-all">{totpSetup.secret}</div>
                          <div className="text-[11px] nexus-muted break-all">{totpSetup.otpauth_uri}</div>
                        </div>
                        <div className="flex gap-2">
                          <input type="text" required maxLength={6} value={totpCode} onChange={(e) => setTotpCode(e.target.value)} placeholder="Enter 6-digit code" className="px-3 py-2 rounded-xl nexus-surface border text-xs font-mono" />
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
