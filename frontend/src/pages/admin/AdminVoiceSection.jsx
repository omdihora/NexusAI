import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Mic, RefreshCw, Search, ShieldAlert, XCircle } from 'lucide-react';
import { api } from '../../services/api';

function resultBadge(res) {
  if (res === 'success') return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  if (res === 'blocked') return 'bg-rose-50 text-rose-700 border-rose-300';
  if (res === 'failed') return 'bg-amber-50 text-amber-700 border-amber-200';
  return 'bg-slate-50 text-slate-600 border-slate-200';
}

export default function AdminVoiceSection({ onSelectUser }) {
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [data, setData] = useState({ kpis: null, profiles: [], logs: [] });

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const qs = q.trim() ? `?q=${encodeURIComponent(q.trim())}` : '';
      const res = await api(`admin/voice-profiles/${qs}`);
      setData(res);
    } catch (e) {
      setError(e?.message || 'Failed to load Voice ID records.');
    } finally {
      setLoading(false);
    }
  }, [q]);

  useEffect(() => {
    load();
  }, [load]);

  const kpis = data.kpis || {};

  return (
    <div className="max-w-7xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-[#111827] flex items-center gap-2">
            <Mic className="w-5 h-5 text-[#7C3AED]" /> Voice ID Profiles &amp; Verification Logs
          </h2>
          <p className="text-xs text-[#6B7280]">
            Encrypted speaker embeddings and raw audio are never exposed. View enrolled users, quality metrics, and blocked/failed voice attempts.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#6B7280] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search user email..."
              className="pl-8 pr-3 py-1.5 rounded-xl bg-white border border-[#E5E7EB] text-xs focus:border-[#7C3AED] focus:outline-none"
            />
          </div>
          <button
            type="button"
            onClick={load}
            disabled={loading}
            className="px-3 py-1.5 rounded-xl bg-white border border-[#E5E7EB] hover:border-[#7C3AED] text-xs font-medium inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs">{error}</div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {[
          ['Enrolled Users', kpis.total_enrolled ?? 0, 'text-[#7C3AED]'],
          ['Active Profiles', kpis.enabled_count ?? 0, 'text-emerald-700'],
          ['Verified OK', kpis.recent_success ?? 0, 'text-emerald-700'],
          ['Failed Matches', kpis.recent_failed ?? 0, 'text-amber-700'],
          ['Blocked Replay', kpis.recent_blocked ?? 0, 'text-rose-700'],
        ].map(([label, val, cls]) => (
          <div key={label} className="p-4 rounded-2xl bg-white border border-[#E5E7EB]">
            <div className="text-[11px] text-[#6B7280]">{label}</div>
            <div className={`text-2xl font-bold mt-1 ${cls}`}>{val}</div>
          </div>
        ))}
      </div>

      <div className="p-4 rounded-2xl bg-white border border-[#E5E7EB] overflow-x-auto">
        <h3 className="text-sm font-semibold text-[#111827] mb-3">
          Registered Voice Profiles ({data.profiles.length})
        </h3>
        {data.profiles.length === 0 ? (
          <div className="text-xs text-[#6B7280] py-4">No registered voice profiles found.</div>
        ) : (
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-[#6B7280] border-b border-[#E5E7EB]">
                <th className="py-2 pr-3">User</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 pr-3">Samples</th>
                <th className="py-2 pr-3">Quality</th>
                <th className="py-2 pr-3">Voice Login</th>
                <th className="py-2 pr-3">Owner-Only</th>
                <th className="py-2 pr-3">Model</th>
                <th className="py-2">Last Verified</th>
              </tr>
            </thead>
            <tbody>
              {data.profiles.map((p) => (
                <tr key={p.id} className="border-b border-[#E5E7EB]/50">
                  <td className="py-2.5 pr-3">
                    <button
                      type="button"
                      onClick={() => onSelectUser?.(p.user_id)}
                      className="text-[#6D28D9] hover:underline font-medium"
                    >
                      {p.user_email}
                    </button>
                    <div className="text-[10px] text-[#6B7280]">{p.user_name}</div>
                  </td>
                  <td className="py-2.5 pr-3">
                    {p.is_enrolled && p.is_enabled ? (
                      <span className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-medium inline-flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3" /> Active
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-full bg-slate-50 border border-slate-200 text-slate-600 text-[10px] font-medium inline-flex items-center gap-1">
                        <XCircle className="w-3 h-3" /> Disabled
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 pr-3">{p.samples}</td>
                  <td className="py-2.5 pr-3">{p.enrollment_quality ? `${Math.round(p.enrollment_quality * 100)}%` : '—'}</td>
                  <td className="py-2.5 pr-3">{p.voice_login_enabled ? 'On' : 'Off'}</td>
                  <td className="py-2.5 pr-3">{p.owner_only_commands ? 'Locked' : 'Off'}</td>
                  <td className="py-2.5 pr-3 text-[#6B7280] truncate max-w-[140px]">{p.model || '—'}</td>
                  <td className="py-2.5 text-[#6B7280]">
                    {p.last_verified ? new Date(p.last_verified).toLocaleString() : 'Never'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="p-4 rounded-2xl bg-white border border-[#E5E7EB] overflow-x-auto">
        <h3 className="text-sm font-semibold text-[#111827] mb-3 flex items-center gap-1.5">
          <ShieldAlert className="w-4 h-4 text-[#7C3AED]" /> Verification Audit Log ({data.logs.length})
        </h3>
        {data.logs.length === 0 ? (
          <div className="text-xs text-[#6B7280] py-4">No voice verification events logged yet.</div>
        ) : (
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-[#6B7280] border-b border-[#E5E7EB]">
                <th className="py-2 pr-3">User</th>
                <th className="py-2 pr-3">Type</th>
                <th className="py-2 pr-3">Result</th>
                <th className="py-2 pr-3">Similarity</th>
                <th className="py-2 pr-3">Reason</th>
                <th className="py-2">Timestamp</th>
              </tr>
            </thead>
            <tbody>
              {data.logs.map((lg) => (
                <tr key={lg.id} className="border-b border-[#E5E7EB]/50">
                  <td className="py-2 pr-3 font-medium text-[#111827]">{lg.user_email}</td>
                  <td className="py-2 pr-3 capitalize">{lg.verification_type}</td>
                  <td className="py-2 pr-3">
                    <span className={`px-2 py-0.5 rounded-full border text-[10px] font-medium uppercase ${resultBadge(lg.verification_result)}`}>
                      {lg.verification_result}
                    </span>
                  </td>
                  <td className="py-2 pr-3">{lg.similarity_score !== null ? `${Math.round(lg.similarity_score * 100)}%` : '—'}</td>
                  <td className="py-2 pr-3 text-[#6B7280]">{lg.failure_reason || '—'}</td>
                  <td className="py-2 text-[#6B7280]">{lg.created_at ? new Date(lg.created_at).toLocaleString() : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
