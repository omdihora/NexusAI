import React, { useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Activity, BarChart3, Loader2, Plus, Trash2, Wand2 } from 'lucide-react';
import { api } from '../../services/api';

const ACT_CATS = ['working', 'studying', 'exercising', 'sleeping', 'meeting', 'project', 'learning', 'reading', 'other'];

export default function AssistantProductivityTab({ onChanged }) {
  const [days, setDays] = useState(7);
  const [metrics, setMetrics] = useState(null);
  const [summaries, setSummaries] = useState([]);
  const [activities, setActivities] = useState([]);
  const [actTitle, setActTitle] = useState('');
  const [actCat, setActCat] = useState('working');
  const [actMins, setActMins] = useState('45');
  const [genBusy, setGenBusy] = useState(false);
  const [err, setErr] = useState('');

  const load = async () => {
    try {
      const [pRes, aRes] = await Promise.all([api(`assistant/productivity/?days=${days}`), api('assistant/activities/')]);
      setMetrics(pRes.metrics);
      setSummaries(pRes.summaries || []);
      setActivities(aRes.activities || []);
    } catch (e) {
      setErr(e.message);
    }
  };

  useEffect(() => {
    load();
  }, [days]);

  const handleLogActivity = async (e) => {
    e.preventDefault();
    if (!actTitle.trim()) return;
    try {
      await api('assistant/activities/', 'POST', {
        title: actTitle.trim(),
        category: actCat,
        duration_minutes: Number(actMins) || 30,
      });
      setActTitle('');
      await load();
      onChanged?.();
    } catch (e2) {
      setErr(e2.message);
    }
  };

  const generateInsight = async (period_type) => {
    setGenBusy(true);
    try {
      await api('assistant/productivity/', 'POST', { period_type });
      await load();
    } catch (e) {
      setErr(e.message);
    } finally {
      setGenBusy(false);
    }
  };

  const deleteActivity = async (id) => {
    try {
      await api(`assistant/activities/${id}/`, 'DELETE');
      await load();
      onChanged?.();
    } catch (e) {
      setErr(e.message);
    }
  };

  const wipeAnalytics = async () => {
    try {
      await api('assistant/productivity/', 'DELETE');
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
            <BarChart3 className="w-4 h-4 text-[#7C3AED]" /> Activity Log & Productivity Analytics
          </h2>
          <p className="text-xs text-[#6B7280] mt-0.5">
            {metrics?.note || 'Strictly reflects voluntarily recorded tasks, check-ins, and logged activities.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {[1, 7, 30].map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setDays(d)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium border ${
                days === d ? 'bg-[#F5F3FF] border-[#DDD6FE] text-[#6D28D9]' : 'bg-white border-[#E5E7EB] text-[#6B7280]'
              }`}
            >
              {d === 1 ? 'Today' : `${d} Days`}
            </button>
          ))}
          <button
            type="button"
            disabled={genBusy}
            onClick={() => generateInsight(days === 1 ? 'daily' : days >= 30 ? 'monthly' : 'weekly')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#7C3AED] text-white text-xs font-semibold hover:bg-[#6D28D9]"
          >
            {genBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wand2 className="w-3.5 h-3.5" />}
            AI Summary
          </button>
          <button type="button" onClick={wipeAnalytics} className="px-2.5 py-1.5 rounded-lg border border-rose-200 text-rose-700 text-xs">
            Clear Logs
          </button>
        </div>
      </div>

      {err && <div className="px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">{err}</div>}

      {metrics && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            ['Task Completion', `${metrics.completion_rate_pct}%`, `${metrics.completed_tasks}/${metrics.total_planned_tasks} tasks`],
            ['Recorded Time', `${metrics.recorded_hours}h`, `${metrics.recorded_minutes} mins`],
            ['Habit Check-ins', `${metrics.habit_checkins_count}`, `${metrics.habit_consistency_pct}% consistency`],
            ['Goal Progress', `${metrics.average_goal_progress_pct}%`, `${metrics.active_goals_count} active goals`],
          ].map(([lbl, val, sub]) => (
            <div key={lbl} className="p-4 rounded-2xl bg-white border border-[#E5E7EB]">
              <div className="text-[11px] text-[#6B7280]">{lbl}</div>
              <div className="text-xl font-bold text-[#111827] mt-1">{val}</div>
              <div className="text-[11px] text-[#7C3AED] font-medium mt-0.5">{sub}</div>
            </div>
          ))}
        </div>
      )}

      {metrics?.daily_series?.length > 0 && (
        <div className="p-4 rounded-2xl bg-white border border-[#E5E7EB]">
          <div className="text-xs font-semibold text-[#111827] mb-3">Planned vs Completed Tasks & Activity Minutes</div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={metrics.daily_series}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#6B7280' }} />
                <YAxis tick={{ fontSize: 11, fill: '#6B7280' }} />
                <Tooltip />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="planned_tasks" name="Planned Tasks" fill="#DDD6FE" radius={[4, 4, 0, 0]} />
                <Bar dataKey="completed_tasks" name="Completed Tasks" fill="#7C3AED" radius={[4, 4, 0, 0]} />
                <Bar dataKey="habits_completed" name="Habits" fill="#10B981" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      <form onSubmit={handleLogActivity} className="p-4 rounded-2xl bg-[#F8F9FC] border border-[#E5E7EB] flex flex-col sm:flex-row gap-2.5">
        <input value={actTitle} onChange={(e) => setActTitle(e.target.value)} placeholder="Log activity manually (e.g., 'Studied algorithms', 'Evening run')" className="flex-1 px-3 py-2 rounded-xl bg-white border border-[#E5E7EB] text-xs" />
        <select value={actCat} onChange={(e) => setActCat(e.target.value)} className="px-3 py-2 rounded-xl bg-white border border-[#E5E7EB] text-xs">
          {ACT_CATS.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
        <input type="number" value={actMins} onChange={(e) => setActMins(e.target.value)} className="w-24 px-3 py-2 rounded-xl bg-white border border-[#E5E7EB] text-xs" placeholder="mins" />
        <button type="submit" className="inline-flex items-center justify-center gap-1 px-4 py-2 rounded-xl bg-[#7C3AED] text-white text-xs font-semibold hover:bg-[#6D28D9]">
          <Plus className="w-3.5 h-3.5" /> Log Activity
        </button>
      </form>

      {summaries.length > 0 && (
        <div className="p-4 rounded-2xl bg-[#F5F3FF]/60 border border-[#DDD6FE] space-y-2">
          <div className="text-xs font-semibold text-[#6D28D9]">AI Productivity Insights</div>
          <p className="text-xs text-[#111827] leading-relaxed whitespace-pre-line">{summaries[0].summary_text}</p>
        </div>
      )}

      <div className="space-y-1.5">
        {activities.map((a) => (
          <div key={a.id} className="p-3 rounded-xl bg-white border border-[#E5E7EB] flex items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <Activity className="w-3.5 h-3.5 text-[#7C3AED] shrink-0" />
              <span className="font-medium text-[#111827] truncate">{a.title}</span>
              <span className="px-2 py-0.5 rounded-full bg-[#F8F9FC] border border-[#E5E7EB] text-[10px] text-[#6B7280]">{a.category}</span>
              <span className="text-[11px] text-[#6B7280]">{a.duration_minutes}m · {a.activity_date} · {a.source_type.replace('_', ' ')}</span>
            </div>
            <button type="button" onClick={() => deleteActivity(a.id)} className="p-1 text-[#6B7280] hover:text-rose-600">
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
