import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Ban,
  BarChart3,
  CheckCircle2,
  Compass,
  Cpu,
  Download,
  FileSpreadsheet,
  FileText,
  Globe,
  Laptop,
  LogIn,
  LogOut,
  MapPin,
  MessageSquare,
  Monitor,
  Search,
  Shield,
  ShieldAlert,
  Sliders,
  Smartphone,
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
  { id: 'ai', label: 'AI Activity', icon: Cpu },
  { id: 'files', label: 'File Activity', icon: FileText },
  { id: 'navigation', label: 'Navigation History', icon: Compass },
  { id: 'logins', label: 'Login History', icon: LogIn },
  { id: 'locations', label: 'Locations', icon: MapPin },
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
        <div className="text-xs text-[#6B7280] py-6 text-center">{emptyMsg}</div>
      ) : (
        list.map((ev) => (
          <div key={ev.id} className="p-3 rounded-xl bg-white border border-[#E5E7EB] text-xs flex items-start justify-between gap-3">
            <div className="space-y-0.5 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-2 py-0.5 rounded-md bg-[#F5F3FF] text-[#6D28D9] border border-[#DDD6FE] text-[10px] font-semibold uppercase">
                  {ev.category}
                </span>
                <span className="font-semibold text-[#111827]">{ev.action}</span>
                {ev.path && <span className="text-[#6B7280] font-mono text-[11px] truncate">{ev.path}</span>}
              </div>
              {ev.metadata && Object.keys(ev.metadata).length > 0 && (
                <div className="text-[11px] font-mono text-[#4B5563] break-all">
                  {JSON.stringify(ev.metadata)}
                </div>
              )}
              <div className="text-[11px] text-[#6B7280] flex flex-wrap gap-3">
                <span>{ev.browser} · {ev.os} ({ev.device_type})</span>
                <span>{ev.approx_location}</span>
                <span>HTTP {ev.status_code} · {ev.duration_ms}ms</span>
              </div>
            </div>
            <div className="text-[11px] text-[#6B7280] shrink-0">{fmtDate(ev.created_at)}</div>
          </div>
        ))
      )}
    </div>
  );

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/25 backdrop-blur-sm">
      <div className="w-full max-w-5xl h-full bg-[#F8F9FC] border-l border-[#E5E7EB] flex flex-col shadow-nexus-lg text-[#111827]">
        <div className="px-5 sm:px-6 py-4 bg-white border-b border-[#E5E7EB] flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-3.5 min-w-0">
            {u?.has_face_photo && u?.face_photo_url ? (
              <ProtectedImage
                src={u.face_photo_url}
                alt={u?.name || u?.email || 'User face photo'}
                className="w-12 h-12 rounded-2xl object-cover border border-[#DDD6FE] shrink-0 shadow-nexus-xs"
                fallback={
                  <div className="w-12 h-12 rounded-2xl bg-[#F5F3FF] border border-[#DDD6FE] flex items-center justify-center text-sm font-bold text-[#6D28D9] shrink-0">
                    {(u?.name || u?.email || '?')[0].toUpperCase()}
                  </div>
                }
              />
            ) : (
              <div className="w-12 h-12 rounded-2xl bg-[#F3F4F6] border border-[#E5E7EB] flex items-center justify-center text-sm font-bold text-[#374151] shrink-0">
                {(u?.name || u?.email || '?')[0].toUpperCase()}
              </div>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-2 py-0.5 rounded bg-[#F3F4F6] border border-[#E5E7EB] font-mono text-[11px] text-[#374151]">ID #{u?.id || userId}</span>
                <h2 className="text-lg font-bold text-[#111827] truncate">{u?.name || u?.email || 'User Activity Profile'}</h2>
                {u && (
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                      u.is_online ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-[#F3F4F6] border-[#E5E7EB] text-[#6B7280]'
                    }`}
                  >
                    {u.is_online ? 'Online' : 'Offline'}
                  </span>
                )}
                {u && (
                  <span className="px-2 py-0.5 rounded-full bg-[#F5F3FF] border border-[#DDD6FE] text-[#6D28D9] text-[10px] font-semibold uppercase">
                    {u.role}
                  </span>
                )}
                {u?.has_face_photo && (
                  <span className="px-2 py-0.5 rounded-full bg-sky-50 border border-sky-200 text-sky-700 text-[10px] font-semibold">
                    Face Photo Saved
                  </span>
                )}
              </div>
              <p className="text-xs text-[#6B7280] truncate">{u?.email}</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button type="button" onClick={() => handleExportUser('csv')} className="px-3 py-1.5 rounded-xl bg-white border border-[#E5E7EB] hover:border-[#7C3AED] text-xs font-medium text-[#111827] inline-flex items-center gap-1 transition">
              <Download className="w-3.5 h-3.5" /> CSV
            </button>
            <button type="button" onClick={() => handleExportUser('xlsx')} className="px-3 py-1.5 rounded-xl bg-white border border-[#E5E7EB] hover:border-[#7C3AED] text-xs font-medium text-[#111827] inline-flex items-center gap-1 transition">
              <FileSpreadsheet className="w-3.5 h-3.5" /> Excel
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl bg-white border border-[#E5E7EB] hover:border-[#7C3AED] text-[#374151] transition"
              aria-label="Close user activity profile"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="px-5 sm:px-6 py-2.5 border-b border-[#E5E7EB] flex flex-wrap items-center justify-between gap-2 bg-white">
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
                    active ? 'bg-[#7C3AED] text-white' : 'text-[#6B7280] hover:text-[#111827] hover:bg-[#F3F4F6]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" /> {t.label}
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-1.5 text-[11px]">
            <input type="date" value={dateFrom} onChange={(e) => { setDateFrom(e.target.value); setPage(1); }} className="px-2 py-1 rounded-lg bg-[#F8F9FC] border border-[#E5E7EB] text-[#111827]" aria-label="From date" />
            <span className="text-[#6B7280]">to</span>
            <input type="date" value={dateTo} onChange={(e) => { setDateTo(e.target.value); setPage(1); }} className="px-2 py-1 rounded-lg bg-[#F8F9FC] border border-[#E5E7EB] text-[#111827]" aria-label="To date" />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-5">
          {error && <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs">{error}</div>}
          {notice && <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs">{notice}</div>}

          {loading && !data ? (
            <div className="text-xs text-[#6B7280] py-12 text-center">Loading permitted user activity profile…</div>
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
                      <div key={label} className="p-3.5 rounded-2xl bg-white border border-[#E5E7EB] shadow-nexus-xs">
                        <div className="text-[10px] text-[#6B7280] font-medium uppercase tracking-wider">{label}</div>
                        <div className="text-sm font-semibold text-[#111827] mt-1 capitalize">{val}</div>
                      </div>
                    ))}
                  </div>

                  <div className="p-4 rounded-2xl bg-white border border-[#E5E7EB] text-xs grid sm:grid-cols-3 gap-2 text-[#111827]">
                    <div><span className="text-[#6B7280]">Registered:</span> {fmtDate(u.date_joined)}</div>
                    <div><span className="text-[#6B7280]">Last Login:</span> {fmtDate(u.last_login)}</div>
                    <div><span className="text-[#6B7280]">Last Active:</span> {fmtDate(u.last_activity_at)}</div>
                    <div><span className="text-[#6B7280]">Analytics Consent:</span> {u.analytics_consent ? 'Opted In' : 'Opted Out'}</div>
                    <div><span className="text-[#6B7280]">Search Consent:</span> {u.search_analytics_consent ? 'Opted In' : 'Redacted (Default)'}</div>
                    <div><span className="text-[#6B7280]">Support Chat Sharing:</span> {u.shared_support_access ? 'Enabled' : 'Private Only'}</div>
                  </div>

                  <div className="p-4 rounded-2xl bg-white border border-[#E5E7EB] space-y-2.5">
                    <h3 className="text-xs font-semibold flex items-center gap-1.5 text-[#7C3AED]">
                      <MessageSquare className="w-3.5 h-3.5" /> Explicitly Shared Conversations ({data.shared_conversations?.length || 0})
                    </h3>
                    {!u.shared_support_access || (data.shared_conversations || []).length === 0 ? (
                      <p className="text-[11px] text-[#6B7280]">
                        All private conversations remain locked from administrator review by default. Content appears here only if the user explicitly enables Support Chat Sharing and marks a conversation as Shared.
                      </p>
                    ) : (
                      <div className="grid sm:grid-cols-2 gap-2">
                        {data.shared_conversations.map((sc) => (
                          <button
                            key={sc.id}
                            type="button"
                            onClick={() => handleViewSharedChat(sc.id)}
                            className="p-2.5 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] hover:border-[#7C3AED] text-left text-xs transition"
                          >
                            <div className="font-semibold text-[#111827] truncate">{sc.title}</div>
                            <div className="text-[11px] text-[#6B7280]">{sc.provider} · {fmtDate(sc.updated_at)}</div>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="p-4 rounded-2xl bg-white border border-[#E5E7EB] space-y-2.5">
                    <h3 className="text-xs font-semibold flex items-center gap-1.5 text-[#111827]">
                      <MessageSquare className="w-3.5 h-3.5 text-[#7C3AED]" /> Conversation History Metadata ({data.conversation_history?.length || 0})
                    </h3>
                    {(data.conversation_history || []).length === 0 ? (
                      <p className="text-[11px] text-[#6B7280]">No conversations created by this user yet.</p>
                    ) : (
                      <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                        {data.conversation_history.map((c) => (
                          <div key={c.id} className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] text-xs">
                            <div className="min-w-0">
                              <div className="font-semibold text-[#111827] truncate">{c.title}</div>
                              <div className="text-[11px] text-[#6B7280]">
                                {c.provider} · {c.model_id} · {c.message_count} messages · Updated {fmtDate(c.updated_at)}
                              </div>
                            </div>
                            <div className="shrink-0">
                              {c.shared_with_admin ? (
                                <button
                                  type="button"
                                  onClick={() => handleViewSharedChat(c.id)}
                                  className="px-2.5 py-1 rounded-lg bg-[#F5F3FF] border border-[#DDD6FE] text-[#6D28D9] text-[11px] font-medium hover:bg-[#EDE9FE]"
                                >
                                  Shared · View
                                </button>
                              ) : (
                                <span className="px-2 py-0.5 rounded bg-white border border-[#E5E7EB] text-[10px] text-[#6B7280]">Private body</span>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {canWrite && (
                    <div className="p-4 rounded-2xl bg-white border border-[#E5E7EB] space-y-4">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-[#7C3AED] flex items-center gap-1.5">
                        <Shield className="w-3.5 h-3.5" /> Account Governance, RBAC &amp; AI Quotas
                      </h3>
                      <div className="grid sm:grid-cols-3 gap-3">
                        <div>
                          <label className="text-[11px] text-[#6B7280] block mb-1">Daily AI Request Cap (0 = global)</label>
                          <input type="number" min={0} value={reqLimit} onChange={(e) => setReqLimit(e.target.value)} className="w-full px-3 py-1.5 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] text-xs text-[#111827]" />
                        </div>
                        <div>
                          <label className="text-[11px] text-[#6B7280] block mb-1">Daily Token Cap (0 = global)</label>
                          <input type="number" min={0} value={tokLimit} onChange={(e) => setTokLimit(e.target.value)} className="w-full px-3 py-1.5 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] text-xs text-[#111827]" />
                        </div>
                        <div>
                          <label className="text-[11px] text-[#6B7280] block mb-1">Role (SuperAdmin for Admin+)</label>
                          <select value={roleDraft} onChange={(e) => setRoleDraft(e.target.value)} className="w-full px-3 py-1.5 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] text-xs text-[#111827]">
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
                          className="px-3.5 py-1.5 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs font-semibold inline-flex items-center gap-1.5 transition"
                        >
                          <Sliders className="w-3.5 h-3.5" /> Save Limits &amp; Role
                        </button>
                        {u.account_status !== 'active' ? (
                          <button type="button" onClick={() => patchUser({ account_status: 'active' }, 'Account activated.')} className="px-3.5 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-semibold inline-flex items-center gap-1.5">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Activate
                          </button>
                        ) : (
                          <>
                            <input type="text" value={suspendReason} onChange={(e) => setSuspendReason(e.target.value)} placeholder="Suspension reason (optional)" className="px-2.5 py-1.5 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] text-xs text-[#111827]" />
                            <button type="button" onClick={() => patchUser({ account_status: 'suspended', suspended_reason: suspendReason }, 'Account suspended & sessions revoked.')} className="px-3 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold inline-flex items-center gap-1.5">
                              <Ban className="w-3.5 h-3.5" /> Suspend
                            </button>
                            <button type="button" onClick={() => patchUser({ account_status: 'deactivated', suspended_reason: suspendReason }, 'Account deactivated.')} className="px-3 py-1.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
                              Deactivate
                            </button>
                          </>
                        )}
                        <button type="button" onClick={handleDeleteUser} className="ml-auto px-3 py-1.5 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 text-xs font-semibold inline-flex items-center gap-1.5">
                          <Trash2 className="w-3.5 h-3.5" /> Delete User
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-[#6B7280]">Full Chronological Activity Timeline</h3>
                      <select value={catFilter} onChange={(e) => { setCatFilter(e.target.value); setPage(1); }} className="px-3 py-1 rounded-xl bg-white border border-[#E5E7EB] text-xs text-[#111827]">
                        <option value="">All Categories</option>
                        {['auth', 'navigation', 'search', 'chat', 'agent', 'arena', 'research', 'knowledge', 'file', 'security', 'account', 'privacy'].map((c) => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </select>
                    </div>
                    {renderEventList(data.timeline, 'No activity events in selected filter.')}
                    {data.timeline_pagination.total_pages > 1 && (
                      <div className="flex items-center justify-between text-xs pt-2">
                        <button type="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="px-3 py-1 rounded-lg bg-white border border-[#E5E7EB] disabled:opacity-40">Prev</button>
                        <span className="text-[#6B7280]">Page {data.timeline_pagination.page} / {data.timeline_pagination.total_pages}</span>
                        <button type="button" disabled={page >= data.timeline_pagination.total_pages} onClick={() => setPage((p) => p + 1)} className="px-3 py-1 rounded-lg bg-white border border-[#E5E7EB] disabled:opacity-40">Next</button>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {subTab === 'search' && (
                <div className="space-y-3">
                  <div className="p-3.5 rounded-xl bg-white border border-[#E5E7EB] text-[11px] text-[#6B7280] space-y-1">
                    <div>
                      Search consent status: <strong className="text-[#111827]">{u.search_analytics_consent ? 'Opted In (Permitted queries & chat prompts shown)' : 'Disabled by default (Identifiable query text redacted)'}</strong>.
                    </div>
                    {!u.search_analytics_consent && (
                      <div className="text-amber-800">
                        The user can enable Permitted Search Query History under Settings → Data &amp; Privacy. Metadata-only conversation titles remain visible in Overview.
                      </div>
                    )}
                  </div>
                  {(data.search_history || []).length === 0 ? (
                    <div className="text-xs text-[#6B7280] py-6 text-center">No search queries or prompts recorded for this user.</div>
                  ) : (
                    <div className="space-y-2">
                      {data.search_history.map((ev) => {
                        const meta = ev.metadata || {};
                        return (
                          <div key={ev.id} className="p-3 rounded-xl bg-white border border-[#E5E7EB] text-xs flex items-start justify-between gap-3">
                            <div className="space-y-1 min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="px-2 py-0.5 rounded-md bg-[#F5F3FF] text-[#6D28D9] text-[10px] font-semibold uppercase">
                                  {meta.scope || ev.category || 'search'}
                                </span>
                                <span className="font-semibold text-[#111827]">{ev.action}</span>
                                {meta.query_recorded ? (
                                  <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px]">Permitted</span>
                                ) : (
                                  <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px]">Redacted</span>
                                )}
                              </div>
                              {meta.query && (
                                <div className="text-xs text-[#111827] break-words bg-[#F8F9FC] px-2.5 py-1.5 rounded-lg border border-[#E5E7EB]">
                                  {meta.query}
                                </div>
                              )}
                              {meta.conversation_title && (
                                <div className="text-[11px] text-[#6B7280]">Conversation: {meta.conversation_title}</div>
                              )}
                              {(ev.browser || ev.path) && (
                                <div className="text-[11px] text-[#6B7280] flex flex-wrap gap-3">
                                  {ev.path && <span className="font-mono">{ev.path}</span>}
                                  {ev.browser && <span>{ev.browser} · {ev.os} ({ev.device_type})</span>}
                                </div>
                              )}
                            </div>
                            <div className="text-[11px] text-[#6B7280] shrink-0">{fmtDate(ev.created_at)}</div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {subTab === 'ai' && (
                <div className="space-y-4">
                  <div className="p-4 rounded-2xl bg-white border border-[#E5E7EB] overflow-x-auto">
                    <h3 className="text-xs font-semibold text-[#111827] mb-2">Models &amp; Token Usage</h3>
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="text-left text-[#6B7280] border-b border-[#E5E7EB]">
                          <th className="py-2">Provider / Model</th>
                          <th className="py-2">Calls (Err)</th>
                          <th className="py-2">Tokens</th>
                          <th className="py-2">Avg ms</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(data.ai_activity?.models || []).map((m, i) => (
                          <tr key={i} className="border-b border-[#E5E7EB]/60">
                            <td className="py-2 font-medium text-[#111827]">{m.provider} · {m.model_id || 'auto'}</td>
                            <td className="py-2">{m.calls} ({m.errors})</td>
                            <td className="py-2 font-mono">{(m.tokens || 0).toLocaleString()}</td>
                            <td className="py-2">{Math.round(m.avg_ms || 0)} ms</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="p-4 rounded-2xl bg-white border border-[#E5E7EB] overflow-x-auto">
                    <h3 className="text-xs font-semibold text-[#111827] mb-2">Recent AI Requests ({data.ai_activity?.recent?.length || 0})</h3>
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="text-left text-[#6B7280] border-b border-[#E5E7EB]">
                          <th className="py-2">Time</th>
                          <th className="py-2">Model</th>
                          <th className="py-2">Endpoint</th>
                          <th className="py-2">Tokens (In/Out)</th>
                          <th className="py-2">Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(data.ai_activity?.recent || []).map((r) => (
                          <tr key={r.id} className="border-b border-[#E5E7EB]/60">
                            <td className="py-2 text-[#6B7280]">{fmtDate(r.created_at)}</td>
                            <td className="py-2 text-[#111827]">{r.provider} · {r.model_id}</td>
                            <td className="py-2">{r.endpoint}</td>
                            <td className="py-2 font-mono">{r.prompt_tokens} / {r.completion_tokens}</td>
                            <td className={`py-2 font-medium ${r.success ? 'text-emerald-700' : 'text-rose-700'}`}>{r.status_code} ({r.duration_ms}ms)</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {subTab === 'files' && (
                <div className="space-y-4">
                  <div className="p-4 rounded-2xl bg-white border border-[#E5E7EB] space-y-2">
                    <h3 className="text-xs font-semibold text-[#111827]">Uploaded Images &amp; Documents Metadata (Contents Hidden)</h3>
                    {[...(data.uploads?.chat_attachments || []), ...(data.uploads?.knowledge_documents || [])].length === 0 ? (
                      <p className="text-xs text-[#6B7280]">No files uploaded.</p>
                    ) : (
                      [...(data.uploads?.chat_attachments || []), ...(data.uploads?.knowledge_documents || [])].map((f, idx) => (
                        <div key={`${f.filename}-${idx}`} className="p-3 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] text-xs flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="font-medium text-[#111827] truncate">{f.filename}</div>
                            <div className="text-[11px] text-[#6B7280]">
                              {f.mime_type || f.file_type} · {fmtBytes(f.file_size)}
                              {f.page_count ? ` · ${f.page_count} page(s)` : ''}
                              {f.is_scanned ? ' · Scanned OCR' : ''}
                            </div>
                          </div>
                          <div className="text-[11px] text-[#6B7280] shrink-0">{fmtDate(f.created_at)}</div>
                        </div>
                      ))
                    )}
                  </div>
                  <div className="space-y-2">
                    <h3 className="text-xs font-semibold text-[#111827]">File Analysis, Previews &amp; Downloads</h3>
                    {renderEventList(data.uploads?.file_events, 'No file download or analysis events recorded.')}
                  </div>
                </div>
              )}

              {subTab === 'navigation' && renderEventList(data.navigation_history, 'No navigation or feature events recorded.')}

              {subTab === 'logins' && (
                <div className="space-y-4">
                  <div className="space-y-2">
                    <h3 className="text-xs font-semibold text-[#111827]">Structured Device Login History</h3>
                    {!(data.device_login_history || []).length ? (
                      <div className="text-xs text-[#6B7280] py-3">No device login history recorded yet.</div>
                    ) : (
                      (data.device_login_history || []).map((lh) => {
                        const DevIcon = lh.device_category === 'Mobile' ? Smartphone : lh.device_category === 'Tablet' ? Tablet : Monitor;
                        const modelStr = [lh.device_brand, lh.device_model].filter((x) => x && x !== 'Not Available').join(' ');
                        return (
                          <div key={`dlh-${lh.id}`} className="p-3 rounded-xl bg-white border border-[#E5E7EB] text-xs flex items-start justify-between gap-3">
                            <div className="flex items-start gap-2.5 min-w-0">
                              <DevIcon className="w-4 h-4 text-[#7C3AED] shrink-0 mt-0.5" />
                              <div className="space-y-0.5 min-w-0">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="px-2 py-0.5 rounded bg-[#F5F3FF] text-[#6D28D9] text-[10px] font-semibold uppercase">{(lh.auth_method || '').replace('_', ' ')}</span>
                                  <span className={`px-2 py-0.5 rounded text-[10px] font-semibold uppercase border ${lh.outcome === 'success' ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-rose-50 border-rose-200 text-rose-700'}`}>{lh.outcome}</span>
                                  {lh.is_new_device && <span className="px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800 text-[10px]">New Device</span>}
                                  {lh.is_suspicious && <span className="px-2 py-0.5 rounded bg-rose-50 border border-rose-200 text-rose-700 text-[10px]">Suspicious</span>}
                                  <span className="font-medium text-[#111827]">{modelStr || `${lh.os_name} ${lh.device_category}`}</span>
                                </div>
                                <div className="text-[11px] text-[#6B7280]">
                                  OS: {lh.os_name} {lh.os_version} · Browser: {lh.browser_name} {lh.browser_version} · Screen: {lh.screen_resolution} · {lh.browser_language} ({lh.timezone})
                                </div>
                                <div className="text-[11px] text-[#6B7280]">
                                  Location: {lh.approx_location} {lh.suspicious_reason ? `· Alert: ${lh.suspicious_reason}` : ''}
                                </div>
                              </div>
                            </div>
                            <div className="text-[11px] text-[#6B7280] text-right shrink-0">
                              <div>In: {fmtDate(lh.login_at)}</div>
                              {lh.logout_at && <div>Out: {fmtDate(lh.logout_at)}</div>}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                  <div className="space-y-2">
                    <h3 className="text-xs font-semibold text-[#111827]">Authentication Audit Events</h3>
                    {renderEventList(data.login_history, 'No auth modification events recorded.')}
                  </div>
                </div>
              )}

              {subTab === 'devices' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="text-xs text-[#6B7280]">
                      Recognized browsers &amp; devices (unverified client-reported specs; restricted fields show Not Available).
                    </div>
                    {canWrite && (
                      <button type="button" onClick={handleForceLogoutAll} className="px-3 py-1 rounded-xl border border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100 text-xs font-medium inline-flex items-center gap-1 transition">
                        <LogOut className="w-3.5 h-3.5" /> Force Logout All Sessions
                      </button>
                    )}
                  </div>
                  {(data.devices || []).length === 0 ? (
                    <div className="text-xs text-[#6B7280] py-6 text-center">No recognized devices recorded yet.</div>
                  ) : (
                    (data.devices || []).map((d) => {
                      const DevIcon = d.device_category === 'Mobile' ? Smartphone : d.device_category === 'Tablet' ? Tablet : Monitor;
                      const modelStr = [d.device_brand, d.device_model].filter((x) => x && x !== 'Not Available').join(' ');
                      return (
                        <div key={`dev-${d.id}`} className="p-3.5 rounded-xl bg-white border border-[#E5E7EB] text-xs flex items-start justify-between gap-3">
                          <div className="flex items-start gap-3 min-w-0">
                            <DevIcon className="w-5 h-5 text-[#7C3AED] shrink-0 mt-0.5" />
                            <div className="space-y-1 min-w-0">
                              <div className="font-semibold text-[#111827] flex items-center gap-2 flex-wrap">
                                <span>{d.device_category} · {modelStr || 'Model Not Available'}</span>
                                <span className={`px-2 py-0.5 rounded-full text-[10px] border ${d.active_sessions > 0 ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-[#F3F4F6] border-[#E5E7EB] text-[#6B7280]'}`}>
                                  {d.active_sessions > 0 ? `${d.active_sessions} Active` : 'Inactive'}
                                </span>
                                <span className="px-2 py-0.5 rounded bg-[#F8F9FC] border border-[#E5E7EB] text-[#6B7280] text-[10px]">Client Reported</span>
                              </div>
                              <div className="text-[11px] text-[#6B7280]">
                                OS: {d.os_name} ({d.os_version}) · Browser: {d.browser_name} ({d.browser_version})
                              </div>
                              <div className="text-[11px] text-[#6B7280]">
                                Screen: {d.screen_resolution} · Language: {d.browser_language} · Timezone: {d.timezone} · Location: {d.last_approx_location}
                              </div>
                              <div className="text-[10px] font-mono text-[#6B7280]">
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
                      <button type="button" onClick={handleForceLogoutAll} className="px-3 py-1 rounded-xl border border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100 text-xs font-medium inline-flex items-center gap-1">
                        <LogOut className="w-3.5 h-3.5" /> Force Logout All
                      </button>
                    )}
                  </div>
                  {(data.user_sessions || []).length > 0 ? (
                    (data.user_sessions || []).map((s) => {
                      const DevIcon = s.device_category === 'Mobile' ? Smartphone : s.device_category === 'Tablet' ? Tablet : Monitor;
                      const modelStr = [s.device_brand, s.device_model].filter((x) => x && x !== 'Not Available').join(' ');
                      return (
                        <div key={`us-${s.id}`} className="p-3 rounded-xl bg-white border border-[#E5E7EB] text-xs flex items-center justify-between gap-2">
                          <div className="flex items-start gap-2.5">
                            <DevIcon className="w-4 h-4 text-[#7C3AED] shrink-0 mt-0.5" />
                            <div>
                              <div className="font-medium text-[#111827] flex items-center gap-2 flex-wrap">
                                <span>{s.browser_name} {s.browser_version} on {s.os_name} {s.os_version} ({s.device_category})</span>
                                {modelStr && <span className="text-[#6B7280]">· {modelStr}</span>}
                                <span className="px-1.5 py-0.5 rounded bg-[#F5F3FF] text-[#6D28D9] text-[10px] uppercase">{(s.auth_method || '').replace('_', ' ')}</span>
                              </div>
                              <div className="text-[11px] text-[#6B7280] mt-0.5">
                                {s.approx_location} · Path: <span className="font-mono">{s.last_path || '/'}</span> · Duration: {Math.round((s.duration_seconds || 0) / 60)} min
                              </div>
                              <div className="text-[11px] text-[#6B7280]">
                                Login: {fmtDate(s.login_at)} · Last active: {fmtDate(s.last_active_at)} {s.logout_at ? `· Ended: ${fmtDate(s.logout_at)}` : ''}
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] uppercase border ${s.status === 'active' ? (s.is_online ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-[#F5F3FF] border-[#DDD6FE] text-[#6D28D9]') : s.status === 'revoked' ? 'bg-rose-50 border-rose-200 text-rose-700' : 'bg-[#F3F4F6] border-[#E5E7EB] text-[#6B7280]'}`}>
                              {s.status === 'active' ? (s.is_online ? 'Active (Online)' : 'Active') : s.status}
                            </span>
                            {s.status === 'active' && canWrite && (
                              <button type="button" onClick={() => handleRevokeTrackedSession(s.id)} className="px-2.5 py-1 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 text-[11px] font-medium">
                                Revoke
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })
                  ) : (
                    (data.sessions || []).map((s) => (
                      <div key={s.id} className="p-3 rounded-xl bg-white border border-[#E5E7EB] text-xs flex items-center justify-between gap-2">
                        <div>
                          <div className="font-medium text-[#111827] flex items-center gap-2">
                            <Globe className="w-3.5 h-3.5 text-[#7C3AED]" />
                            {s.browser} on {s.os} ({s.device_type}) · {s.approx_location}
                          </div>
                          <div className="text-[11px] text-[#6B7280] mt-0.5">
                            Last path: <span className="font-mono">{s.last_path || '/'}</span> · Duration: {Math.round((s.duration_seconds || 0) / 60)} min · Last seen: {fmtDate(s.last_seen_at)}
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] border ${s.is_revoked ? 'bg-rose-50 border-rose-200 text-rose-700' : s.is_online ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-[#F3F4F6] border-[#E5E7EB] text-[#6B7280]'}`}>
                            {s.is_revoked ? 'Revoked' : s.is_online ? 'Online' : 'Idle'}
                          </span>
                          {!s.is_revoked && canWrite && (
                            <button type="button" onClick={() => handleRevokeSession(s.id)} className="px-2.5 py-1 rounded-lg border border-rose-200 bg-rose-50 text-rose-700 text-[11px] font-medium">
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

              {subTab === 'locations' && (
                <div className="space-y-3">
                  <div className="p-3 rounded-xl bg-white border border-[#E5E7EB] text-xs flex flex-wrap items-center justify-between gap-2">
                    <span>
                      Location Consent Preference: <strong className="uppercase text-[#6D28D9]">{u?.location_consent_status || 'unset'}</strong>
                    </span>
                    <span className="text-[#6B7280]">
                      Coordinate Precision: <strong>{u?.retain_precise_coordinates ? 'Exact Consented' : 'City-Level Approximate'}</strong>
                    </span>
                  </div>
                  {(!data.login_locations || data.login_locations.length === 0) ? (
                    <div className="text-xs text-[#6B7280] py-6 text-center">No consented or permission-status location records stored for this user.</div>
                  ) : (
                    data.login_locations.map((loc) => (
                      <div key={loc.id} className="p-3 rounded-xl bg-white border border-[#E5E7EB] text-xs flex flex-wrap items-start justify-between gap-2">
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${loc.consent_status === 'granted' ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-[#F3F4F6] border-[#E5E7EB] text-[#6B7280]'}`}>
                              {loc.consent_status.toUpperCase()}
                            </span>
                            <span className="font-semibold text-[#111827]">{loc.display_location || 'Coordinates not shared'}</span>
                            {loc.is_unusual_location && (
                              <span className="px-1.5 py-0.5 rounded bg-rose-50 border border-rose-200 text-rose-700 text-[10px] font-semibold">Unusual</span>
                            )}
                          </div>
                          <div className="text-[11px] text-[#6B7280]">
                            {loc.device_category} · {loc.browser_name} / {loc.os_name} · {loc.auth_method.replace('_', ' ')} · {loc.precision_level}
                            {loc.latitude !== null && loc.longitude !== null ? ` · (${loc.latitude}, ${loc.longitude})` : ''}
                          </div>
                        </div>
                        <div className="text-[11px] text-[#6B7280] shrink-0">{fmtDate(loc.captured_at || loc.created_at)}</div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {subTab === 'analytics' && (
                <div className="space-y-5">
                  <div className="p-4 rounded-2xl bg-white border border-[#E5E7EB] space-y-2">
                    <h3 className="text-xs font-semibold text-[#111827]">14-Day Activity &amp; AI Requests</h3>
                    <div className="h-56">
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={data.usage_analytics?.timeseries || []}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
                          <XAxis dataKey="date" stroke="#6B7280" fontSize={11} />
                          <YAxis stroke="#6B7280" fontSize={11} />
                          <Tooltip contentStyle={{ backgroundColor: '#FFFFFF', borderColor: '#E5E7EB', borderRadius: 12 }} />
                          <Area type="monotone" dataKey="events" stroke="#7C3AED" fill="#7C3AED" fillOpacity={0.14} name="Events" />
                          <Area type="monotone" dataKey="ai_calls" stroke="#0EA5E9" fill="#0EA5E9" fillOpacity={0.14} name="AI Calls" />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                  <div className="p-4 rounded-2xl bg-white border border-[#E5E7EB] space-y-2">
                    <h3 className="text-xs font-semibold text-[#111827]">Feature Usage Breakdown</h3>
                    <div className="h-52">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={data.usage_analytics?.features || []}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
                          <XAxis dataKey="feature" stroke="#6B7280" fontSize={11} />
                          <YAxis stroke="#6B7280" fontSize={11} />
                          <Tooltip contentStyle={{ backgroundColor: '#FFFFFF', borderColor: '#E5E7EB', borderRadius: 12 }} />
                          <Bar dataKey="count" fill="#7C3AED" radius={[6, 6, 0, 0]} />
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
        <div className="fixed inset-0 z-60 flex items-center justify-center p-4 bg-black/30 backdrop-blur-sm">
          <div className="max-w-2xl w-full max-h-[80vh] bg-white border border-[#E5E7EB] rounded-2xl flex flex-col overflow-hidden shadow-nexus-lg text-[#111827]">
            <div className="p-4 border-b border-[#E5E7EB] bg-[#F8F9FC] flex items-center justify-between">
              <div>
                <div className="text-sm font-bold text-[#111827]">{sharedChatModal.conversation.title}</div>
                <div className="text-[11px] text-[#7C3AED]">Explicitly user-shared conversation · Admin review logged in Audit Trail</div>
              </div>
              <button type="button" onClick={() => setSharedChatModal(null)} className="p-1.5 rounded-lg bg-white border border-[#E5E7EB]">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-3 text-xs">
              {sharedChatModal.messages.map((m) => (
                <div key={m.id} className={`p-3 rounded-xl border ${m.role === 'user' ? 'bg-[#F8F9FC] border-[#E5E7EB]' : 'bg-[#F5F3FF] border-[#DDD6FE]'}`}>
                  <div className="text-[10px] text-[#6B7280] uppercase mb-1">{m.role} {m.model ? `· ${m.model}` : ''}</div>
                  <div className="whitespace-pre-wrap text-[#111827]">{m.content}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
