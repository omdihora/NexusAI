import React, { useEffect, useState } from 'react';
import { AlertTriangle, Brain, Check, Download, Edit3, History, Plus, Search, ShieldAlert, Trash2, UserCheck, X } from 'lucide-react';
import { api, resolveApiUrl } from '../../services/api';

const CATEGORIES = ['all', 'assistant_name', 'identity', 'preference', 'goal', 'habit', 'schedule', 'skill', 'education', 'interest', 'general', 'sensitive'];

export default function AssistantMemoryTab({ onChanged }) {
  const [memories, setMemories] = useState([]);
  const [profileFacts, setProfileFacts] = useState({});
  const [consent, setConsent] = useState({ memory_enabled: true, auto_memory_extraction: true, sensitive_memory_consent: false });
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('all');
  const [newContent, setNewContent] = useState('');
  const [newCat, setNewCat] = useState('preference');
  const [editingId, setEditingId] = useState(null);
  const [editDraft, setEditDraft] = useState('');
  const [historyData, setHistoryData] = useState(null);
  const [confirmWipe, setConfirmWipe] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const load = async () => {
    try {
      const p = new URLSearchParams();
      if (q.trim()) p.set('q', q.trim());
      if (category !== 'all') p.set('category', category);
      const data = await api(`assistant/memories/?${p.toString()}`);
      setMemories(data.memories || []);
      setProfileFacts(data.profile_facts || {});
      if (data.consent) setConsent(data.consent);
    } catch (e) {
      setErr(e.message);
    }
  };

  useEffect(() => {
    load();
  }, [category]);

  const handleAdd = async (e) => {
    e.preventDefault();
    if (!newContent.trim() || busy) return;
    setBusy(true);
    setErr('');
    setMsg('');
    try {
      await api('assistant/memories/', 'POST', {
        content: newContent.trim(),
        category: newCat,
        allow_sensitive: newCat === 'sensitive',
      });
      setNewContent('');
      setMsg('Memory updated and verified in database.');
      await load();
      onChanged?.();
    } catch (e2) {
      setErr(e2.message);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveEdit = async (id) => {
    if (!editDraft.trim()) return;
    try {
      await api(`assistant/memories/${id}/`, 'PATCH', { content: editDraft.trim() });
      setEditingId(null);
      setMsg('Memory updated.');
      await load();
      onChanged?.();
    } catch (e) {
      setErr(e.message);
    }
  };

  const handleDelete = async (id) => {
    try {
      await api(`assistant/memories/${id}/`, 'DELETE');
      await load();
      onChanged?.();
    } catch (e) {
      setErr(e.message);
    }
  };

  const handleViewVersions = async (id) => {
    try {
      const res = await api(`assistant/memories/${id}/versions/`);
      setHistoryData(res);
    } catch (e) {
      setErr(e.message);
    }
  };

  const handleWipeAll = async () => {
    try {
      await api('assistant/memories/', 'DELETE', { confirm: true });
      setConfirmWipe(false);
      setMsg('All saved memories, versions, embeddings, and derived summaries deleted.');
      await load();
      onChanged?.();
    } catch (e) {
      setErr(e.message);
    }
  };

  const toggleConsentFlag = async (field) => {
    try {
      const next = { [field]: !consent[field] };
      const res = await api('assistant/consent/', 'PATCH', next);
      setConsent(res);
      onChanged?.();
    } catch (e) {
      setErr(e.message);
    }
  };

  const profileRows = [
    ['Full Name', profileFacts.full_name],
    ['Date of Birth', profileFacts.date_of_birth],
    [
      profileFacts.calculated_age != null ? 'Current Age (Dynamic)' : 'Reported Age',
      profileFacts.current_age != null ? `${profileFacts.current_age} yrs` : null,
    ],
    ['Assistant Name', profileFacts.assistant_name],
    ['Occupation', profileFacts.occupation],
    ['Education', profileFacts.education],
    ['Saved City', profileFacts.city_location],
    ['Working Hours', profileFacts.working_hours],
  ].filter(([, val]) => Boolean(val));

  return (
    <div className="space-y-4">
      <div className="p-4 sm:p-5 rounded-2xl bg-white border border-[#E5E7EB] flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-[#111827] flex items-center gap-2">
            <Brain className="w-4 h-4 text-[#7C3AED]" /> Persistent AI Memory
          </h2>
          <p className="text-xs text-[#6B7280] mt-0.5">
            Stored securely in Supabase PostgreSQL against your account and recalled across chats, devices, and AI models.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => toggleConsentFlag('memory_enabled')}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition ${
              consent.memory_enabled ? 'bg-[#F5F3FF] border-[#DDD6FE] text-[#6D28D9]' : 'bg-[#F8F9FC] border-[#E5E7EB] text-[#6B7280]'
            }`}
          >
            {consent.memory_enabled ? 'Memory: Enabled' : 'Memory: Paused'}
          </button>
          <a
            href={resolveApiUrl('/api/v1/assistant/memories/export/')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E5E7EB] bg-white hover:border-[#7C3AED] text-xs font-medium text-[#374151]"
          >
            <Download className="w-3.5 h-3.5" /> Export JSON
          </a>
          <button
            type="button"
            onClick={() => setConfirmWipe(true)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-xs font-medium text-rose-700"
          >
            <Trash2 className="w-3.5 h-3.5" /> Wipe All
          </button>
        </div>
      </div>

      {profileRows.length > 0 && (
        <div className="p-4 rounded-2xl bg-[#F8F9FC] border border-[#E5E7EB] space-y-2.5">
          <div className="text-xs font-semibold text-[#111827] flex items-center gap-1.5">
            <UserCheck className="w-3.5 h-3.5 text-[#7C3AED]" /> Structured Profile Facts (Verified SQL Recall)
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {profileRows.map(([lbl, val]) => (
              <div key={lbl} className="p-2.5 rounded-xl bg-white border border-[#E5E7EB]">
                <div className="text-[10px] uppercase tracking-wide text-[#6B7280]">{lbl}</div>
                <div className="text-xs font-semibold text-[#111827] mt-0.5 truncate" title={String(val)}>{val}</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {confirmWipe && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 text-rose-800 font-medium">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            Permanently delete all saved memories, versions, embeddings, preferences, and conversation summaries?
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => setConfirmWipe(false)} className="px-3 py-1.5 rounded-lg bg-white border border-rose-200 text-[#374151]">
              Cancel
            </button>
            <button type="button" onClick={handleWipeAll} className="px-3 py-1.5 rounded-lg bg-rose-600 text-white font-semibold">
              Confirm Delete All
            </button>
          </div>
        </div>
      )}

      {(err || msg) && (
        <div className={`px-3.5 py-2.5 rounded-xl border text-xs ${err ? 'bg-rose-50 border-rose-200 text-rose-700' : 'bg-emerald-50 border-emerald-200 text-emerald-700'}`}>
          {err || msg}
        </div>
      )}

      <form onSubmit={handleAdd} className="p-4 rounded-2xl bg-[#F8F9FC] border border-[#E5E7EB] flex flex-col sm:flex-row gap-2.5">
        <select
          value={newCat}
          onChange={(e) => setNewCat(e.target.value)}
          className="px-3 py-2 rounded-xl bg-white border border-[#E5E7EB] text-xs font-medium text-[#111827]"
        >
          {CATEGORIES.filter((c) => c !== 'all').map((c) => (
            <option key={c} value={c}>{c.replace('_', ' ')}</option>
          ))}
        </select>
        <input
          value={newContent}
          onChange={(e) => setNewContent(e.target.value)}
          placeholder="Add a memory (e.g., 'I prefer concise Python code examples' or 'My assistant name is Jarvis')"
          className="flex-1 px-3.5 py-2 rounded-xl bg-white border border-[#E5E7EB] text-xs text-[#111827] focus:outline-none focus:border-[#7C3AED]"
        />
        <button
          type="submit"
          disabled={busy || !newContent.trim()}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs font-semibold disabled:opacity-50"
        >
          <Plus className="w-3.5 h-3.5" /> Save Memory
        </button>
      </form>

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-3.5 h-3.5 text-[#9CA3AF] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && load()}
            placeholder="Search saved memories..."
            className="w-full pl-8 pr-3 py-2 rounded-xl bg-white border border-[#E5E7EB] text-xs"
          />
        </div>
        <button type="button" onClick={load} className="px-3 py-2 rounded-xl border border-[#E5E7EB] bg-white text-xs font-medium hover:border-[#7C3AED]">
          Filter
        </button>
        <div className="flex flex-wrap gap-1.5">
          {['all', 'identity', 'assistant_name', 'preference', 'goal', 'schedule', 'skill'].map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setCategory(c)}
              className={`px-2.5 py-1 rounded-full text-[11px] font-medium border ${
                category === c ? 'bg-[#F5F3FF] border-[#DDD6FE] text-[#6D28D9]' : 'bg-white border-[#E5E7EB] text-[#6B7280]'
              }`}
            >
              {c.replace('_', ' ')}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-2">
        {memories.length === 0 ? (
          <div className="p-8 text-center rounded-2xl border border-dashed border-[#E5E7EB] text-xs text-[#6B7280]">
            No memories found. Tell NexusAI naturally about yourself in chat, or add one above.
          </div>
        ) : (
          memories.map((m) => (
            <div key={m.id} className="p-3.5 rounded-xl bg-white border border-[#E5E7EB] flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="px-2 py-0.5 rounded-full bg-[#F5F3FF] border border-[#DDD6FE] text-[#6D28D9] font-semibold">
                    {m.category}
                  </span>
                  {m.memory_type && (
                    <span className="px-2 py-0.5 rounded-full bg-[#F8F9FC] border border-[#E5E7EB] text-[#374151]">
                      {m.memory_type}
                    </span>
                  )}
                  <span className="text-[#6B7280]">v{m.version || 1}</span>
                  <span className="text-[#6B7280]">· {Math.round((m.confidence || 0.9) * 100)}%</span>
                  <span className="text-[#9CA3AF]">· {m.source_type}</span>
                  {m.source_conversation_id && (
                    <span className="text-[#9CA3AF]">· Chat #{m.source_conversation_id}</span>
                  )}
                  {m.updated_at && (
                    <span className="text-[#9CA3AF]">· {new Date(m.updated_at).toLocaleDateString()}</span>
                  )}
                  {m.conflict_status === 'pending_clarification' && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-800 font-medium">
                      <AlertTriangle className="w-3 h-3" /> Conflict pending
                    </span>
                  )}
                </div>
                {editingId === m.id ? (
                  <div className="flex items-center gap-2 pt-1">
                    <input
                      value={editDraft}
                      onChange={(e) => setEditDraft(e.target.value)}
                      className="flex-1 px-2.5 py-1.5 rounded-lg border border-[#7C3AED] text-xs"
                    />
                    <button type="button" onClick={() => handleSaveEdit(m.id)} className="p-1.5 rounded-lg bg-[#7C3AED] text-white">
                      <Check className="w-3.5 h-3.5" />
                    </button>
                    <button type="button" onClick={() => setEditingId(null)} className="p-1.5 rounded-lg border border-[#E5E7EB]">
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <p className="text-xs text-[#111827] leading-relaxed">{m.content}</p>
                )}
                {m.conflict_status === 'pending_clarification' && m.conflict_note && (
                  <p className="text-[11px] text-amber-700">{m.conflict_note} Click edit to confirm the accurate value.</p>
                )}
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => handleViewVersions(m.id)}
                  className="p-1.5 rounded-lg text-[#6B7280] hover:text-[#7C3AED] hover:bg-[#F5F3FF]"
                  title="Version history"
                >
                  <History className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditingId(m.id);
                    setEditDraft(m.content);
                  }}
                  className="p-1.5 rounded-lg text-[#6B7280] hover:text-[#7C3AED] hover:bg-[#F5F3FF]"
                  title="Edit memory"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleDelete(m.id)}
                  className="p-1.5 rounded-lg text-[#6B7280] hover:text-rose-600 hover:bg-rose-50"
                  title="Delete memory"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {historyData && (
        <div className="fixed inset-0 z-50 bg-black/30 flex items-center justify-center p-4" onClick={() => setHistoryData(null)}>
          <div className="bg-white border border-[#E5E7EB] rounded-2xl max-w-lg w-full p-5 space-y-3 max-h-[80vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[#111827] flex items-center gap-1.5">
                <History className="w-4 h-4 text-[#7C3AED]" /> Memory Version History
              </h3>
              <button type="button" onClick={() => setHistoryData(null)} className="p-1 rounded-lg hover:bg-[#F8F9FC]">
                <X className="w-4 h-4 text-[#6B7280]" />
              </button>
            </div>
            <div className="text-xs text-[#6B7280]">
              Current key: <span className="font-mono text-[#111827]">{historyData.memory?.memory_key || 'general'}</span>
            </div>
            <div className="space-y-2">
              {(historyData.versions || []).map((v) => (
                <div key={v.id} className="p-3 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] text-xs space-y-1">
                  <div className="flex items-center justify-between text-[11px] text-[#6B7280]">
                    <span className="font-semibold text-[#6D28D9]">v{v.version_number} · {v.change_reason}</span>
                    <span>{v.created_at ? new Date(v.created_at).toLocaleString() : ''}</span>
                  </div>
                  {v.previous_content && (
                    <div className="text-[11px] text-[#6B7280] line-through">{v.previous_content}</div>
                  )}
                  <div className="text-[#111827]">{v.new_content}</div>
                </div>
              ))}
              {(!historyData.versions || historyData.versions.length === 0) && (
                <div className="text-xs text-[#6B7280] py-4 text-center">No version changes recorded yet.</div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
