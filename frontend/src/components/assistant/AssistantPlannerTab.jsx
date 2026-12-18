import React, { useEffect, useState } from 'react';
import { Calendar, CheckCircle2, Clock, Loader2, Plus, SkipForward, Trash2, Wand2 } from 'lucide-react';
import { api } from '../../services/api';

const PRIORITY_BADGE = {
  urgent: 'bg-rose-50 text-rose-700 border-rose-200',
  high: 'bg-amber-50 text-amber-700 border-amber-200',
  medium: 'bg-[#F5F3FF] text-[#6D28D9] border-[#DDD6FE]',
  low: 'bg-[#F8F9FC] text-[#6B7280] border-[#E5E7EB]',
};

export default function AssistantPlannerTab({ todayLocal, onChanged }) {
  const [selectedDate, setSelectedDate] = useState(() => todayLocal || new Date().toISOString().slice(0, 10));
  const [viewMode, setViewMode] = useState('daily');
  const [tasks, setTasks] = useState([]);
  const [routines, setRoutines] = useState([]);
  const [title, setTitle] = useState('');
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('10:00');
  const [priority, setPriority] = useState('medium');
  const [focusNote, setFocusNote] = useState('');
  const [conflicts, setConflicts] = useState([]);
  const [generating, setGenerating] = useState(false);
  const [err, setErr] = useState('');

  const load = async () => {
    try {
      const startDt = new Date(selectedDate);
      const endDt = new Date(startDt);
      endDt.setDate(startDt.getDate() + (viewMode === 'weekly' ? 6 : 0));
      const qs =
        viewMode === 'weekly'
          ? `start=${selectedDate}&end=${endDt.toISOString().slice(0, 10)}`
          : `date=${selectedDate}`;
      const [tRes, rRes] = await Promise.all([api(`assistant/tasks/?${qs}`), api('assistant/routines/')]);
      setTasks(tRes.tasks || []);
      setRoutines(rRes.routines || []);
    } catch (e) {
      setErr(e.message);
    }
  };

  useEffect(() => {
    load();
  }, [selectedDate, viewMode]);

  const handleCreateTask = async (e) => {
    e.preventDefault();
    if (!title.trim()) return;
    setErr('');
    setConflicts([]);
    try {
      const res = await api('assistant/tasks/', 'POST', {
        title: title.trim(),
        task_date: selectedDate,
        start_time: startTime,
        end_time: endTime,
        priority,
      });
      if (res.conflicts?.length) setConflicts(res.conflicts);
      setTitle('');
      await load();
      onChanged?.();
    } catch (e2) {
      setErr(e2.message);
    }
  };

  const handleGenerateRoutine = async (scope = 'daily') => {
    setGenerating(true);
    setErr('');
    try {
      await api('assistant/routines/', 'POST', {
        date: selectedDate,
        scope,
        focus_note: focusNote,
        approve: false,
      });
      setFocusNote('');
      await load();
      onChanged?.();
    } catch (e) {
      setErr(e.message);
    } finally {
      setGenerating(false);
    }
  };

  const handleApproveRoutine = async (rid) => {
    try {
      await api(`assistant/routines/${rid}/approve/`, 'POST', {});
      await load();
      onChanged?.();
    } catch (e) {
      setErr(e.message);
    }
  };

  const updateTask = async (id, patch) => {
    try {
      const res = await api(`assistant/tasks/${id}/`, 'PATCH', patch);
      if (res.conflicts?.length) setConflicts(res.conflicts);
      await load();
      onChanged?.();
    } catch (e) {
      setErr(e.message);
    }
  };

  const deleteTask = async (id) => {
    try {
      await api(`assistant/tasks/${id}/`, 'DELETE');
      await load();
      onChanged?.();
    } catch (e) {
      setErr(e.message);
    }
  };

  return (
    <div className="space-y-4">
      <div className="p-4 sm:p-5 rounded-2xl bg-white border border-[#E5E7EB] flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-[#111827] flex items-center gap-2">
            <Calendar className="w-4 h-4 text-[#7C3AED]" /> Smart Routine & Task Planner
          </h2>
          <p className="text-xs text-[#6B7280] mt-0.5">
            Timezone-aware daily and weekly routines with conflict detection and explicit approval before applying AI drafts.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
            className="px-3 py-1.5 rounded-lg border border-[#E5E7EB] bg-white text-xs text-[#111827]"
          />
          {['daily', 'weekly'].map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setViewMode(m)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border ${
                viewMode === m ? 'bg-[#F5F3FF] border-[#DDD6FE] text-[#6D28D9]' : 'bg-white border-[#E5E7EB] text-[#6B7280]'
              }`}
            >
              {m === 'daily' ? 'Day View' : '7-Day View'}
            </button>
          ))}
        </div>
      </div>

      {err && <div className="px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">{err}</div>}
      {conflicts.length > 0 && (
        <div className="px-3.5 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800">
          Schedule overlap detected with: {conflicts.map((c) => `${c.title} (${c.start_time}–${c.end_time})`).join(', ')}
        </div>
      )}

      <div className="p-4 rounded-2xl bg-[#F8F9FC] border border-[#E5E7EB] space-y-2.5">
        <div className="text-xs font-semibold text-[#111827] flex items-center gap-1.5">
          <Wand2 className="w-3.5 h-3.5 text-[#7C3AED]" /> Generate Personalized Routine
        </div>
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            value={focusNote}
            onChange={(e) => setFocusNote(e.target.value)}
            placeholder="Optional focus (e.g., 'Deep exam prep with afternoon workout')"
            className="flex-1 px-3 py-2 rounded-xl bg-white border border-[#E5E7EB] text-xs"
          />
          <button
            type="button"
            disabled={generating}
            onClick={() => handleGenerateRoutine('daily')}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs font-semibold disabled:opacity-60"
          >
            {generating ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wand2 className="w-3.5 h-3.5" />}
            Generate Day Draft
          </button>
          <button
            type="button"
            disabled={generating}
            onClick={() => handleGenerateRoutine('weekly')}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#DDD6FE] bg-white hover:bg-[#F5F3FF] text-[#6D28D9] text-xs font-semibold disabled:opacity-60"
          >
            Generate Weekly Plan
          </button>
        </div>
      </div>

      {routines.some((r) => r.status === 'draft') && (
        <div className="space-y-2">
          {routines
            .filter((r) => r.status === 'draft')
            .slice(0, 2)
            .map((r) => (
              <div key={r.id} className="p-3.5 rounded-xl bg-[#F5F3FF] border border-[#DDD6FE] flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <span className="font-semibold text-[#6D28D9]">AI Draft Pending Approval:</span>{' '}
                  <span className="text-[#111827]">{r.title}</span> ({r.timezone_name})
                </div>
                <button
                  type="button"
                  onClick={() => handleApproveRoutine(r.id)}
                  className="px-3 py-1.5 rounded-lg bg-[#7C3AED] text-white font-semibold hover:bg-[#6D28D9]"
                >
                  Approve Routine
                </button>
              </div>
            ))}
        </div>
      )}

      <form onSubmit={handleCreateTask} className="p-4 rounded-2xl bg-white border border-[#E5E7EB] grid grid-cols-1 sm:grid-cols-6 gap-2.5">
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Add a scheduled task..."
          className="sm:col-span-2 px-3 py-2 rounded-xl border border-[#E5E7EB] text-xs"
        />
        <input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} className="px-2.5 py-2 rounded-xl border border-[#E5E7EB] text-xs" />
        <input type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} className="px-2.5 py-2 rounded-xl border border-[#E5E7EB] text-xs" />
        <select value={priority} onChange={(e) => setPriority(e.target.value)} className="px-2.5 py-2 rounded-xl border border-[#E5E7EB] text-xs">
          <option value="urgent">Urgent</option>
          <option value="high">High</option>
          <option value="medium">Medium</option>
          <option value="low">Low</option>
        </select>
        <button type="submit" className="inline-flex items-center justify-center gap-1 px-3 py-2 rounded-xl bg-[#7C3AED] text-white text-xs font-semibold hover:bg-[#6D28D9]">
          <Plus className="w-3.5 h-3.5" /> Add Task
        </button>
      </form>

      <div className="space-y-2">
        {tasks.length === 0 ? (
          <div className="p-8 text-center rounded-2xl border border-dashed border-[#E5E7EB] text-xs text-[#6B7280]">
            No tasks scheduled for this period. Add one above or generate an AI routine draft.
          </div>
        ) : (
          tasks.map((t) => (
            <div
              key={t.id}
              className={`p-3.5 rounded-xl border flex flex-wrap items-center justify-between gap-3 ${
                t.status === 'completed' ? 'bg-[#F8F9FC] border-[#E5E7EB] opacity-80' : 'bg-white border-[#E5E7EB]'
              }`}
            >
              <div className="flex items-start gap-3 min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => updateTask(t.id, { status: t.status === 'completed' ? 'approved' : 'completed' })}
                  className={`mt-0.5 w-5 h-5 rounded-full border flex items-center justify-center shrink-0 transition ${
                    t.status === 'completed' ? 'bg-emerald-600 border-emerald-600 text-white' : 'border-[#D1D5DB] hover:border-[#7C3AED]'
                  }`}
                  aria-label="Toggle task completion"
                >
                  {t.status === 'completed' && <CheckCircle2 className="w-3.5 h-3.5" />}
                </button>
                <div className="min-w-0">
                  <div className={`text-xs font-semibold ${t.status === 'completed' ? 'line-through text-[#6B7280]' : 'text-[#111827]'}`}>
                    {t.title}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 mt-1 text-[11px] text-[#6B7280]">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="w-3 h-3" /> {t.task_date} {t.start_time ? `· ${t.start_time}${t.end_time ? `–${t.end_time}` : ''}` : ''} ({t.estimated_minutes}m)
                    </span>
                    <span className={`px-2 py-0.5 rounded-full border text-[10px] font-semibold ${PRIORITY_BADGE[t.priority] || PRIORITY_BADGE.medium}`}>
                      {t.priority}
                    </span>
                    {!t.user_approved && (
                      <span className="px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-amber-700 text-[10px] font-medium">
                        Draft
                      </span>
                    )}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {!t.user_approved && (
                  <button
                    type="button"
                    onClick={() => updateTask(t.id, { user_approved: true, status: 'approved' })}
                    className="px-2.5 py-1 rounded-lg bg-[#F5F3FF] text-[#6D28D9] text-[11px] font-medium"
                  >
                    Approve
                  </button>
                )}
                {t.status !== 'completed' && t.status !== 'skipped' && (
                  <button
                    type="button"
                    onClick={() => updateTask(t.id, { status: 'skipped' })}
                    className="p-1.5 rounded-lg text-[#6B7280] hover:text-amber-600 hover:bg-amber-50"
                    title="Skip task"
                  >
                    <SkipForward className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => deleteTask(t.id)}
                  className="p-1.5 rounded-lg text-[#6B7280] hover:text-rose-600 hover:bg-rose-50"
                  title="Delete task"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
