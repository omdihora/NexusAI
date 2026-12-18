import React, { useEffect, useState } from 'react';
import { Check, Flame, Loader2, Pause, Play, Plus, Target, Trash2, Wand2 } from 'lucide-react';
import { api } from '../../services/api';

const GOAL_CATEGORIES = ['personal', 'educational', 'professional', 'fitness', 'financial', 'skill', 'custom'];

export function AssistantGoalsTab({ onChanged }) {
  const [goals, setGoals] = useState([]);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('personal');
  const [targetValue, setTargetValue] = useState('100');
  const [unit, setUnit] = useState('%');
  const [deadline, setDeadline] = useState('');
  const [breakingId, setBreakingId] = useState(null);
  const [err, setErr] = useState('');

  const load = async () => {
    try {
      const data = await api('assistant/goals/');
      setGoals(data.goals || []);
    } catch (e) {
      setErr(e.message);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const createGoal = async (e) => {
    e.preventDefault();
    if (!title.trim()) return;
    try {
      await api('assistant/goals/', 'POST', {
        title: title.trim(),
        category,
        target_value: Number(targetValue) || 100,
        unit,
        deadline: deadline || null,
      });
      setTitle('');
      await load();
      onChanged?.();
    } catch (e2) {
      setErr(e2.message);
    }
  };

  const breakdownGoal = async (id) => {
    setBreakingId(id);
    try {
      await api(`assistant/goals/${id}/breakdown/`, 'POST', {});
      await load();
      onChanged?.();
    } catch (e) {
      setErr(e.message);
    } finally {
      setBreakingId(null);
    }
  };

  const toggleMilestone = async (gid, mid) => {
    try {
      await api(`assistant/goals/${gid}/milestones/${mid}/toggle/`, 'POST', {});
      await load();
      onChanged?.();
    } catch (e) {
      setErr(e.message);
    }
  };

  const updateGoal = async (id, patch) => {
    try {
      await api(`assistant/goals/${id}/`, 'PATCH', patch);
      await load();
      onChanged?.();
    } catch (e) {
      setErr(e.message);
    }
  };

  const deleteGoal = async (id) => {
    try {
      await api(`assistant/goals/${id}/`, 'DELETE');
      await load();
      onChanged?.();
    } catch (e) {
      setErr(e.message);
    }
  };

  return (
    <div className="space-y-4">
      <div className="p-4 sm:p-5 rounded-2xl bg-white border border-[#E5E7EB]">
        <h2 className="text-base font-semibold text-[#111827] flex items-center gap-2">
          <Target className="w-4 h-4 text-[#7C3AED]" /> Goal Tracker & Milestone Breakdown
        </h2>
        <p className="text-xs text-[#6B7280] mt-0.5">
          Progress is calculated strictly from completed milestones, linked tasks, and recorded values.
        </p>
      </div>

      {err && <div className="px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">{err}</div>}

      <form onSubmit={createGoal} className="p-4 rounded-2xl bg-[#F8F9FC] border border-[#E5E7EB] grid grid-cols-1 sm:grid-cols-6 gap-2.5">
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="New goal (e.g., 'Complete System Design course')" className="sm:col-span-2 px-3 py-2 rounded-xl bg-white border border-[#E5E7EB] text-xs" />
        <select value={category} onChange={(e) => setCategory(e.target.value)} className="px-2.5 py-2 rounded-xl bg-white border border-[#E5E7EB] text-xs">
          {GOAL_CATEGORIES.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
        <div className="flex gap-1.5">
          <input type="number" value={targetValue} onChange={(e) => setTargetValue(e.target.value)} className="w-20 px-2.5 py-2 rounded-xl bg-white border border-[#E5E7EB] text-xs" />
          <input value={unit} onChange={(e) => setUnit(e.target.value)} className="w-16 px-2 py-2 rounded-xl bg-white border border-[#E5E7EB] text-xs" placeholder="unit" />
        </div>
        <input type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} className="px-2.5 py-2 rounded-xl bg-white border border-[#E5E7EB] text-xs" />
        <button type="submit" className="inline-flex items-center justify-center gap-1 px-3 py-2 rounded-xl bg-[#7C3AED] text-white text-xs font-semibold hover:bg-[#6D28D9]">
          <Plus className="w-3.5 h-3.5" /> Add Goal
        </button>
      </form>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {goals.map((g) => (
          <div key={g.id} className="p-4 rounded-2xl bg-white border border-[#E5E7EB] space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-sm font-semibold text-[#111827]">{g.title}</div>
                <div className="text-[11px] text-[#6B7280] flex flex-wrap gap-2 mt-0.5">
                  <span className="px-2 py-0.5 rounded-full bg-[#F5F3FF] border border-[#DDD6FE] text-[#6D28D9] font-medium">{g.category}</span>
                  <span>{g.status}</span>
                  {g.deadline && <span>· Due {g.deadline}</span>}
                </div>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  disabled={breakingId === g.id}
                  onClick={() => breakdownGoal(g.id)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#F5F3FF] border border-[#DDD6FE] text-[#6D28D9] text-[11px] font-semibold"
                >
                  {breakingId === g.id ? <Loader2 className="w-3 h-3 animate-spin" /> : <Wand2 className="w-3 h-3" />}
                  AI Break Down
                </button>
                <button
                  type="button"
                  onClick={() => updateGoal(g.id, { status: g.status === 'paused' ? 'active' : 'paused' })}
                  className="p-1.5 rounded-lg text-[#6B7280] hover:text-[#7C3AED]"
                  title={g.status === 'paused' ? 'Resume goal' : 'Pause goal'}
                >
                  {g.status === 'paused' ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                </button>
                <button type="button" onClick={() => deleteGoal(g.id)} className="p-1.5 rounded-lg text-[#6B7280] hover:text-rose-600">
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-[11px] mb-1">
                <span className="text-[#6B7280]">Recorded Progress</span>
                <span className="font-semibold text-[#7C3AED]">{g.progress_pct}%</span>
              </div>
              <div className="h-2 rounded-full bg-[#F3F4F6] overflow-hidden">
                <div className="h-full bg-[#7C3AED] transition-all" style={{ width: `${Math.min(100, g.progress_pct)}%` }} />
              </div>
            </div>

            {Array.isArray(g.milestones) && g.milestones.length > 0 && (
              <div className="space-y-1.5 pt-1 border-t border-[#E5E7EB]">
                {g.milestones.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => toggleMilestone(g.id, m.id)}
                    className="w-full flex items-center gap-2 text-left text-xs py-1 hover:bg-[#F8F9FC] px-1.5 rounded-lg"
                  >
                    <span className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${m.is_completed ? 'bg-emerald-600 border-emerald-600 text-white' : 'border-[#D1D5DB]'}`}>
                      {m.is_completed && <Check className="w-3 h-3" />}
                    </span>
                    <span className={m.is_completed ? 'line-through text-[#6B7280]' : 'text-[#111827]'}>{m.title}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

export function AssistantHabitsTab({ onChanged }) {
  const [habits, setHabits] = useState([]);
  const [title, setTitle] = useState('');
  const [frequency, setFrequency] = useState('daily');
  const [targetCount, setTargetCount] = useState('1');
  const [unit, setUnit] = useState('times');
  const [err, setErr] = useState('');

  const load = async () => {
    try {
      const data = await api('assistant/habits/');
      setHabits(data.habits || []);
    } catch (e) {
      setErr(e.message);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const createHabit = async (e) => {
    e.preventDefault();
    if (!title.trim()) return;
    try {
      await api('assistant/habits/', 'POST', {
        title: title.trim(),
        frequency,
        target_count: Number(targetCount) || 1,
        unit,
      });
      setTitle('');
      await load();
      onChanged?.();
    } catch (e2) {
      setErr(e2.message);
    }
  };

  const checkin = async (id, completed = true) => {
    try {
      await api(`assistant/habits/${id}/checkin/`, 'POST', { completed });
      await load();
      onChanged?.();
    } catch (e) {
      setErr(e.message);
    }
  };

  const toggleStatus = async (h) => {
    try {
      await api(`assistant/habits/${h.id}/`, 'PATCH', { status: h.status === 'paused' ? 'active' : 'paused' });
      await load();
      onChanged?.();
    } catch (e) {
      setErr(e.message);
    }
  };

  const deleteHabit = async (id) => {
    try {
      await api(`assistant/habits/${id}/`, 'DELETE');
      await load();
      onChanged?.();
    } catch (e) {
      setErr(e.message);
    }
  };

  return (
    <div className="space-y-4">
      <div className="p-4 sm:p-5 rounded-2xl bg-white border border-[#E5E7EB]">
        <h2 className="text-base font-semibold text-[#111827] flex items-center gap-2">
          <Flame className="w-4 h-4 text-[#7C3AED]" /> Habit Tracker & Streak Calendar
        </h2>
        <p className="text-xs text-[#6B7280] mt-0.5">
          Habits require your explicit check-in confirmation before counting toward streaks or analytics.
        </p>
      </div>

      {err && <div className="px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">{err}</div>}

      <form onSubmit={createHabit} className="p-4 rounded-2xl bg-[#F8F9FC] border border-[#E5E7EB] grid grid-cols-1 sm:grid-cols-5 gap-2.5">
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="New habit (e.g., '30m reading', 'Morning exercise')" className="sm:col-span-2 px-3 py-2 rounded-xl bg-white border border-[#E5E7EB] text-xs" />
        <select value={frequency} onChange={(e) => setFrequency(e.target.value)} className="px-2.5 py-2 rounded-xl bg-white border border-[#E5E7EB] text-xs">
          <option value="daily">Daily</option>
          <option value="weekly">Weekly</option>
          <option value="custom">Custom</option>
        </select>
        <div className="flex gap-1.5">
          <input type="number" value={targetCount} onChange={(e) => setTargetCount(e.target.value)} className="w-16 px-2.5 py-2 rounded-xl bg-white border border-[#E5E7EB] text-xs" />
          <input value={unit} onChange={(e) => setUnit(e.target.value)} className="flex-1 px-2.5 py-2 rounded-xl bg-white border border-[#E5E7EB] text-xs" placeholder="unit" />
        </div>
        <button type="submit" className="inline-flex items-center justify-center gap-1 px-3 py-2 rounded-xl bg-[#7C3AED] text-white text-xs font-semibold hover:bg-[#6D28D9]">
          <Plus className="w-3.5 h-3.5" /> Add Habit
        </button>
      </form>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {habits.map((h) => (
          <div key={h.id} className="p-4 rounded-2xl bg-white border border-[#E5E7EB] space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-sm font-semibold text-[#111827]">{h.title}</div>
                <div className="text-[11px] text-[#6B7280] mt-0.5">
                  {h.frequency} · Target {h.target_count} {h.unit} · Best streak: <strong className="text-[#111827]">{h.best_streak}d</strong>
                </div>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-50 border border-amber-200 text-amber-700 text-[11px] font-semibold">
                  <Flame className="w-3 h-3" /> {h.current_streak}d
                </span>
                <button type="button" onClick={() => toggleStatus(h)} className="p-1.5 rounded-lg text-[#6B7280] hover:text-[#7C3AED]">
                  {h.status === 'paused' ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                </button>
                <button type="button" onClick={() => deleteHabit(h.id)} className="p-1.5 rounded-lg text-[#6B7280] hover:text-rose-600">
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => checkin(h.id, !h.completed_today)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition ${
                  h.completed_today
                    ? 'bg-emerald-600 border-emerald-600 text-white'
                    : 'bg-[#F5F3FF] border-[#DDD6FE] text-[#6D28D9] hover:bg-[#7C3AED] hover:text-white'
                }`}
              >
                {h.completed_today ? 'Completed Today ✓' : 'Check In Today'}
              </button>
              <div className="flex items-center gap-1">
                {Array.from({ length: 14 }).map((_, i) => {
                  const dt = new Date();
                  dt.setDate(dt.getDate() - (13 - i));
                  const ds = dt.toISOString().slice(0, 10);
                  const done = (h.history_30d || []).some((x) => x.date === ds && x.completed);
                  return (
                    <span
                      key={ds}
                      title={ds}
                      className={`w-2.5 h-2.5 rounded-xs ${done ? 'bg-[#7C3AED]' : 'bg-[#F3F4F6] border border-[#E5E7EB]'}`}
                    />
                  );
                })}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
