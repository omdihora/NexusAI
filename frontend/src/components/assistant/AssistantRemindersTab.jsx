import React, { useEffect, useState } from 'react';
import { Bell, Clock, Mail, Plus, RefreshCw, Trash2, Volume2 } from 'lucide-react';
import { api } from '../../services/api';

export default function AssistantRemindersTab({ onChanged }) {
  const [reminders, setReminders] = useState([]);
  const [deliveries, setDeliveries] = useState([]);
  const [scheduler, setScheduler] = useState({});
  const [nlText, setNlText] = useState('');
  const [title, setTitle] = useState('');
  const [remindAt, setRemindAt] = useState('');
  const [recurrence, setRecurrence] = useState('none');
  const [browserPerm, setBrowserPerm] = useState(() => (typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'));
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');

  const load = async () => {
    try {
      const data = await api('assistant/reminders/');
      setReminders(data.reminders || []);
      setDeliveries(data.deliveries || []);
      setScheduler(data.scheduler || {});
    } catch (e) {
      setErr(e.message);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const requestBrowserNotifications = async () => {
    if (typeof Notification === 'undefined') return;
    const p = await Notification.requestPermission();
    setBrowserPerm(p);
    await api('assistant/consent/', 'PATCH', { browser_notifications_enabled: p === 'granted' }).catch(() => {});
  };

  const handleNaturalCreate = async (e) => {
    e.preventDefault();
    if (!nlText.trim()) return;
    setErr('');
    setMsg('');
    try {
      const res = await api('assistant/reminders/', 'POST', { natural_text: nlText.trim() });
      setNlText('');
      setMsg(`Reminder scheduled for ${res.reminder?.remind_at_local}.`);
      await load();
      onChanged?.();
    } catch (e2) {
      setErr(e2.message);
    }
  };

  const handleExactCreate = async (e) => {
    e.preventDefault();
    if (!title.trim() || !remindAt) return;
    setErr('');
    try {
      await api('assistant/reminders/', 'POST', {
        title: title.trim(),
        remind_at: remindAt,
        recurrence,
      });
      setTitle('');
      await load();
      onChanged?.();
    } catch (e2) {
      setErr(e2.message);
    }
  };

  const triggerDueSweep = async () => {
    try {
      const res = await api('assistant/reminders/due/', 'POST', {});
      setMsg(`Checked due reminders (${res.delivered_in_app || 0} in-app, ${res.emailed || 0} emailed).`);
      await load();
      onChanged?.();
    } catch (e) {
      setErr(e.message);
    }
  };

  const actReminder = async (id, action, extra = {}) => {
    try {
      await api(`assistant/reminders/${id}/`, 'PATCH', { action, ...extra });
      await load();
      onChanged?.();
    } catch (e) {
      setErr(e.message);
    }
  };

  const deleteReminder = async (id) => {
    try {
      await api(`assistant/reminders/${id}/`, 'DELETE');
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
            <Bell className="w-4 h-4 text-[#7C3AED]" /> AI Reminders & Notification Engine
          </h2>
          <p className="text-xs text-[#6B7280] mt-0.5">
            Supports natural-language schedules, local timezone storage, Email delivery, and persistent Cron dispatch.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className={`px-2.5 py-1 rounded-full border ${scheduler.email_ready ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-[#F8F9FC] border-[#E5E7EB] text-[#6B7280]'}`}>
            <Mail className="w-3 h-3 inline mr-1" /> {scheduler.email_ready ? 'Email Active' : 'Email Unconfigured'}
          </span>
          {browserPerm !== 'granted' && browserPerm !== 'unsupported' && (
            <button type="button" onClick={requestBrowserNotifications} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#DDD6FE] bg-[#F5F3FF] text-[#6D28D9] font-medium">
              <Volume2 className="w-3.5 h-3.5" /> Enable Browser Alerts
            </button>
          )}
          <button type="button" onClick={triggerDueSweep} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#E5E7EB] bg-white hover:border-[#7C3AED] font-medium">
            <RefreshCw className="w-3.5 h-3.5" /> Check Due
          </button>
        </div>
      </div>

      {(err || msg) && (
        <div className={`px-3.5 py-2.5 rounded-xl border text-xs ${err ? 'bg-rose-50 border-rose-200 text-rose-700' : 'bg-emerald-50 border-emerald-200 text-emerald-700'}`}>
          {err || msg}
        </div>
      )}

      <form onSubmit={handleNaturalCreate} className="p-4 rounded-2xl bg-[#F8F9FC] border border-[#E5E7EB] flex flex-col sm:flex-row gap-2.5">
        <input
          value={nlText}
          onChange={(e) => setNlText(e.target.value)}
          placeholder="Natural reminder (e.g., 'Remind me tomorrow at 8 AM about interview' or 'Remind me to drink water every 2 hours')"
          className="flex-1 px-3.5 py-2 rounded-xl bg-white border border-[#E5E7EB] text-xs"
        />
        <button type="submit" className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-[#7C3AED] text-white text-xs font-semibold hover:bg-[#6D28D9]">
          <Plus className="w-3.5 h-3.5" /> Smart Schedule
        </button>
      </form>

      <form onSubmit={handleExactCreate} className="p-4 rounded-2xl bg-white border border-[#E5E7EB] grid grid-cols-1 sm:grid-cols-4 gap-2.5">
        <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Reminder title" className="px-3 py-2 rounded-xl border border-[#E5E7EB] text-xs" />
        <input type="datetime-local" value={remindAt} onChange={(e) => setRemindAt(e.target.value)} className="px-3 py-2 rounded-xl border border-[#E5E7EB] text-xs" />
        <select value={recurrence} onChange={(e) => setRecurrence(e.target.value)} className="px-3 py-2 rounded-xl border border-[#E5E7EB] text-xs">
          <option value="none">One-time</option>
          <option value="hourly">Every hour</option>
          <option value="every_2_hours">Every 2 hours</option>
          <option value="daily">Daily</option>
          <option value="weekly">Weekly</option>
          <option value="monthly">Monthly</option>
        </select>
        <button type="submit" className="px-3.5 py-2 rounded-xl border border-[#E5E7EB] hover:border-[#7C3AED] text-xs font-semibold text-[#111827]">
          Schedule Exact Time
        </button>
      </form>

      <div className="space-y-2">
        {reminders.length === 0 ? (
          <div className="p-8 text-center rounded-2xl border border-dashed border-[#E5E7EB] text-xs text-[#6B7280]">
            No reminders scheduled yet.
          </div>
        ) : (
          reminders.map((rem) => (
            <div key={rem.id} className="p-3.5 rounded-xl bg-white border border-[#E5E7EB] flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-xs font-semibold text-[#111827]">{rem.title}</div>
                <div className="text-[11px] text-[#6B7280] flex flex-wrap items-center gap-2 mt-0.5">
                  <span className="inline-flex items-center gap-1"><Clock className="w-3 h-3" /> {rem.remind_at_local} ({rem.timezone_name})</span>
                  <span>· {rem.recurrence.replace(/_/g, ' ')}</span>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                    rem.status === 'scheduled' ? 'bg-[#F5F3FF] border-[#DDD6FE] text-[#6D28D9]' : 'bg-[#F8F9FC] border-[#E5E7EB] text-[#6B7280]'
                  }`}>
                    {rem.status}
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-1.5 text-[11px]">
                {rem.status !== 'cancelled' && (
                  <>
                    <button type="button" onClick={() => actReminder(rem.id, 'snooze', { minutes: 15 })} className="px-2.5 py-1 rounded-lg border border-[#E5E7EB] hover:border-[#7C3AED]">
                      Snooze 15m
                    </button>
                    <button type="button" onClick={() => actReminder(rem.id, 'cancel')} className="px-2.5 py-1 rounded-lg border border-[#E5E7EB] hover:text-amber-700">
                      Cancel
                    </button>
                  </>
                )}
                <button type="button" onClick={() => deleteReminder(rem.id)} className="p-1.5 rounded-lg text-[#6B7280] hover:text-rose-600 hover:bg-rose-50">
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      {deliveries.length > 0 && (
        <div className="p-4 rounded-2xl bg-[#F8F9FC] border border-[#E5E7EB] space-y-2">
          <div className="text-xs font-semibold text-[#111827]">Recent Delivery History</div>
          <div className="space-y-1">
            {deliveries.slice(0, 8).map((dl) => (
              <div key={dl.id} className="text-[11px] text-[#6B7280] flex items-center justify-between gap-2">
                <span>[{dl.channel}] {dl.detail}</span>
                <span className={dl.status === 'delivered' ? 'text-emerald-700 font-medium' : 'text-rose-600'}>{dl.status}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
