import {useAgentPage} from '../features/voice-agent/registry';
import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  BarChart3,
  Bell,
  BookHeart,
  Bot,
  Brain,
  Calendar,
  CheckCircle2,
  Flame,
  LayoutDashboard,
  Shield,
  Target,
} from 'lucide-react';
import AssistantMemoryTab from '../components/assistant/AssistantMemoryTab';
import AssistantPlannerTab from '../components/assistant/AssistantPlannerTab';
import AssistantRemindersTab from '../components/assistant/AssistantRemindersTab';
import { AssistantGoalsTab, AssistantHabitsTab } from '../components/assistant/AssistantGoalsHabitsTabs';
import AssistantProductivityTab from '../components/assistant/AssistantProductivityTab';
import {
  AssistantJournalTab,
  AssistantPersonalityTab,
  AssistantPrivacyTab,
} from '../components/assistant/AssistantJournalPersonalityPrivacyTabs';
import { api } from '../services/api';

const TABS = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'memory', label: 'AI Memory', icon: Brain },
  { id: 'planner', label: 'Smart Planner', icon: Calendar },
  { id: 'reminders', label: 'Reminders', icon: Bell },
  { id: 'goals', label: 'Goals', icon: Target },
  { id: 'habits', label: 'Habits', icon: Flame },
  { id: 'productivity', label: 'Productivity', icon: BarChart3 },
  { id: 'journal', label: 'Journal', icon: BookHeart },
  { id: 'personality', label: 'Personality', icon: Bot },
  { id: 'privacy', label: 'Privacy', icon: Shield },
];

