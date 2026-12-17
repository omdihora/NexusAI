import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Ban,
  BarChart3,
  CheckCircle2,
  Compass,
  Download,
  FileSpreadsheet,
  FileText,
  Globe,
  Laptop,
  LogIn,
  LogOut,
  MessageSquare,
  Monitor,
  Search,
  Shield,
  ShieldAlert,
  Sliders,
  Smartphone,
  Sparkles,
  Tablet,
  Trash2,
  X,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import ProtectedImage from '../../components/ProtectedImage';
import { api, rootHttp } from '../../services/api';

const USER_TABS = [
  { id: 'overview', label: 'Overview', icon: Activity },
  { id: 'search', label: 'Search History', icon: Search },
  { id: 'ai', label: 'AI Activity', icon: Sparkles },
  { id: 'files', label: 'File Activity', icon: FileText },
  { id: 'navigation', label: 'Navigation History', icon: Compass },
  { id: 'logins', label: 'Login History', icon: LogIn },
  { id: 'devices', label: 'Devices', icon: Smartphone },
  { id: 'sessions', label: 'Sessions', icon: Laptop },
  { id: 'security', label: 'Security Logs', icon: ShieldAlert },
  { id: 'analytics', label: 'Usage Analytics', icon: BarChart3 },
];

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

