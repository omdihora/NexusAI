import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Eye,
  MessageSquare,
  Radio,
  RefreshCw,
  Search,
  ShieldAlert,
  Video,
  X,
} from 'lucide-react';
import { api } from '../../services/api';

function fmtDate(val) {
  if (!val) return '—';
  return new Date(val).toLocaleString();
}

function fmtDuration(sec) {
  const s = Number(sec || 0);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return rem ? `${m}m ${rem}s` : `${m}m`;
}

function statusBadge(status) {
  const map = {
    completed: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    terminated: 'bg-rose-50 text-rose-700 border-rose-200',
    in_progress: 'bg-violet-50 text-violet-700 border-violet-200',
    paused: 'bg-amber-50 text-amber-700 border-amber-200',
    created: 'bg-slate-50 text-slate-600 border-slate-200',
  };
  return map[status] || map.created;
}

function warningBadge(count) {
  if (count >= 3) return 'bg-rose-50 text-rose-700 border-rose-300';
  if (count >= 2) return 'bg-rose-50 text-rose-600 border-rose-200';
  if (count === 1) return 'bg-amber-50 text-amber-700 border-amber-200';
  return 'bg-emerald-50 text-emerald-700 border-emerald-200';
}

export default function AdminInterviewsSection({ onSelectUser }) {
  const [subTab, setSubTab] = useState('interviews'); // interviews | live
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [securityMode, setSecurityMode] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const [interviewsData, setInterviewsData] = useState({
    kpis: null,
    results: [],
    pagination: { page: 1, total: 0, total_pages: 1 },
  });
  const [liveData, setLiveData] = useState({
    results: [],
    pagination: { page: 1, total: 0, total_pages: 1 },
  });

  const [detailLoading, setDetailLoading] = useState(false);
  const [interviewDetail, setInterviewDetail] = useState(null);
  const [liveDetail, setLiveDetail] = useState(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams({ page: String(page), page_size: '20' });
      if (q.trim()) qs.set('q', q.trim());
      if (subTab === 'interviews') {
        if (status) qs.set('status', status);
        if (securityMode) qs.set('security_mode', securityMode);
        const res = await api(`admin/interviews/?${qs.toString()}`);
        setInterviewsData(res);
      } else {
        const res = await api(`admin/live-sessions/?${qs.toString()}`);
        setLiveData(res);
      }
    } catch (e) {
      setError(e.message || 'Failed to load history.');
    } finally {
      setLoading(false);
    }
  }, [subTab, q, status, securityMode, page]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openInterviewDetail = async (id) => {
    setDetailLoading(true);
    setInterviewDetail(null);
    setLiveDetail(null);
    try {
      const res = await api(`admin/interviews/${id}/`);
      setInterviewDetail(res);
    } catch (e) {
      setError(e.message || 'Failed to load interview detail.');
    } finally {
      setDetailLoading(false);
    }
  };

  const openLiveDetail = async (id) => {
    setDetailLoading(true);
    setInterviewDetail(null);
    setLiveDetail(null);
    try {
      const res = await api(`admin/live-sessions/${id}/`);
      setLiveDetail(res);
    } catch (e) {
      setError(e.message || 'Failed to load live conversation.');
    } finally {
      setDetailLoading(false);
    }
  };

  const kpis = interviewsData.kpis || {};
  const activePagination = subTab === 'interviews' ? interviewsData.pagination : liveData.pagination;

  return (
    <div className="space-y-4 max-w-7xl mx-auto">
      {/* KPI cards */}
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-3">
        <div className="p-4 rounded-2xl bg-white border border-[#E5E7EB]">
          <div className="text-[11px] text-[#6B7280]">Total Interviews</div>
          <div className="text-xl font-bold text-[#111827] mt-1">{kpis.total_interviews ?? 0}</div>
        </div>
        <div className="p-4 rounded-2xl bg-white border border-[#E5E7EB]">
          <div className="text-[11px] text-[#6B7280]">Completed</div>
          <div className="text-xl font-bold text-emerald-700 mt-1">{kpis.completed_interviews ?? 0}</div>
        </div>
        <div className="p-4 rounded-2xl bg-white border border-[#E5E7EB]">
          <div className="text-[11px] text-[#6B7280]">Strict Mode</div>
          <div className="text-xl font-bold text-amber-700 mt-1">{kpis.strict_interviews ?? 0}</div>
        </div>
        <div className="p-4 rounded-2xl bg-white border border-[#E5E7EB]">
          <div className="text-[11px] text-[#6B7280]">Terminated (3/3)</div>
          <div className="text-xl font-bold text-rose-700 mt-1">{kpis.terminated_interviews ?? 0}</div>
        </div>
        <div className="p-4 rounded-2xl bg-white border border-[#E5E7EB]">
          <div className="text-[11px] text-[#6B7280]">Security Incidents</div>
          <div className="text-xl font-bold text-rose-600 mt-1">{kpis.total_security_incidents ?? 0}</div>
        </div>
        <div className="p-4 rounded-2xl bg-white border border-[#E5E7EB]">
          <div className="text-[11px] text-[#6B7280]">Saved Nexus Live</div>
          <div className="text-xl font-bold text-sky-700 mt-1">{kpis.total_live_sessions ?? 0}</div>
        </div>
      </div>

      {/* Sub-tabs & filters */}
      <div className="p-4 rounded-2xl bg-white border border-[#E5E7EB] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-xl border border-[#E5E7EB] p-1 bg-[#F8F9FC]">
            <button
              type="button"
              onClick={() => { setSubTab('interviews'); setPage(1); }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition ${
                subTab === 'interviews' ? 'bg-white text-[#6D28D9] shadow-sm' : 'text-[#6B7280] hover:text-[#111827]'
              }`}
            >
              <Video className="w-3.5 h-3.5" /> Mock Interviews
            </button>
            <button
              type="button"
              onClick={() => { setSubTab('live'); setPage(1); }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition ${
                subTab === 'live' ? 'bg-white text-[#6D28D9] shadow-sm' : 'text-[#6B7280] hover:text-[#111827]'
              }`}
            >
              <Radio className="w-3.5 h-3.5" /> Nexus Live History
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#6B7280] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={q}
                onChange={(e) => { setQ(e.target.value); setPage(1); }}
                placeholder={subTab === 'interviews' ? 'Search user, role, type…' : 'Search user or title…'}
                className="pl-8 pr-3 py-1.5 rounded-xl border border-[#E5E7EB] text-xs bg-white focus:outline-none focus:border-[#7C3AED] w-56"
              />
            </div>
            {subTab === 'interviews' && (
              <>
                <select
                  value={securityMode}
                  onChange={(e) => { setSecurityMode(e.target.value); setPage(1); }}
                  className="px-3 py-1.5 rounded-xl border border-[#E5E7EB] text-xs bg-white focus:outline-none focus:border-[#7C3AED]"
                >
                  <option value="">All Modes</option>
                  <option value="strict">Strict Proctored</option>
                  <option value="standard">Standard</option>
                  <option value="practice">Guided Practice</option>
                </select>
                <select
                  value={status}
                  onChange={(e) => { setStatus(e.target.value); setPage(1); }}
                  className="px-3 py-1.5 rounded-xl border border-[#E5E7EB] text-xs bg-white focus:outline-none focus:border-[#7C3AED]"
                >
                  <option value="">All Statuses</option>
                  <option value="terminated">Terminated (Security)</option>
                  <option value="completed">Completed</option>
                  <option value="in_progress">In Progress</option>
                  <option value="paused">Paused</option>
                  <option value="created">Created</option>
                </select>
              </>
            )}
            <button
              type="button"
              onClick={loadData}
              className="px-3 py-1.5 rounded-xl border border-[#E5E7EB] hover:bg-[#F8F9FC] text-xs font-medium inline-flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
            </button>
          </div>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs">{error}</div>
        )}

        {/* Table */}
        <div className="overflow-x-auto">
          {subTab === 'interviews' ? (
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-[#6B7280] border-b border-[#E5E7EB]">
                  <th className="py-2 pr-3">User</th>
                  <th className="py-2 pr-3">Type / Role</th>
                  <th className="py-2 pr-3">Mode / Warnings</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 pr-3">Score</th>
                  <th className="py-2 pr-3">Progress</th>
                  <th className="py-2 pr-3">Duration</th>
                  <th className="py-2 pr-3">Created</th>
                  <th className="py-2">Action</th>
                </tr>
              </thead>
              <tbody>
                {interviewsData.results.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-8 text-center text-[#6B7280]">
                      {loading ? 'Loading interview history…' : 'No interview sessions found.'}
                    </td>
                  </tr>
                ) : (
                  interviewsData.results.map((row) => (
                    <tr key={row.id} className="border-b border-[#E5E7EB]/60 hover:bg-[#F8F9FC]/60">
                      <td className="py-2.5 pr-3">
                        <button
                          type="button"
                          onClick={() => onSelectUser?.(row.user_id)}
                          className="text-[#6D28D9] hover:underline font-medium text-left"
                        >
                          {row.user_email}
                        </button>
                      </td>
                      <td className="py-2.5 pr-3">
                        <div className="font-medium text-[#111827]">{row.target_role || row.interview_type}</div>
                        <div className="text-[11px] text-[#6B7280]">{row.interview_type} · {row.difficulty}</div>
                      </td>
                      <td className="py-2.5 pr-3">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className={`px-2 py-0.5 rounded-full border text-[10px] font-semibold capitalize ${
                            row.security_mode === 'strict'
                              ? 'bg-amber-50 text-amber-800 border-amber-200'
                              : 'bg-slate-50 text-slate-600 border-slate-200'
                          }`}>
                            {row.security_mode || 'practice'}
                          </span>
                          {(row.security_mode === 'strict' || row.warning_count > 0) && (
                            <span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${warningBadge(row.warning_count || 0)}`}>
                              {row.warning_count || 0}/3
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 pr-3">
                        <span className={`px-2 py-0.5 rounded-full border text-[11px] font-medium capitalize ${statusBadge(row.status)}`}>
                          {row.status.replace('_', ' ')}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 font-semibold">
                        {row.overall_score != null ? `${Math.round(row.overall_score)}%` : '—'}
                      </td>
                      <td className="py-2.5 pr-3">
                        {row.answers_count}/{row.question_count} answered
                      </td>
                      <td className="py-2.5 pr-3">{fmtDuration(row.duration_seconds)}</td>
                      <td className="py-2.5 pr-3 text-[#6B7280] whitespace-nowrap">{fmtDate(row.created_at)}</td>
                      <td className="py-2.5">
                        <button
                          type="button"
                          onClick={() => openInterviewDetail(row.id)}
                          className="px-2.5 py-1 rounded-lg border border-[#E5E7EB] hover:border-[#7C3AED] hover:text-[#6D28D9] text-[11px] font-medium inline-flex items-center gap-1"
                        >
                          <Eye className="w-3 h-3" /> View
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-[#6B7280] border-b border-[#E5E7EB]">
                  <th className="py-2 pr-3">User</th>
                  <th className="py-2 pr-3">Title</th>
                  <th className="py-2 pr-3">Language</th>
                  <th className="py-2 pr-3">Model</th>
                  <th className="py-2 pr-3">Messages</th>
                  <th className="py-2 pr-3">Updated</th>
                  <th className="py-2">Action</th>
                </tr>
              </thead>
              <tbody>
                {liveData.results.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-[#6B7280]">
                      {loading ? 'Loading Nexus Live history…' : 'No saved Nexus Live sessions found.'}
                    </td>
                  </tr>
                ) : (
                  liveData.results.map((row) => (
                    <tr key={row.id} className="border-b border-[#E5E7EB]/60 hover:bg-[#F8F9FC]/60">
                      <td className="py-2.5 pr-3">
                        <button
                          type="button"
                          onClick={() => onSelectUser?.(row.user_id)}
                          className="text-[#6D28D9] hover:underline font-medium text-left"
                        >
                          {row.user_email}
                        </button>
                      </td>
                      <td className="py-2.5 pr-3 font-medium text-[#111827] max-w-xs truncate">{row.title}</td>
                      <td className="py-2.5 pr-3">{row.language}</td>
                      <td className="py-2.5 pr-3 font-mono text-[11px] text-[#6B7280]">{row.model_used || '—'}</td>
                      <td className="py-2.5 pr-3">{row.message_count}</td>
                      <td className="py-2.5 pr-3 text-[#6B7280] whitespace-nowrap">{fmtDate(row.updated_at)}</td>
                      <td className="py-2.5">
                        <button
                          type="button"
                          onClick={() => openLiveDetail(row.id)}
                          className="px-2.5 py-1 rounded-lg border border-[#E5E7EB] hover:border-[#7C3AED] hover:text-[#6D28D9] text-[11px] font-medium inline-flex items-center gap-1"
                        >
                          <MessageSquare className="w-3 h-3" /> Transcript
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}
        </div>

        {/* Pagination */}
        {activePagination.total_pages > 1 && (
          <div className="flex items-center justify-between pt-2 text-xs text-[#6B7280]">
            <span>
              Page {activePagination.page} of {activePagination.total_pages} ({activePagination.total} total)
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-3 py-1 rounded-lg border border-[#E5E7EB] disabled:opacity-40"
              >
                Prev
              </button>
              <button
                type="button"
                disabled={page >= activePagination.total_pages}
                onClick={() => setPage((p) => p + 1)}
                className="px-3 py-1 rounded-lg border border-[#E5E7EB] disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Detail modal */}
      {(detailLoading || interviewDetail || liveDetail) && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-[#E5E7EB] shadow-xl w-full max-w-4xl max-h-[88vh] flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#E5E7EB] flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-[#111827]">
                  {detailLoading
                    ? 'Loading details…'
                    : interviewDetail
                      ? `${interviewDetail.session.target_role || interviewDetail.session.interview_type} · ${interviewDetail.session.user_email}`
                      : `${liveDetail.session.title} · ${liveDetail.session.user_email}`}
                </h3>
                {interviewDetail && (
                  <p className="text-[11px] text-[#6B7280]">
                    {interviewDetail.session.difficulty} · {interviewDetail.session.status} · Score:{' '}
                    {interviewDetail.session.overall_score != null ? `${Math.round(interviewDetail.session.overall_score)}%` : '—'} ·{' '}
                    {fmtDate(interviewDetail.session.created_at)}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => { setInterviewDetail(null); setLiveDetail(null); }}
                className="p-1.5 rounded-lg hover:bg-[#F8F9FC] text-[#6B7280]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 text-xs">
              {detailLoading && <div className="py-12 text-center text-[#6B7280]">Fetching transcript and evaluation…</div>}

              {interviewDetail && (
                <>
                  {(interviewDetail.session.security_mode === 'strict' || (interviewDetail.security_incidents?.length || 0) > 0) && (
                    <div className={`p-4 rounded-xl border space-y-2.5 ${
                      interviewDetail.session.status === 'terminated'
                        ? 'bg-rose-50/70 border-rose-300'
                        : 'bg-amber-50/60 border-amber-200'
                    }`}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="font-bold text-[#111827] inline-flex items-center gap-1.5">
                          <ShieldAlert className={`w-4 h-4 ${interviewDetail.session.status === 'terminated' ? 'text-rose-600' : 'text-amber-600'}`} />
                          Strict Proctoring Activity · Warnings: {interviewDetail.session.warning_count || 0}/3
                        </div>
                        {interviewDetail.session.status === 'terminated' && (
                          <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-bold">
                            TERMINATED
                          </span>
                        )}
                      </div>
                      {interviewDetail.session.termination_reason && (
                        <div className="text-rose-700 font-medium">
                          Termination reason: {interviewDetail.session.termination_reason}
                        </div>
                      )}
                      {(!interviewDetail.security_incidents || interviewDetail.security_incidents.length === 0) ? (
                        <div className="text-[#4B5563]">No confirmed security violations recorded for this strict interview.</div>
                      ) : (
                        <div className="space-y-2">
                          {interviewDetail.security_incidents.map((inc) => (
                            <div key={inc.incident_id} className="p-3 rounded-lg bg-white border border-[#E5E7EB] space-y-1">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-semibold text-rose-700">
                                  Warning {inc.warning_number}/3 · {inc.incident_type}
                                </span>
                                <span className="text-[11px] text-[#6B7280]">{fmtDate(inc.created_at)}</span>
                              </div>
                              <div className="text-[#111827]">{inc.description}</div>
                              {inc.evidence && Object.keys(inc.evidence).length > 0 && (
                                <div className="text-[10px] font-mono text-[#6B7280] break-all">
                                  Evidence: {JSON.stringify(inc.evidence)}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {interviewDetail.questions.length === 0 ? (
                    <div className="text-[#6B7280]">No questions recorded yet for this session.</div>
                  ) : (
                    interviewDetail.questions.map((item) => (
                      <div key={item.id} className="p-4 rounded-xl border border-[#E5E7EB] bg-[#F8F9FC] space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="font-semibold text-[#111827]">
                            Q{item.sequence}. {item.question}
                          </div>
                          {item.answer?.score != null && (
                            <span className="px-2 py-0.5 rounded-full bg-white border border-[#E5E7EB] font-semibold text-[#6D28D9] shrink-0">
                              {Math.round(item.answer.score)}%
                            </span>
                          )}
                        </div>
                        {item.answer ? (
                          <div className="space-y-1.5">
                            <div className="p-3 rounded-lg bg-white border border-[#E5E7EB] text-[#111827]">
                              <span className="text-[10px] font-semibold uppercase text-[#6B7280] block mb-0.5">
                                Candidate Transcript {item.answer.skipped ? '(Skipped)' : ''}
                              </span>
                              {item.answer.transcript || '—'}
                            </div>
                            <div className="flex flex-wrap gap-3 text-[11px] text-[#6B7280]">
                              <span className="inline-flex items-center gap-1">
                                <Clock className="w-3 h-3" /> {fmtDuration(Math.round(item.answer.duration_seconds || 0))}
                              </span>
                              {item.answer.model_used && <span>Model: {item.answer.model_used}</span>}
                              {item.answer.coverage != null && <span>Coverage: {Math.round(item.answer.coverage * 100)}%</span>}
                            </div>
                            {Array.isArray(item.answer.evaluation?.strengths) && item.answer.evaluation.strengths.length > 0 && (
                              <div className="text-emerald-700 inline-flex items-start gap-1">
                                <CheckCircle2 className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                                <span>{item.answer.evaluation.strengths.join(' ')}</span>
                              </div>
                            )}
                          </div>
                        ) : (
                          <div className="text-[#6B7280] italic">Not answered.</div>
                        )}
                      </div>
                    ))
                  )}

                  {interviewDetail.coaching_events?.length > 0 && (
                    <div className="p-4 rounded-xl border border-[#E5E7EB] space-y-2">
                      <div className="font-semibold text-[#111827]">Coaching Events ({interviewDetail.coaching_events.length})</div>
                      <div className="space-y-1 max-h-40 overflow-y-auto">
                        {interviewDetail.coaching_events.map((ev) => (
                          <div key={ev.id} className="text-[11px] text-[#4B5563]">
                            <span className="font-mono text-[#6B7280]">[{Math.round(ev.timestamp_ms / 1000)}s]</span>{' '}
                            <span className="font-medium">{ev.event_type}:</span> {ev.message}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}

              {liveDetail && (
                <div className="space-y-2.5">
                  {liveDetail.messages.length === 0 ? (
                    <div className="text-[#6B7280]">No messages saved in this live session.</div>
                  ) : (
                    liveDetail.messages.map((m) => (
                      <div
                        key={m.id}
                        className={`p-3 rounded-xl border ${
                          m.role === 'user'
                            ? 'bg-violet-50 border-violet-200 ml-8'
                            : 'bg-[#F8F9FC] border-[#E5E7EB] mr-8'
                        }`}
                      >
                        <div className="flex items-center justify-between text-[10px] font-semibold uppercase text-[#6B7280] mb-1">
                          <span>{m.role === 'user' ? 'User' : `Nexus AI${m.model_used ? ` · ${m.model_used}` : ''}`}</span>
                          <span>{fmtDate(m.created_at)}</span>
                        </div>
                        <div className="text-[#111827] whitespace-pre-wrap">{m.content}</div>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