export default function AssistantWorkspace({ onRefreshNotifications }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const activeTab = searchParams.get('tab') || 'overview';
  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [errMsg, setErrMsg] = useState('');

  const loadOverview = useCallback(async () => {
    try {
      const data = await api('assistant/overview/');
      setOverview(data);
      setErrMsg('');
      onRefreshNotifications?.();
    } catch (e) {
      setErrMsg(e.message || 'Unable to load Life Assistant overview.');
    } finally {
      setLoading(false);
    }
  }, [onRefreshNotifications]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  useAgentPage('life',{ready:!loading});
  useEffect(()=>{
    window.addEventListener('nexus-life-update',loadOverview);
    return ()=>window.removeEventListener('nexus-life-update',loadOverview);
  },[loadOverview]);
  const setTab = (id) => {
    setSearchParams(id === 'overview' ? {} : { tab: id });
  };

  const quickCompleteTask = async (t) => {
    try {
      await api(`assistant/tasks/${t.id}/`, 'PATCH', { status: t.status === 'completed' ? 'approved' : 'completed' });
      await loadOverview();
    } catch (e) {
      setErrMsg(e.message || 'Failed to update task.');
    }
  };

  const quickCheckinHabit = async (h) => {
    try {
      await api(`assistant/habits/${h.id}/checkin/`, 'POST', { completed: !h.completed_today });
      await loadOverview();
    } catch (e) {
      setErrMsg(e.message || 'Failed to update habit check-in.');
    }
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-[#F8F9FC]">
      <div className="max-w-6xl mx-auto p-4 sm:p-6 space-y-5">
        {/* Horizontal Tab Navigation */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {TABS.map((t) => {
            const Icon = t.icon;
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold shrink-0 border transition ${
                  active
                    ? 'bg-[#7C3AED] border-[#7C3AED] text-white shadow-xs'
                    : 'bg-white border-[#E5E7EB] text-[#4B5563] hover:border-[#7C3AED] hover:text-[#6D28D9]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>

        {errMsg && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs">{errMsg}</div>
        )}

        {activeTab === 'overview' && (
          <div className="space-y-4">
            <div className="p-5 sm:p-6 rounded-2xl bg-white border border-[#E5E7EB] flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3.5">
                <div className="w-12 h-12 rounded-2xl bg-[#F5F3FF] border border-[#DDD6FE] overflow-hidden flex items-center justify-center shrink-0">
                  {overview?.personality?.avatar_url ? (
                    <img src={overview.personality.avatar_url} alt={overview.personality.assistant_name} className="w-full h-full object-cover" />
                  ) : (
                    <Bot className="w-6 h-6 text-[#7C3AED]" />
                  )}
                </div>
                <div>
                  <h1 className="text-lg font-bold text-[#111827]">
                    {overview?.greeting || 'Welcome back'} · {overview?.personality?.assistant_name || 'NexusAI'}
                  </h1>
                  <p className="text-xs text-[#6B7280]">
                    {overview?.today_local || ''} ({overview?.timezone || 'UTC'}) · {overview?.memories_count ?? 0} saved memories active across all models
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2 text-xs">
                <button type="button" onClick={() => setTab('planner')} className="px-3.5 py-2 rounded-xl bg-[#7C3AED] text-white font-semibold hover:bg-[#6D28D9]">
                  Plan Today
                </button>
                <button type="button" onClick={() => setTab('personality')} className="px-3.5 py-2 rounded-xl border border-[#E5E7EB] bg-white hover:border-[#7C3AED] font-medium">
                  Customize Assistant
                </button>
              </div>
            </div>

            {loading && !overview ? (
              <div className="p-8 text-center text-xs text-[#6B7280] bg-white rounded-2xl border border-[#E5E7EB]">Loading Personal Assistant…</div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                {/* Today's Routine */}
                <div className="lg:col-span-2 p-4 sm:p-5 rounded-2xl bg-white border border-[#E5E7EB] space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="text-sm font-semibold text-[#111827] flex items-center gap-1.5">
                      <Calendar className="w-4 h-4 text-[#7C3AED]" /> Today&apos;s Routine ({overview?.today_tasks?.length || 0})
                    </div>
                    <button type="button" onClick={() => setTab('planner')} className="text-xs text-[#7C3AED] font-medium hover:underline">
                      Open Planner
                    </button>
                  </div>
                  {(overview?.today_tasks || []).length === 0 ? (
                    <div className="text-xs text-[#6B7280] py-4">No tasks scheduled for today yet. Generate a routine draft or ask in chat &quot;plan my day&quot;.</div>
                  ) : (
                    <div className="space-y-2">
                      {overview.today_tasks.slice(0, 6).map((t) => (
                        <div key={t.id} className="p-2.5 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] flex items-center justify-between gap-2">
                          <button type="button" onClick={() => quickCompleteTask(t)} className="flex items-center gap-2.5 text-left min-w-0">
                            <CheckCircle2 className={`w-4 h-4 shrink-0 ${t.status === 'completed' ? 'text-emerald-600' : 'text-[#9CA3AF]'}`} />
                            <span className={`text-xs font-medium truncate ${t.status === 'completed' ? 'line-through text-[#6B7280]' : 'text-[#111827]'}`}>
                              {t.start_time ? `${t.start_time} · ` : ''}{t.title}
                            </span>
                          </button>
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-white border border-[#E5E7EB] text-[#6B7280] shrink-0">{t.priority}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Upcoming Reminders */}
                <div className="p-4 sm:p-5 rounded-2xl bg-white border border-[#E5E7EB] space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="text-sm font-semibold text-[#111827] flex items-center gap-1.5">
                      <Bell className="w-4 h-4 text-[#7C3AED]" /> Upcoming Reminders
                    </div>
                    <button type="button" onClick={() => setTab('reminders')} className="text-xs text-[#7C3AED] font-medium hover:underline">Manage</button>
                  </div>
                  {(overview?.upcoming_reminders || []).length === 0 ? (
                    <div className="text-xs text-[#6B7280] py-4">No scheduled reminders.</div>
                  ) : (
                    <div className="space-y-2">
                      {overview.upcoming_reminders.slice(0, 5).map((r) => (
                        <div key={r.id} className="p-2.5 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] text-xs">
                          <div className="font-semibold text-[#111827] truncate">{r.title}</div>
                          <div className="text-[11px] text-[#6B7280]">{r.remind_at_local}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Habit Streaks */}
                <div className="p-4 sm:p-5 rounded-2xl bg-white border border-[#E5E7EB] space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="text-sm font-semibold text-[#111827] flex items-center gap-1.5">
                      <Flame className="w-4 h-4 text-amber-500" /> Habit Streaks
                    </div>
                    <button type="button" onClick={() => setTab('habits')} className="text-xs text-[#7C3AED] font-medium hover:underline">View All</button>
                  </div>
                  {(overview?.active_habits || []).length === 0 ? (
                    <div className="text-xs text-[#6B7280] py-2">No active habits tracked yet.</div>
                  ) : (
                    <div className="space-y-2">
                      {overview.active_habits.slice(0, 5).map((h) => (
                        <div key={h.id} className="flex items-center justify-between gap-2 text-xs p-2 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB]">
                          <span className="font-medium text-[#111827] truncate">{h.title} ({h.current_streak}d)</span>
                          <button
                            type="button"
                            onClick={() => quickCheckinHabit(h)}
                            className={`px-2 py-1 rounded-lg text-[11px] font-semibold ${
                              h.completed_today ? 'bg-emerald-600 text-white' : 'bg-[#F5F3FF] text-[#6D28D9]'
                            }`}
                          >
                            {h.completed_today ? 'Done ✓' : 'Check In'}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Active Goals */}
                <div className="p-4 sm:p-5 rounded-2xl bg-white border border-[#E5E7EB] space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="text-sm font-semibold text-[#111827] flex items-center gap-1.5">
                      <Target className="w-4 h-4 text-[#7C3AED]" /> Active Goals
                    </div>
                    <button type="button" onClick={() => setTab('goals')} className="text-xs text-[#7C3AED] font-medium hover:underline">Manage</button>
                  </div>
                  {(overview?.active_goals || []).length === 0 ? (
                    <div className="text-xs text-[#6B7280] py-2">No active goals yet.</div>
                  ) : (
                    <div className="space-y-2.5">
                      {overview.active_goals.slice(0, 4).map((g) => (
                        <div key={g.id} className="space-y-1 text-xs">
                          <div className="flex justify-between gap-2">
                            <span className="font-medium text-[#111827] truncate">{g.title}</span>
                            <span className="font-semibold text-[#7C3AED]">{g.progress_pct}%</span>
                          </div>
                          <div className="h-1.5 rounded-full bg-[#F3F4F6] overflow-hidden">
                            <div className="h-full bg-[#7C3AED]" style={{ width: `${g.progress_pct}%` }} />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* 7-Day Productivity Snapshot */}
                <div className="p-4 sm:p-5 rounded-2xl bg-white border border-[#E5E7EB] space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="text-sm font-semibold text-[#111827] flex items-center gap-1.5">
                      <BarChart3 className="w-4 h-4 text-[#7C3AED]" /> Weekly Pulse
                    </div>
                    <button type="button" onClick={() => setTab('productivity')} className="text-xs text-[#7C3AED] font-medium hover:underline">Analytics</button>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="p-2.5 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB]">
                      <div className="text-[11px] text-[#6B7280]">Completion</div>
                      <div className="text-base font-bold text-[#111827]">{overview?.productivity_7d?.completion_rate_pct ?? 0}%</div>
                    </div>
                    <div className="p-2.5 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB]">
                      <div className="text-[11px] text-[#6B7280]">Logged Hours</div>
                      <div className="text-base font-bold text-[#111827]">{overview?.productivity_7d?.recorded_hours ?? 0}h</div>
                    </div>
                  </div>
                  {overview?.latest_journal && (
                    <div className="p-2.5 rounded-xl bg-[#F5F3FF]/60 border border-[#DDD6FE] text-[11px]">
                      <span className="font-semibold text-[#6D28D9]">Latest Journal ({overview.latest_journal.entry_date}):</span>{' '}
                      <span className="text-[#374151]">{(overview.latest_journal.content || overview.latest_journal.ai_draft).slice(0, 110)}…</span>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}

        {activeTab === 'memory' && <AssistantMemoryTab onChanged={loadOverview} />}
        {activeTab === 'planner' && <AssistantPlannerTab todayLocal={overview?.today_local} onChanged={loadOverview} />}
        {activeTab === 'reminders' && <AssistantRemindersTab onChanged={loadOverview} />}
        {activeTab === 'goals' && <AssistantGoalsTab onChanged={loadOverview} />}
        {activeTab === 'habits' && <AssistantHabitsTab onChanged={loadOverview} />}
        {activeTab === 'productivity' && <AssistantProductivityTab onChanged={loadOverview} />}
        {activeTab === 'journal' && <AssistantJournalTab />}
        {activeTab === 'personality' && <AssistantPersonalityTab onChanged={loadOverview} />}
        {activeTab === 'privacy' && <AssistantPrivacyTab onChanged={loadOverview} />}
      </div>
    </div>
  );
}
