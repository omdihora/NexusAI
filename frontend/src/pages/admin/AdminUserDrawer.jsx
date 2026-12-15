import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Ban,
  CheckCircle2,
  FileText,
  Globe,
  Laptop,
  ScanFace,
  Shield,
  Sliders,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../../services/api';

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
  const [subTab, setSubTab] = useState('timeline');
  const [catFilter, setCatFilter] = useState('');
  const [page, setPage] = useState(1);
  const [reqLimit, setReqLimit] = useState('0');
  const [tokLimit, setTokLimit] = useState('0');
  const [roleDraft, setRoleDraft] = useState('user');
  const [suspendReason, setSuspendReason] = useState('');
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
  }, [userId, page, catFilter]);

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

  const canWrite = actorRole === 'admin' || actorRole === 'superadmin';
  const u = data?.user;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/65 backdrop-blur-sm">
      <div className="w-full max-w-3xl h-full nexus-surface border-l border-[var(--border-color)] flex flex-col shadow-2xl">
        <div className="px-6 py-4 border-b border-[var(--border-color)] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-bold truncate">{u?.name || u?.email || 'User Profile'}</h2>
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
            </div>
            <p className="text-xs nexus-muted truncate">{u?.email}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl border border-[var(--border-color)] hover:border-violet-500"
            aria-label="Close user inspector"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {error && <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs">{error}</div>}
          {notice && <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs">{notice}</div>}

          {loading && !data ? (
            <div className="text-xs nexus-muted py-12 text-center">Loading permitted user metadata…</div>
          ) : u ? (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {[
                  ['Account Status', u.account_status],
                  ['Conversations / Msgs', `${u.conversations_count} / ${u.messages_count}`],
                  ['AI Calls / Tokens', `${u.ai_requests_count} / ${(u.tokens_consumed || 0).toLocaleString()}`],
                  ['Face / Passkeys', `${u.face_enrolled ? 'Face Enrolled' : 'No Face'} · ${u.passkey_count} PK`],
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
                <div><span className="nexus-muted">Last Activity:</span> {fmtDate(u.last_activity_at)}</div>
                <div><span className="nexus-muted">Analytics Consent:</span> {u.analytics_consent ? 'Opted In' : 'Opted Out'}</div>
                <div><span className="nexus-muted">Agent Runs:</span> {u.agent_runs_count}</div>
                <div><span className="nexus-muted">AI Errors / Avg Latency:</span> {u.ai_errors_count} · {u.avg_ai_latency_ms} ms</div>
              </div>

              {canWrite && (
                <div className="p-4 rounded-2xl nexus-card border space-y-4">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-violet-300 flex items-center gap-1.5">
                    <Shield className="w-3.5 h-3.5" /> Account Governance, RBAC & AI Quotas
                  </h3>
                  <div className="grid sm:grid-cols-3 gap-3">
                    <div>
                      <label className="text-[11px] nexus-muted block mb-1">Daily AI Request Cap (0 = global)</label>
                      <input
                        type="number"
                        min={0}
                        value={reqLimit}
                        onChange={(e) => setReqLimit(e.target.value)}
                        className="w-full px-3 py-1.5 rounded-xl nexus-surface border text-xs"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] nexus-muted block mb-1">Daily Token Cap (0 = global)</label>
                      <input
                        type="number"
                        min={0}
                        value={tokLimit}
                        onChange={(e) => setTokLimit(e.target.value)}
                        className="w-full px-3 py-1.5 rounded-xl nexus-surface border text-xs"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] nexus-muted block mb-1">Role (SuperAdmin for Admin+)</label>
                      <select
                        value={roleDraft}
                        onChange={(e) => setRoleDraft(e.target.value)}
                        className="w-full px-3 py-1.5 rounded-xl nexus-surface border text-xs"
                      >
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
                      onClick={() =>
                        patchUser(
                          {
                            daily_ai_request_limit: Number(reqLimit || 0),
                            daily_token_limit: Number(tokLimit || 0),
                            role: roleDraft,
                          },
                          'Permissions and limits updated.'
                        )
                      }
                      className="px-3.5 py-1.5 rounded-xl bg-violet-600 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <Sliders className="w-3.5 h-3.5" /> Save Limits & Role
                    </button>

                    {u.account_status !== 'active' ? (
                      <button
                        type="button"
                        onClick={() => patchUser({ account_status: 'active' }, 'Account activated.')}
                        className="px-3.5 py-1.5 rounded-xl bg-emerald-600/20 border border-emerald-500/40 text-emerald-300 text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" /> Activate Account
                      </button>
                    ) : (
                      <>
                        <input
                          type="text"
                          value={suspendReason}
                          onChange={(e) => setSuspendReason(e.target.value)}
                          placeholder="Suspension reason (optional)"
                          className="px-2.5 py-1.5 rounded-xl nexus-surface border text-xs"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            patchUser(
                              { account_status: 'suspended', suspended_reason: suspendReason },
                              'Account suspended and active sessions revoked.'
                            )
                          }
                          className="px-3 py-1.5 rounded-xl bg-amber-500/20 border border-amber-500/40 text-amber-300 text-xs font-semibold inline-flex items-center gap-1.5"
                        >
                          <Ban className="w-3.5 h-3.5" /> Suspend
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            patchUser(
                              { account_status: 'deactivated', suspended_reason: suspendReason },
                              'Account deactivated.'
                            )
                          }
                          className="px-3 py-1.5 rounded-xl bg-rose-500/15 border border-rose-500/40 text-rose-300 text-xs font-semibold"
                        >
                          Deactivate
                        </button>
                      </>
                    )}

                    <button
                      type="button"
                      onClick={handleDeleteUser}
                      className="ml-auto px-3 py-1.5 rounded-xl border border-rose-500/40 text-rose-300 hover:bg-rose-500/10 text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Delete User
                    </button>
                  </div>
                </div>
              )}

              <div className="flex gap-2 border-b border-[var(--border-color)] pb-2">
                {[
                  ['timeline', 'Activity Timeline', Activity],
                  ['sessions', `Sessions (${data.sessions.length})`, Laptop],
                  ['uploads', `Files Metadata (${data.uploads.chat_attachments.length + data.uploads.knowledge_documents.length})`, FileText],
                ].map(([id, label, Icon]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setSubTab(id)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 ${
                      subTab === id ? 'bg-violet-600 text-white' : 'nexus-muted hover:text-white'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" /> {label}
                  </button>
                ))}
              </div>

              {subTab === 'timeline' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <select
                      value={catFilter}
                      onChange={(e) => {
                        setCatFilter(e.target.value);
                        setPage(1);
                      }}
                      className="px-3 py-1.5 rounded-xl nexus-card border text-xs"
                    >
                      <option value="">All Categories</option>
                      <option value="auth">Authentication</option>
                      <option value="navigation">Navigation</option>
                      <option value="chat">Chat / AI</option>
                      <option value="agent">Agents</option>
                      <option value="arena">Model Arena</option>
                      <option value="research">Research</option>
                      <option value="knowledge">Knowledge Base</option>
                      <option value="file">File Metadata</option>
                      <option value="security">Security</option>
                    </select>
                    <span className="text-[11px] nexus-muted">
                      Privacy Note: Prompts, chat text, file text & biometric vectors are excluded.
                    </span>
                  </div>

                  <div className="space-y-2">
                    {data.timeline.length === 0 ? (
                      <div className="text-xs nexus-muted py-6 text-center">No permitted events recorded in this filter.</div>
                    ) : (
                      data.timeline.map((ev) => (
                        <div key={ev.id} className="p-3 rounded-xl nexus-card border text-xs flex items-start justify-between gap-3">
                          <div className="space-y-0.5 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="px-2 py-0.5 rounded-md bg-violet-500/15 text-violet-300 text-[10px] font-semibold uppercase">
                                {ev.category}
                              </span>
                              <span className="font-semibold">{ev.action}</span>
                              {ev.path && <span className="nexus-muted font-mono text-[11px] truncate">{ev.path}</span>}
                            </div>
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

                  {data.timeline_pagination.total_pages > 1 && (
                    <div className="flex items-center justify-between text-xs pt-2">
                      <button
                        type="button"
                        disabled={page <= 1}
                        onClick={() => setPage((p) => p - 1)}
                        className="px-3 py-1 rounded-lg border border-[var(--border-color)] disabled:opacity-40"
                      >
                        Prev
                      </button>
                      <span className="nexus-muted">
                        Page {data.timeline_pagination.page} / {data.timeline_pagination.total_pages}
                      </span>
                      <button
                        type="button"
                        disabled={page >= data.timeline_pagination.total_pages}
                        onClick={() => setPage((p) => p + 1)}
                        className="px-3 py-1 rounded-lg border border-[var(--border-color)] disabled:opacity-40"
                      >
                        Next
                      </button>
                    </div>
                  )}
                </div>
              )}

              {subTab === 'sessions' && (
                <div className="space-y-2">
                  {data.sessions.map((s) => (
                    <div key={s.id} className="p-3 rounded-xl nexus-card border text-xs flex items-center justify-between gap-2">
                      <div>
                        <div className="font-medium flex items-center gap-2">
                          <Globe className="w-3.5 h-3.5 text-cyan-400" />
                          {s.browser} on {s.os} ({s.device_type}) · {s.approx_location}
                        </div>
                        <div className="text-[11px] nexus-muted mt-0.5">
                          Last path: {s.last_path || '/'} · Duration: {Math.round((s.duration_seconds || 0) / 60)} min · Seen: {fmtDate(s.last_seen_at)}
                        </div>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] ${
                          s.is_online ? 'bg-emerald-500/15 text-emerald-300' : 'bg-slate-500/15 text-slate-300'
                        }`}
                      >
                        {s.is_online ? 'Online' : 'Idle'}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {subTab === 'uploads' && (
                <div className="space-y-2">
                  {[...data.uploads.chat_attachments, ...data.uploads.knowledge_documents].map((f, idx) => (
                    <div key={`${f.filename}-${idx}`} className="p-3 rounded-xl nexus-card border text-xs flex items-center justify-between gap-2">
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
                  ))}
                </div>
              )}
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