export default function AdminUserDrawer({ userId, actorRole, onClose, onUserMutated }) {
  const [data, setData] = useState(null);
  const [subTab, setSubTab] = useState('overview');
  const [catFilter, setCatFilter] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const [reqLimit, setReqLimit] = useState('0');
  const [tokLimit, setTokLimit] = useState('0');
  const [roleDraft, setRoleDraft] = useState('user');
  const [suspendReason, setSuspendReason] = useState('');
  const [sharedChatModal, setSharedChatModal] = useState(null);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams({ page: String(page), page_size: '20' });
      if (catFilter) qs.set('category', catFilter);
      if (dateFrom) qs.set('date_from', dateFrom);
      if (dateTo) qs.set('date_to', dateTo);
      const res = await api(`admin/users/${userId}/?${qs.toString()}`);
      setData(res);
      setReqLimit(String(res.user.daily_ai_request_limit ?? 0));
      setTokLimit(String(res.user.daily_token_limit ?? 0));
      setRoleDraft(res.user.role || 'user');
      setSuspendReason(res.user.suspended_reason || '');
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }, [userId, page, catFilter, dateFrom, dateTo]);

  useEffect(() => {
    load();
  }, [load]);

  const patchUser = async (payload, msg) => {
    setError('');
    setNotice('');
    try {
      const res = await api(`admin/users/${userId}/`, 'PATCH', payload);
      setData(res);
      setNotice(msg);
      onUserMutated?.();
    } catch (e) {
      setError(e.message);
    }
  };

  const handleDeleteUser = async () => {
    if (!window.confirm(`Permanently delete ${data?.user?.email} and all their workspace data?`)) return;
    try {
      await api(`admin/users/${userId}/`, 'DELETE');
      onUserMutated?.();
      onClose();
    } catch (e) {
      setError(e.message);
    }
  };

  const handleExportUser = async (fmt) => {
    setError('');
    try {
      const qs = new URLSearchParams({ report: 'user_profile', user_id: String(userId), file_format: fmt });
      if (dateFrom) qs.set('date_from', dateFrom);
      if (dateTo) qs.set('date_to', dateTo);
      const res = await rootHttp.get(`/api/v1/admin/export/?${qs.toString()}`, { responseType: 'blob' });
      const blob = new Blob([res.data], { type: res.headers['content-type'] || 'application/octet-stream' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `nexus_user_${userId}.${fmt}`;
      a.click();
      URL.revokeObjectURL(url);
      setNotice(`Individual ${fmt.toUpperCase()} report exported & audit logged.`);
    } catch (e) {
      setError(e.message || 'Export failed.');
    }
  };

  const handleViewSharedChat = async (convId) => {
    setError('');
    try {
      const res = await api(`admin/users/${userId}/shared-chats/${convId}/`);
      setSharedChatModal(res);
    } catch (e) {
      setError(e.message);
    }
  };

  const handleRevokeSession = async (metaId) => {
    setError('');
    setNotice('');
    try {
      const res = await api(`admin/sessions/${metaId}/revoke/`, 'POST', {});
      setNotice(res.message);
      await load();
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
      await load();
    } catch (e) {
      setError(e.message);
    }
  };

  const handleForceLogoutAll = async () => {
    if (!window.confirm('Force sign out ALL active sessions for this user?')) return;
    setError('');
    setNotice('');
    try {
      const res = await api(`admin/users/${userId}/force-logout/`, 'POST', {});
      setNotice(res.message);
      await load();
      onUserMutated?.();
    } catch (e) {
      setError(e.message);
    }
  };

  const canWrite = actorRole === 'admin' || actorRole === 'superadmin';
  const u = data?.user;

  const renderEventList = (list, emptyMsg) => (
    <div className="space-y-2">
      {!list || list.length === 0 ? (
        <div className="text-xs nexus-muted py-6 text-center">{emptyMsg}</div>
      ) : (
        list.map((ev) => (
          <div key={ev.id} className="p-3 rounded-xl nexus-card border text-xs flex items-start justify-between gap-3">
            <div className="space-y-0.5 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-2 py-0.5 rounded-md bg-violet-500/15 text-violet-300 text-[10px] font-semibold uppercase">
                  {ev.category}
                </span>
                <span className="font-semibold">{ev.action}</span>
                {ev.path && <span className="nexus-muted font-mono text-[11px] truncate">{ev.path}</span>}
              </div>
              {ev.metadata && Object.keys(ev.metadata).length > 0 && (
                <div className="text-[11px] font-mono text-cyan-300/90 break-all">
                  {JSON.stringify(ev.metadata)}
                </div>
              )}
              <div className="text-[11px] nexus-muted flex flex-wrap gap-3">
                <span>{ev.browser} · {ev.os} ({ev.device_type})</span>
                <span>{ev.approx_location}</span>
                <span>HTTP {ev.status_code} · {ev.duration_ms}ms</span>
              </div>
            </div>
            <div className="text-[11px] nexus-muted shrink-0">{fmtDate(ev.created_at)}</div>
          </div>
        ))
      )}
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-sm">
      <div className="w-full max-w-5xl h-full nexus-surface border-l border-[var(--border-color)] flex flex-col shadow-2xl">
        <div className="px-6 py-4 border-b border-[var(--border-color)] flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-3.5 min-w-0">
            {u?.has_face_photo && u?.face_photo_url ? (
              <ProtectedImage
                src={u.face_photo_url}
                alt={u?.name || u?.email || 'User face photo'}
                className="w-12 h-12 rounded-2xl object-cover border border-cyan-500/40 shrink-0 shadow-md"
                fallback={
                  <div className="w-12 h-12 rounded-2xl bg-violet-600/25 border border-violet-500/30 flex items-center justify-center text-sm font-bold text-violet-200 shrink-0">
                    {(u?.name || u?.email || '?')[0].toUpperCase()}
                  </div>
                }
              />
            ) : (
              <div className="w-12 h-12 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center text-sm font-bold text-slate-300 shrink-0">
                {(u?.name || u?.email || '?')[0].toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-2 py-0.5 rounded bg-white/10 font-mono text-[11px]">ID #{u?.id || userId}</span>
                <h2 className="text-lg font-bold truncate">{u?.name || u?.email || 'User Activity Profile'}</h2>
                {u && (
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                      u.is_online ? 'bg-emerald-500/20 text-emerald-300' : 'bg-slate-500/20 text-slate-300'
                    }`}
                  >
                    {u.is_online ? 'Online' : 'Offline'}
                  </span>
                )}
                {u && (
                  <span className="px-2 py-0.5 rounded-full bg-violet-500/15 text-violet-300 text-[10px] font-semibold uppercase">
                    {u.role}
                  </span>
                )}
                {u?.has_face_photo && (
                  <span className="px-2 py-0.5 rounded-full bg-cyan-500/15 text-cyan-300 text-[10px] font-semibold">
                    Face Photo Saved
                  </span>
                )}
              </div>
              <p className="text-xs nexus-muted truncate">{u?.email}</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button type="button" onClick={() => handleExportUser('csv')} className="px-3 py-1.5 rounded-xl border border-[var(--border-color)] hover:border-violet-500 text-xs inline-flex items-center gap-1">
              <Download className="w-3.5 h-3.5" /> CSV
            </button>
            <button type="button" onClick={() => handleExportUser('xlsx')} className="px-3 py-1.5 rounded-xl border border-[var(--border-color)] hover:border-cyan-500 text-xs inline-flex items-center gap-1">
              <FileSpreadsheet className="w-3.5 h-3.5" /> Excel
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl border border-[var(--border-color)] hover:border-violet-500"
              aria-label="Close user activity profile"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* 9-Tab Bar + Date Range Filter */}
        <div className="px-6 py-2.5 border-b border-[var(--border-color)] flex flex-wrap items-center justify-between gap-2 nexus-card">
          <div className="flex flex-wrap gap-1.5">
            {USER_TABS.map((t) => {
              const Icon = t.icon;
              const active = subTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setSubTab(t.id)}
                  className={`px-2.5 py-1.5 rounded-xl text-[11px] font-medium whitespace-nowrap inline-flex items-center gap-1.5 transition ${
                    active ? 'bg-violet-600 text-white' : 'nexus-muted hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" /> {t.label}
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-1.5 text-[11px]">
            <input type="date" value={dateFrom} onChange={(e) => { setDateFrom(e.target.value); setPage(1); }} className="px-2 py-1 rounded-lg nexus-surface border" aria-label="From date" />
            <span className="nexus-muted">to</span>
            <input type="date" value={dateTo} onChange={(e) => { setDateTo(e.target.value); setPage(1); }} className="px-2 py-1 rounded-lg nexus-surface border" aria-label="To date" />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {error && <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs">{error}</div>}
          {notice && <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs">{notice}</div>}

          {loading && !data ? (
            <div className="text-xs nexus-muted py-12 text-center">Loading permitted user activity profile…</div>
          ) : u ? (
            <>
              {subTab === 'overview' && (
                <div className="space-y-5">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {[
                      ['Account Status', u.account_status],
                      ['Conversations / Msgs', `${u.conversations_count} / ${u.messages_count}`],
                      ['AI Calls / Tokens', `${u.ai_requests_count} / ${(u.tokens_consumed || 0).toLocaleString()}`],
                      ['Face / Passkeys', `${u.face_enrolled ? 'Face ID' : 'No Face'} · ${u.passkey_count} PK`],
                    ].map(([label, val]) => (
                      <div key={label} className="p-3 rounded-2xl nexus-card border">
                        <div className="text-[10px] nexus-muted uppercase tracking-wider">{label}</div>
                        <div className="text-sm font-semibold mt-1 capitalize">{val}</div>
                      </div>
                    ))}
                  </div>

                  <div className="p-4 rounded-2xl nexus-card border text-xs grid sm:grid-cols-3 gap-2">
                    <div><span className="nexus-muted">Registered:</span> {fmtDate(u.date_joined)}</div>
                    <div><span className="nexus-muted">Last Login:</span> {fmtDate(u.last_login)}</div>
                    <div><span className="nexus-muted">Last Active:</span> {fmtDate(u.last_activity_at)}</div>
                    <div><span className="nexus-muted">Analytics Consent:</span> {u.analytics_consent ? 'Opted In' : 'Opted Out'}</div>
                    <div><span className="nexus-muted">Search Consent:</span> {u.search_analytics_consent ? 'Opted In' : 'Redacted (Default)'}</div>
                    <div><span className="nexus-muted">Support Chat Sharing:</span> {u.shared_support_access ? 'Enabled' : 'Private Only'}</div>
                  </div>

                  {/* Explicitly Shared Support Chats Only */}
                  <div className="p-4 rounded-2xl nexus-card border space-y-2.5">
                    <h3 className="text-xs font-semibold flex items-center gap-1.5 text-cyan-300">
                      <MessageSquare className="w-3.5 h-3.5" /> Explicitly Shared Conversations ({data.shared_conversations?.length || 0})
                    </h3>
                    {!u.shared_support_access || (data.shared_conversations || []).length === 0 ? (
                      <p className="text-[11px] nexus-muted">
                        All private conversations are encrypted/locked from administrator review by default. Content appears here only if the user explicitly enables Support Chat Sharing and marks a conversation as Shared.
                      </p>
                    ) : (
                      <div className="grid sm:grid-cols-2 gap-2">
                        {data.shared_conversations.map((sc) => (
                          <button
                            key={sc.id}
                            type="button"
                            onClick={() => handleViewSharedChat(sc.id)}
                            className="p-2.5 rounded-xl nexus-surface border hover:border-cyan-400 text-left text-xs"
                          >
                            <div className="font-semibold truncate">{sc.title}</div>
                            <div className="text-[11px] nexus-muted">{sc.provider} · {fmtDate(sc.updated_at)}</div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Conversation History Metadata */}
                  <div className="p-4 rounded-2xl nexus-card border space-y-2.5">
                    <h3 className="text-xs font-semibold flex items-center gap-1.5 text-violet-300">
                      <MessageSquare className="w-3.5 h-3.5" /> Conversation History Metadata ({data.conversation_history?.length || 0})
                    </h3>
                    {(data.conversation_history || []).length === 0 ? (
                      <p className="text-[11px] nexus-muted">No conversations created by this user yet.</p>
                    ) : (
                      <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                        {data.conversation_history.map((c) => (
                          <div key={c.id} className="flex items-center justify-between gap-2 p-2.5 rounded-xl nexus-surface border text-xs">
                            <div className="min-w-0">
                              <div className="font-semibold truncate">{c.title}</div>
                              <div className="text-[11px] nexus-muted">
                                {c.provider} · {c.model_id} · {c.message_count} messages · Updated {fmtDate(c.updated_at)}
                              </div>
                            </div>
                            <div className="shrink-0">
                              {c.shared_with_admin ? (
                                <button
                                  type="button"
                                  onClick={() => handleViewSharedChat(c.id)}
                                  className="px-2.5 py-1 rounded-lg bg-cyan-500/15 text-cyan-300 text-[11px] hover:bg-cyan-500/25"
                                >
                                  Shared · View
                                </button>
                              ) : (
                                <span className="px-2 py-0.5 rounded bg-white/5 text-[10px] nexus-muted">Private body</span>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {canWrite && (
                    <div className="p-4 rounded-2xl nexus-card border space-y-4">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-violet-300 flex items-center gap-1.5">
                        <Shield className="w-3.5 h-3.5" /> Account Governance, RBAC &amp; AI Quotas
                      </h3>
                      <div className="grid sm:grid-cols-3 gap-3">
                        <div>
                          <label className="text-[11px] nexus-muted block mb-1">Daily AI Request Cap (0 = global)</label>
                          <input type="number" min={0} value={reqLimit} onChange={(e) => setReqLimit(e.target.value)} className="w-full px-3 py-1.5 rounded-xl nexus-surface border text-xs" />
                        </div>
                        <div>
                          <label className="text-[11px] nexus-muted block mb-1">Daily Token Cap (0 = global)</label>
                          <input type="number" min={0} value={tokLimit} onChange={(e) => setTokLimit(e.target.value)} className="w-full px-3 py-1.5 rounded-xl nexus-surface border text-xs" />
                        </div>
                        <div>
                          <label className="text-[11px] nexus-muted block mb-1">Role (SuperAdmin for Admin+)</label>
                          <select value={roleDraft} onChange={(e) => setRoleDraft(e.target.value)} className="w-full px-3 py-1.5 rounded-xl nexus-surface border text-xs">
                            <option value="user">User</option>
                            <option value="moderator">Moderator</option>
                            {actorRole === 'superadmin' && <option value="admin">Admin</option>}
                            {actorRole === 'superadmin' && <option value="superadmin">SuperAdmin</option>}
                          </select>
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => patchUser({ daily_ai_request_limit: Number(reqLimit || 0), daily_token_limit: Number(tokLimit || 0), role: roleDraft }, 'Permissions and limits updated.')}
                          className="px-3.5 py-1.5 rounded-xl bg-violet-600 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                        >
                          <Sliders className="w-3.5 h-3.5" /> Save Limits &amp; Role
                        </button>
                        {u.account_status !== 'active' ? (
                          <button type="button" onClick={() => patchUser({ account_status: 'active' }, 'Account activated.')} className="px-3.5 py-1.5 rounded-xl bg-emerald-600/20 border border-emerald-500/40 text-emerald-300 text-xs font-semibold inline-flex items-center gap-1.5">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Activate
                          </button>
                        ) : (
                          <>
                            <input type="text" value={suspendReason} onChange={(e) => setSuspendReason(e.target.value)} placeholder="Suspension reason (optional)" className="px-2.5 py-1.5 rounded-xl nexus-surface border text-xs" />
                            <button type="button" onClick={() => patchUser({ account_status: 'suspended', suspended_reason: suspendReason }, 'Account suspended & sessions revoked.')} className="px-3 py-1.5 rounded-xl bg-amber-500/20 border border-amber-500/40 text-amber-300 text-xs font-semibold inline-flex items-center gap-1.5">
                              <Ban className="w-3.5 h-3.5" /> Suspend
                            </button>
                            <button type="button" onClick={() => patchUser({ account_status: 'deactivated', suspended_reason: suspendReason }, 'Account deactivated.')} className="px-3 py-1.5 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-300 text-xs font-semibold">
                              Deactivate
                            </button>
                          </>
                        )}
                        <button type="button" onClick={handleDeleteUser} className="ml-auto px-3 py-1.5 rounded-xl border border-rose-500/40 text-rose-300 hover:bg-rose-500/10 text-xs font-semibold inline-flex items-center gap-1.5">
                          <Trash2 className="w-3.5 h-3.5" /> Delete User
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-xs font-semibold uppercase tracking-wider nexus-muted">Full Chronological Activity Timeline</h3>
                      <select value={catFilter} onChange={(e) => { setCatFilter(e.target.value); setPage(1); }} className="px-3 py-1 rounded-xl nexus-card border text-xs">
                        <option value="">All Categories</option>
                        {['auth', 'navigation', 'search', 'chat', 'agent', 'arena', 'research', 'knowledge', 'file', 'security', 'account', 'privacy'].map((c) => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </select>
                    </div>
                    {renderEventList(data.timeline, 'No activity events in selected filter.')}
                    {data.timeline_pagination.total_pages > 1 && (
                      <div className="flex items-center justify-between text-xs pt-2">
                        <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="px-3 py-1 rounded-lg border border-[var(--border-color)] disabled:opacity-40">Prev</button>
                        <span className="nexus-muted">Page {data.timeline_pagination.page} / {data.timeline_pagination.total_pages}</span>
                        <button type="button" disabled={page >= data.timeline_pagination.total_pages} onClick={() => setPage((p) => p + 1)} className="px-3 py-1 rounded-lg border border-[var(--border-color)] disabled:opacity-40">Next</button>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {subTab === 'search' && (
                <div className="space-y-3">
                  <div className="p-3 rounded-xl nexus-card border text-[11px] nexus-muted space-y-1">
                    <div>
                      Search consent status: <strong className="text-white">{u.search_analytics_consent ? 'Opted In (Permitted queries & chat prompts shown)' : 'Disabled by default (Identifiable query text redacted)'}</strong>.
                    </div>
                    {!u.search_analytics_consent && (
                      <div className="text-amber-300/90">
                        The user can enable Permitted Search Query History under Settings → Data &amp; Privacy. Metadata-only conversation titles remain visible in Overview.
                      </div>
                    )}
                  </div>
                  {(data.search_history || []).length === 0 ? (
                    <div className="text-xs nexus-muted py-6 text-center">No search queries or prompts recorded for this user.</div>
                  ) : (
                    <div className="space-y-2">
                      {data.search_history.map((ev) => {
                        const meta = ev.metadata || {};
                        return (
                          <div key={ev.id} className="p-3 rounded-xl nexus-card border text-xs flex items-start justify-between gap-3">
                            <div className="space-y-1 min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="px-2 py-0.5 rounded-md bg-violet-500/15 text-violet-300 text-[10px] font-semibold uppercase">
                                  {meta.scope || ev.category || 'search'}
                                </span>
                                <span className="font-semibold">{ev.action}</span>
                                {meta.query_recorded ? (
                                  <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 text-[10px]">Permitted</span>
                                ) : (
                                  <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 text-[10px]">Redacted</span>
                                )}
                              </div>
                              {meta.query && (
                                <div className="text-xs text-cyan-200 break-words bg-black/25 px-2.5 py-1.5 rounded-lg border border-white/5">
                                  {meta.query}
                                </div>
                              )}
                              {meta.conversation_title && (
                                <div className="text-[11px] nexus-muted">Conversation: {meta.conversation_title}</div>
                              )}
                              {(ev.browser || ev.path) && (
                                <div className="text-[11px] nexus-muted flex flex-wrap gap-3">
                                  {ev.path && <span className="font-mono">{ev.path}</span>}
                                  {ev.browser && <span>{ev.browser} · {ev.os} ({ev.device_type})</span>}
                                </div>
                              )}
                            </div>
                            <div className="text-[11px] nexus-muted shrink-0">{fmtDate(ev.created_at)}</div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {subTab === 'ai' && (
                <div className="space-y-4">
                  <div className="p-4 rounded-2xl nexus-card border overflow-x-auto">
                    <h3 className="text-xs font-semibold mb-2">Models &amp; Token Usage</h3>
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="text-left nexus-muted border-b border-[var(--border-color)]">
                          <th className="py-2">Provider / Model</th>
                          <th className="py-2">Calls (Err)</th>
                          <th className="py-2">Tokens</th>
                          <th className="py-2">Avg ms</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(data.ai_activity?.models || []).map((m, i) => (
                          <tr key={i} className="border-b border-[var(--border-color)]/50">
                            <td className="py-2">{m.provider} · {m.model_id || 'auto'}</td>
                            <td className="py-2">{m.calls} ({m.errors})</td>
                            <td className="py-2 font-mono">{(m.tokens || 0).toLocaleString()}</td>
                            <td className="py-2">{Math.round(m.avg_ms || 0)} ms</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="p-4 rounded-2xl nexus-card border overflow-x-auto">
                    <h3 className="text-xs font-semibold mb-2">Recent AI Requests ({data.ai_activity?.recent?.length || 0})</h3>
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="text-left nexus-muted border-b border-[var(--border-color)]">
                          <th className="py-2">Time</th>
                          <th className="py-2">Model</th>
                          <th className="py-2">Endpoint</th>
                          <th className="py-2">Tokens (In/Out)</th>
                          <th className="py-2">Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(data.ai_activity?.recent || []).map((r) => (
                          <tr key={r.id} className="border-b border-[var(--border-color)]/50">
                            <td className="py-2 nexus-muted">{fmtDate(r.created_at)}</td>
                            <td className="py-2">{r.provider} · {r.model_id}</td>
                            <td className="py-2">{r.endpoint}</td>
                            <td className="py-2 font-mono">{r.prompt_tokens} / {r.completion_tokens}</td>
                            <td className={`py-2 ${r.success ? 'text-emerald-300' : 'text-rose-300'}`}>{r.status_code} ({r.duration_ms}ms)</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {subTab === 'files' && (
                <div className="space-y-4">
                  <div className="p-4 rounded-2xl nexus-card border space-y-2">
                    <h3 className="text-xs font-semibold">Uploaded Images &amp; Documents Metadata (Contents Hidden)</h3>
                    {[...(data.uploads?.chat_attachments || []), ...(data.uploads?.knowledge_documents || [])].length === 0 ? (
                      <p className="text-xs nexus-muted">No files uploaded.</p>
                    ) : (
                      [...(data.uploads?.chat_attachments || []), ...(data.uploads?.knowledge_documents || [])].map((f, idx) => (
                        <div key={`${f.filename}-${idx}`} className="p-3 rounded-xl nexus-surface border text-xs flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-medium truncate">{f.filename}</div>
                            <div className="text-[11px] nexus-muted">
                              {f.mime_type || f.file_type} · {fmtBytes(f.file_size)}
                              {f.page_count ? ` · ${f.page_count} page(s)` : ''}
                              {f.is_scanned ? ' · Scanned OCR' : ''}
                            </div>
                          </div>
                          <div className="text-[11px] nexus-muted shrink-0">{fmtDate(f.created_at)}</div>
                        </div>
                      ))
                    )}
                  </div>
                  <div className="space-y-2">
                    <h3 className="text-xs font-semibold">File Analysis, Previews &amp; Downloads</h3>
                    {renderEventList(data.uploads?.file_events, 'No file download or analysis events recorded.')}
                  </div>
                </div>
              )}

              {subTab === 'navigation' && renderEventList(data.navigation_history, 'No navigation or feature events recorded.')}
              {subTab === 'logins' && (
                <div className="space-y-4">
                  <div className="space-y-2">
                    <h3 className="text-xs font-semibold">Structured Device Login History</h3>
                    {!(data.device_login_history || []).length ? (
                      <div className="text-xs nexus-muted py-3">No device login history recorded yet.</div>
                    ) : (
                      (data.device_login_history || []).map((lh) => {
                        const DevIcon = lh.device_category === 'Mobile' ? Smartphone : lh.device_category === 'Tablet' ? Tablet : Monitor;
                        const modelStr = [lh.device_brand, lh.device_model].filter((x) => x && x !== 'Not Available').join(' ');
                        return (
                          <div key={`dlh-${lh.id}`} className="p-3 rounded-xl nexus-card border text-xs flex items-start justify-between gap-3">
                            <div className="flex items-start gap-2.5 min-w-0">
                              <DevIcon className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
                              <div className="space-y-0.5 min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="px-2 py-0.5 rounded bg-violet-500/15 text-violet-300 text-[10px] font-semibold uppercase">{(lh.auth_method || '').replace('_', ' ')}</span>
                                  <span className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase ${lh.outcome === 'success' ? 'bg-emerald-500/15 text-emerald-300' : 'bg-rose-500/15 text-rose-300'}`}>{lh.outcome}</span>
                                  {lh.is_new_device && <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 text-[10px]">New Device</span>}
                                  {lh.is_suspicious && <span className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 text-[10px]">Suspicious</span>}
                                  <span className="font-medium">{modelStr || `${lh.os_name} ${lh.device_category}`}</span>
                                </div>
                                <div className="text-[11px] nexus-muted">
                                  OS: {lh.os_name} {lh.os_version} · Browser: {lh.browser_name} {lh.browser_version} · Screen: {lh.screen_resolution} · {lh.browser_language} ({lh.timezone})
                                </div>
                                <div className="text-[11px] nexus-muted">
                                  Location: {lh.approx_location} {lh.suspicious_reason ? `· Alert: ${lh.suspicious_reason}` : ''}
                                </div>
                              </div>
                            </div>
                            <div className="text-[11px] nexus-muted text-right shrink-0">
                              <div>In: {fmtDate(lh.login_at)}</div>
                              {lh.logout_at && <div>Out: {fmtDate(lh.logout_at)}</div>}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                  <div className="space-y-2">
                    <h3 className="text-xs font-semibold">Authentication Audit Events</h3>
                    {renderEventList(data.login_history, 'No auth modification events recorded.')}
                  </div>
                </div>
              )}

              {subTab === 'devices' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="text-xs nexus-muted">
                      Recognized browsers &amp; devices (unverified client-reported specs; restricted fields show Not Available).
                    </div>
                    {canWrite && (
                      <button type="button" onClick={handleForceLogoutAll} className="px-3 py-1 rounded-xl border border-amber-500/40 text-amber-300 hover:bg-amber-500/15 text-xs inline-flex items-center gap-1">
                        <LogOut className="w-3.5 h-3.5" /> Force Logout All Sessions
                      </button>
                    )}
                  </div>
                  {(data.devices || []).length === 0 ? (
                    <div className="text-xs nexus-muted py-6 text-center">No recognized devices recorded yet.</div>
                  ) : (
                    (data.devices || []).map((d) => {
                      const DevIcon = d.device_category === 'Mobile' ? Smartphone : d.device_category === 'Tablet' ? Tablet : Monitor;
                      const modelStr = [d.device_brand, d.device_model].filter((x) => x && x !== 'Not Available').join(' ');
                      return (
                        <div key={`dev-${d.id}`} className="p-3.5 rounded-xl nexus-card border text-xs flex items-start justify-between gap-3">
                          <div className="flex items-start gap-3 min-w-0">
                            <DevIcon className="w-5 h-5 text-violet-400 shrink-0 mt-0.5" />
                            <div className="space-y-1 min-w-0">
                              <div className="font-semibold flex items-center gap-2 flex-wrap">
                                <span>{d.device_category} · {modelStr || 'Model Not Available'}</span>
                                <span className={`px-2 py-0.5 rounded-full text-[10px] ${d.active_sessions > 0 ? 'bg-emerald-500/15 text-emerald-300' : 'bg-slate-500/20 text-slate-300'}`}>
                                  {d.active_sessions > 0 ? `${d.active_sessions} Active` : 'Inactive'}
                                </span>
                                <span className="px-2 py-0.5 rounded bg-slate-500/15 nexus-muted text-[10px]">Client Reported</span>
                              </div>
                              <div className="text-[11px] nexus-muted">
                                OS: {d.os_name} ({d.os_version}) · Browser: {d.browser_name} ({d.browser_version})
                              </div>
                              <div className="text-[11px] nexus-muted">
                                Screen: {d.screen_resolution} · Language: {d.browser_language} · Timezone: {d.timezone} · Location: {d.last_approx_location}
                              </div>
                              <div className="text-[10px] font-mono nexus-muted">
                                First Login: {fmtDate(d.first_login_at)} · Last Login: {fmtDate(d.last_login_at)} · Total Logins: {d.login_count}
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              )}

              {subTab === 'sessions' && (
                <div className="space-y-2">
                  <div className="flex justify-end">
                    {canWrite && (
                      <button type="button" onClick={handleForceLogoutAll} className="px-3 py-1 rounded-xl border border-amber-500/40 text-amber-300 hover:bg-amber-500/15 text-xs inline-flex items-center gap-1">
                        <LogOut className="w-3.5 h-3.5" /> Force Logout All
                      </button>
                    )}
                  </div>
                  {(data.user_sessions || []).length > 0 ? (
                    (data.user_sessions || []).map((s) => {
                      const DevIcon = s.device_category === 'Mobile' ? Smartphone : s.device_category === 'Tablet' ? Tablet : Monitor;
                      const modelStr = [s.device_brand, s.device_model].filter((x) => x && x !== 'Not Available').join(' ');
                      return (
                        <div key={`us-${s.id}`} className="p-3 rounded-xl nexus-card border text-xs flex items-center justify-between gap-2">
                          <div className="flex items-start gap-2.5">
                            <DevIcon className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
                            <div>
                              <div className="font-medium flex items-center gap-2 flex-wrap">
                                <span>{s.browser_name} {s.browser_version} on {s.os_name} {s.os_version} ({s.device_category})</span>
                                {modelStr && <span className="nexus-muted">· {modelStr}</span>}
                                <span className="px-1.5 py-0.5 rounded bg-violet-500/15 text-violet-300 text-[10px] uppercase">{(s.auth_method || '').replace('_', ' ')}</span>
                              </div>
                              <div className="text-[11px] nexus-muted mt-0.5">
                                {s.approx_location} · Path: <span className="font-mono">{s.last_path || '/'}</span> · Duration: {Math.round((s.duration_seconds || 0) / 60)} min
                              </div>
                              <div className="text-[11px] nexus-muted">
                                Login: {fmtDate(s.login_at)} · Last active: {fmtDate(s.last_active_at)} {s.logout_at ? `· Ended: ${fmtDate(s.logout_at)}` : ''}
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] uppercase ${s.status === 'active' ? (s.is_online ? 'bg-emerald-500/20 text-emerald-300' : 'bg-cyan-500/20 text-cyan-300') : s.status === 'revoked' ? 'bg-rose-500/20 text-rose-300' : 'bg-slate-500/20 text-slate-300'}`}>
                              {s.status === 'active' ? (s.is_online ? 'Active (Online)' : 'Active') : s.status}
                            </span>
                            {s.status === 'active' && canWrite && (
                              <button type="button" onClick={() => handleRevokeTrackedSession(s.id)} className="px-2.5 py-1 rounded-lg border border-rose-500/40 text-rose-300 text-[11px]">
                                Revoke
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })
                  ) : (
                    (data.sessions || []).map((s) => (
                      <div key={s.id} className="p-3 rounded-xl nexus-card border text-xs flex items-center justify-between gap-2">
                        <div>
                          <div className="font-medium flex items-center gap-2">
                            <Globe className="w-3.5 h-3.5 text-cyan-400" />
                            {s.browser} on {s.os} ({s.device_type}) · {s.approx_location}
                          </div>
                          <div className="text-[11px] nexus-muted mt-0.5">
                            Last path: <span className="font-mono">{s.last_path || '/'}</span> · Duration: {Math.round((s.duration_seconds || 0) / 60)} min · Last seen: {fmtDate(s.last_seen_at)}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] ${s.is_revoked ? 'bg-rose-500/20 text-rose-300' : s.is_online ? 'bg-emerald-500/20 text-emerald-300' : 'bg-slate-500/20 text-slate-300'}`}>
                            {s.is_revoked ? 'Revoked' : s.is_online ? 'Online' : 'Idle'}
                          </span>
                          {!s.is_revoked && canWrite && (
                            <button type="button" onClick={() => handleRevokeSession(s.id)} className="px-2.5 py-1 rounded-lg border border-rose-500/40 text-rose-300 text-[11px]">
                              Revoke
                            </button>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {subTab === 'security' && renderEventList(data.security_logs, 'No security alerts or failed auth events for this user.')}

              {subTab === 'analytics' && (
                <div className="space-y-5">
                  <div className="p-4 rounded-2xl nexus-card border space-y-2">
                    <h3 className="text-xs font-semibold">14-Day Activity &amp; AI Requests</h3>
                    <div className="h-56">
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={data.usage_analytics?.timeseries || []}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#252833" />
                          <XAxis dataKey="date" stroke="#94a3b8" fontSize={11} />
                          <YAxis stroke="#94a3b8" fontSize={11} />
                          <Tooltip />
                          <Area type="monotone" dataKey="events" stroke="#8b5cf6" fill="#8b5cf6" fillOpacity={0.22} name="Events" />
                          <Area type="monotone" dataKey="ai_calls" stroke="#22d3ee" fill="#22d3ee" fillOpacity={0.18} name="AI Calls" />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                  <div className="p-4 rounded-2xl nexus-card border space-y-2">
                    <h3 className="text-xs font-semibold">Feature Usage Breakdown</h3>
                    <div className="h-52">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={data.usage_analytics?.features || []}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#252833" />
                          <XAxis dataKey="feature" stroke="#94a3b8" fontSize={11} />
                          <YAxis stroke="#94a3b8" fontSize={11} />
                          <Tooltip />
                          <Bar dataKey="count" fill="#6366f1" radius={[6, 6, 0, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                </div>
              )}
            </>
          ) : null}
        </div>
      </div>

      {sharedChatModal && (
        <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-black/75">
          <div className="max-w-2xl w-full max-h-[80vh] nexus-surface border rounded-2xl flex flex-col overflow-hidden">
            <div className="p-4 border-b border-[var(--border-color)] flex items-center justify-between">
              <div>
                <div className="text-sm font-bold">{sharedChatModal.conversation.title}</div>
                <div className="text-[11px] text-cyan-300">Explicitly user-shared conversation · Admin review logged in Audit Trail</div>
              </div>
              <button type="button" onClick={() => setSharedChatModal(null)} className="p-1.5 rounded-lg border border-[var(--border-color)]">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-3 text-xs">
              {sharedChatModal.messages.map((m) => (
                <div key={m.id} className={`p-3 rounded-xl border ${m.role === 'user' ? 'nexus-card' : 'bg-violet-500/10 border-violet-500/30'}`}>
                  <div className="text-[10px] nexus-muted uppercase mb-1">{m.role} {m.model ? `· ${m.model}` : ''}</div>
                  <div className="whitespace-pre-wrap">{m.content}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
