import React, { useEffect, useState } from 'react';
import { BookHeart, Bot, Check, Download, Loader2, Shield, Sparkles, Trash2, Wand2 } from 'lucide-react';
import { api, resolveApiUrl } from '../../services/api';

export function AssistantJournalTab() {
  const [entries, setEntries] = useState([]);
  const [q, setQ] = useState('');
  const [entryDate, setEntryDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [mood, setMood] = useState('focused');
  const [draftBusy, setDraftBusy] = useState(false);
  const [err, setErr] = useState('');

  const load = async () => {
    try {
      const data = await api(`assistant/journal/${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ''}`);
      setEntries(data.entries || []);
    } catch (e) {
      setErr(e.message);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleSave = async (e) => {
    e.preventDefault();
    if (!content.trim()) return;
    try {
      await api('assistant/journal/', 'POST', {
        entry_date: entryDate,
        title: title.trim() || `Journal · ${entryDate}`,
        content: content.trim(),
        mood,
      });
      setTitle('');
      setContent('');
      await load();
    } catch (e2) {
      setErr(e2.message);
    }
  };

  const handleAiDraft = async () => {
    setDraftBusy(true);
    try {
      await api('assistant/journal/', 'POST', { mode: 'ai_draft', entry_date: entryDate });
      await load();
    } catch (e) {
      setErr(e.message);
    } finally {
      setDraftBusy(false);
    }
  };

  const approveEntry = async (entry) => {
    try {
      await api(`assistant/journal/${entry.id}/`, 'PATCH', {
        user_approved: true,
        content: entry.content || entry.ai_draft,
      });
      await load();
    } catch (e) {
      setErr(e.message);
    }
  };

  const deleteEntry = async (id) => {
    try {
      await api(`assistant/journal/${id}/`, 'DELETE');
      await load();
    } catch (e) {
      setErr(e.message);
    }
  };

  return (
    <div className="space-y-4">
      <div className="p-4 sm:p-5 rounded-2xl bg-white border border-[#E5E7EB] flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-[#111827] flex items-center gap-2">
            <BookHeart className="w-4 h-4 text-[#7C3AED]" /> Private AI Daily Journal
          </h2>
          <p className="text-xs text-[#6B7280] mt-0.5">
            Drafts are grounded strictly in your verified recorded activities and tasks. Private to your account only.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={draftBusy}
            onClick={handleAiDraft}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#F5F3FF] border border-[#DDD6FE] text-[#6D28D9] text-xs font-semibold"
          >
            {draftBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wand2 className="w-3.5 h-3.5" />}
            Generate Draft for {entryDate}
          </button>
          <a
            href={resolveApiUrl('/api/v1/assistant/journal/export/')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#E5E7EB] bg-white text-xs font-medium"
          >
            <Download className="w-3.5 h-3.5" /> Export MD
          </a>
        </div>
      </div>

      {err && <div className="px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">{err}</div>}

      <form onSubmit={handleSave} className="p-4 rounded-2xl bg-[#F8F9FC] border border-[#E5E7EB] space-y-2.5">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <input type="date" value={entryDate} onChange={(e) => setEntryDate(e.target.value)} className="px-3 py-2 rounded-xl bg-white border border-[#E5E7EB] text-xs" />
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Entry title" className="px-3 py-2 rounded-xl bg-white border border-[#E5E7EB] text-xs" />
          <select value={mood} onChange={(e) => setMood(e.target.value)} className="px-3 py-2 rounded-xl bg-white border border-[#E5E7EB] text-xs">
            {['focused', 'grateful', 'calm', 'energized', 'tired', 'stressed'].map((m) => (
              <option key={m} value={m}>Mood: {m}</option>
            ))}
          </select>
        </div>
        <textarea
          rows={3}
          value={content}
          onChange={(e) => setContent(e.target.value)}
          placeholder="Write your reflection, achievements, or challenges..."
          className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#E5E7EB] text-xs"
        />
        <div className="flex justify-end">
          <button type="submit" className="px-4 py-2 rounded-xl bg-[#7C3AED] text-white text-xs font-semibold hover:bg-[#6D28D9]">
            Save Journal Entry
          </button>
        </div>
      </form>

      <div className="flex gap-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search journal entries..." className="flex-1 px-3 py-2 rounded-xl bg-white border border-[#E5E7EB] text-xs" />
        <button type="button" onClick={load} className="px-3.5 py-2 rounded-xl border border-[#E5E7EB] bg-white text-xs font-medium">Search</button>
      </div>

      <div className="space-y-2.5">
        {entries.map((je) => (
          <div key={je.id} className="p-4 rounded-2xl bg-white border border-[#E5E7EB] space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-sm font-semibold text-[#111827]">{je.title}</div>
                <div className="text-[11px] text-[#6B7280] flex flex-wrap gap-2">
                  <span>{je.entry_date}</span>
                  {je.mood && <span>· Mood: {je.mood}</span>}
                  {!je.user_approved && <span className="px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-700">AI Draft Pending Approval</span>}
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                {!je.user_approved && (
                  <button type="button" onClick={() => approveEntry(je)} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#7C3AED] text-white text-[11px] font-semibold">
                    <Check className="w-3 h-3" /> Approve & Save
                  </button>
                )}
                <button type="button" onClick={() => deleteEntry(je.id)} className="p-1.5 rounded-lg text-[#6B7280] hover:text-rose-600">
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
            <p className="text-xs text-[#374151] whitespace-pre-line leading-relaxed">{je.content || je.ai_draft}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

export function AssistantPersonalityTab({ onChanged }) {
  const [form, setForm] = useState(null);
  const [savedMsg, setSavedMsg] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    api('assistant/personality/').then(setForm).catch((e) => setErr(e.message));
  }, []);

  const handleSave = async (e) => {
    e.preventDefault();
    setErr('');
    setSavedMsg('');
    try {
      const res = await api('assistant/personality/', 'PATCH', {
        assistant_name: form.assistant_name,
        personality_preset: form.personality_preset,
        communication_style: form.communication_style,
        tone: form.tone,
        response_length: form.response_length,
        preferred_language: form.preferred_language,
        greeting_style: form.greeting_style,
        avatar_url: form.avatar_url,
        custom_instructions: form.custom_instructions,
      });
      setForm(res);
      setSavedMsg(`Saved! Your assistant "${res.assistant_name}" will apply across all models and chats.`);
      onChanged?.();
    } catch (e2) {
      setErr(e2.message);
    }
  };

  if (!form) return <div className="p-6 text-xs text-[#6B7280]">Loading personality settings…</div>;

  return (
    <form onSubmit={handleSave} className="p-5 rounded-2xl bg-white border border-[#E5E7EB] space-y-4">
      <div>
        <h2 className="text-base font-semibold text-[#111827] flex items-center gap-2">
          <Bot className="w-4 h-4 text-[#7C3AED]" /> Custom AI Personality & Identity
        </h2>
        <p className="text-xs text-[#6B7280] mt-0.5">
          Personalize your assistant's name (e.g., Jarvis), tone, and response style across Gemini, OpenRouter, Groq, and Agents.
        </p>
      </div>

      {(err || savedMsg) && (
        <div className={`px-3.5 py-2 rounded-xl border text-xs ${err ? 'bg-rose-50 border-rose-200 text-rose-700' : 'bg-emerald-50 border-emerald-200 text-emerald-700'}`}>
          {err || savedMsg}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
        <label className="space-y-1">
          <span className="font-medium text-[#374151]">Assistant Name</span>
          <input
            value={form.assistant_name || ''}
            onChange={(e) => setForm({ ...form, assistant_name: e.target.value })}
            placeholder="e.g. Jarvis, Nova, NexusAI"
            className="w-full px-3 py-2 rounded-xl border border-[#E5E7EB]"
          />
        </label>
        <label className="space-y-1">
          <span className="font-medium text-[#374151]">Personality Preset</span>
          <select
            value={form.personality_preset || 'friendly'}
            onChange={(e) => {
              const p = e.target.value;
              const meta = form.presets?.[p];
              setForm({
                ...form,
                personality_preset: p,
                ...(meta && p !== 'custom' ? { communication_style: meta.communication_style, tone: meta.tone } : {}),
              });
            }}
            className="w-full px-3 py-2 rounded-xl border border-[#E5E7EB] bg-white"
          >
            {Object.entries(form.presets || {}).map(([k, v]) => (
              <option key={k} value={k}>{v.label}</option>
            ))}
          </select>
        </label>
        <label className="space-y-1">
          <span className="font-medium text-[#374151]">Communication Style</span>
          <input value={form.communication_style || ''} onChange={(e) => setForm({ ...form, communication_style: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-[#E5E7EB]" />
        </label>
        <label className="space-y-1">
          <span className="font-medium text-[#374151]">Tone</span>
          <input value={form.tone || ''} onChange={(e) => setForm({ ...form, tone: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-[#E5E7EB]" />
        </label>
        <label className="space-y-1">
          <span className="font-medium text-[#374151]">Response Length</span>
          <select value={form.response_length || 'balanced'} onChange={(e) => setForm({ ...form, response_length: e.target.value })} className="w-full px-3 py-2 rounded-xl border border-[#E5E7EB] bg-white">
            <option value="concise">Concise</option>
            <option value="balanced">Balanced</option>
            <option value="detailed">Detailed</option>
          </select>
        </label>
        <label className="space-y-1">
          <span className="font-medium text-[#374151]">Greeting Style (optional)</span>
          <input value={form.greeting_style || ''} onChange={(e) => setForm({ ...form, greeting_style: e.target.value })} placeholder="e.g., Welcome back, ready to focus?" className="w-full px-3 py-2 rounded-xl border border-[#E5E7EB]" />
        </label>
      </div>

      <label className="block space-y-1 text-xs">
        <span className="font-medium text-[#374151]">Custom Avatar URL (optional)</span>
        <input value={form.avatar_url || ''} onChange={(e) => setForm({ ...form, avatar_url: e.target.value })} placeholder="https://..." className="w-full px-3 py-2 rounded-xl border border-[#E5E7EB]" />
      </label>

      <label className="block space-y-1 text-xs">
        <span className="font-medium text-[#374151]">Custom Assistant Instructions</span>
        <textarea rows={3} value={form.custom_instructions || ''} onChange={(e) => setForm({ ...form, custom_instructions: e.target.value })} placeholder="Additional guidance (cannot override safety or privacy policies)" className="w-full px-3 py-2 rounded-xl border border-[#E5E7EB]" />
      </label>

      <div className="flex justify-end">
        <button type="submit" className="px-4 py-2 rounded-xl bg-[#7C3AED] text-white text-xs font-semibold hover:bg-[#6D28D9]">
          Save Personality
        </button>
      </div>
    </form>
  );
}

export function AssistantPrivacyTab({ onChanged }) {
  const [consent, setConsent] = useState(null);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    api('assistant/consent/').then(setConsent).catch(() => {});
  }, []);

  const toggle = async (k) => {
    const res = await api('assistant/consent/', 'PATCH', { [k]: !consent[k] });
    setConsent(res);
    onChanged?.();
  };

  const wipeEverything = async () => {
    await api('assistant/consent/', 'DELETE', { confirm: true });
    setMsg('All personal memories, recorded activities, summaries, and journal entries cleared.');
    onChanged?.();
  };

  if (!consent) return <div className="p-6 text-xs text-[#6B7280]">Loading privacy settings…</div>;

  const items = [
    ['memory_enabled', 'Persistent AI Memory', 'Remember profile facts, preferences, assistant name, skills, and goals across chats and models.'],
    ['auto_memory_extraction', 'Automatic Memory Extraction', 'Automatically extract genuine personal facts from your messages without needing "remember this".'],
    ['chat_history_enabled', 'Conversation History Persistence', 'Store chat history and rolling summaries against your account for cross-device sync.'],
    ['sensitive_memory_consent', 'Sensitive Information Consent', 'Separate explicit consent required before storing sensitive health or financial details.'],
    ['activity_analysis_consent', 'Personal Activity Analysis', 'Analyze voluntarily recorded activities and completed tasks for productivity insights.'],
    ['auto_daily_summary', 'Automatic Daily Summaries', 'Generate end-of-day productivity summaries when cron scheduler runs.'],
    ['auto_weekly_summary', 'Automatic Weekly Reviews', 'Generate Sunday weekly productivity insights from recorded data.'],
    ['email_reminders_enabled', 'Email Reminder Delivery', 'Send scheduled reminder alerts via configured email relay even when logged out.'],
    ['browser_notifications_enabled', 'Browser Notifications', 'Show desktop/mobile notifications for due reminders when permitted.'],
  ];

  return (
    <div className="p-5 rounded-2xl bg-white border border-[#E5E7EB] space-y-4">
      <div>
        <h2 className="text-base font-semibold text-[#111827] flex items-center gap-2">
          <Shield className="w-4 h-4 text-[#7C3AED]" /> Assistant Privacy, Consent & Retention
        </h2>
        <p className="text-xs text-[#6B7280] mt-0.5">
          All personal memories, routines, goals, and journals are isolated per account with Supabase RLS and hidden from administrators.
        </p>
      </div>

      {msg && <div className="px-3.5 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-700">{msg}</div>}

      <div className="space-y-2.5">
        {items.map(([k, title, desc]) => (
          <div key={k} className="p-3 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] flex items-center justify-between gap-3">
            <div>
              <div className="text-xs font-semibold text-[#111827]">{title}</div>
              <div className="text-[11px] text-[#6B7280]">{desc}</div>
            </div>
            <button
              type="button"
              onClick={() => toggle(k)}
              className={`px-3 py-1 rounded-full text-[11px] font-semibold border transition ${
                consent[k] ? 'bg-[#7C3AED] border-[#7C3AED] text-white' : 'bg-white border-[#E5E7EB] text-[#6B7280]'
              }`}
            >
              {consent[k] ? 'ON' : 'OFF'}
            </button>
          </div>
        ))}
      </div>

      <div className="pt-2 border-t border-[#E5E7EB] flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-[#6B7280]">Need a completely fresh slate? Remove all stored memories, logs, summaries, and journals.</span>
        <button type="button" onClick={wipeEverything} className="px-3.5 py-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold hover:bg-rose-100">
          Delete Personal Assistant Data
        </button>
      </div>
    </div>
  );
}
