import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ShieldAlert } from 'lucide-react';
import { api } from '../services/api';

export default function AdminDashboard() {
  const { t } = useTranslation();
  const [stats, setStats] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api('analytics/admin/')
      .then(setStats)
      .catch((e) => setError(e.message));
  }, []);

  if (error) {
    return (
      <div className="p-6 max-w-4xl mx-auto">
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-sm">{error}</div>
      </div>
    );
  }

  if (!stats) {
    return <div className="p-6 text-sm text-[#6B7280]">{t('common.loading', 'Loading…')}</div>;
  }

  const cards = [
    [t('admin.nav.users', 'Users'), stats.summary.total_users],
    [t('common.active', 'Active'), stats.summary.verified_users],
    [t('sidebar.chatHistory', 'Chat History'), stats.summary.total_conversations],
    [t('nav.aiChat', 'Messages'), stats.summary.total_messages],
    [t('nav.knowledgeBase', 'Knowledge Base'), stats.summary.total_documents],
    [t('admin.nav.ai', 'AI Errors'), stats.summary.total_api_errors],
  ];

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-white text-[#111827]">
      <div className="max-w-6xl mx-auto space-y-6">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2 text-[#111827]">
            <ShieldAlert className="w-6 h-6 text-[#7C3AED]" /> {t('admin.portalTitle', 'NexusAI Admin')}
          </h1>
          <p className="text-xs text-[#6B7280] mt-1">Real-time metrics queried directly from Django ORM records.</p>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {cards.map(([label, value]) => (
            <div key={label} className="p-4 rounded-2xl bg-white border border-[#E5E7EB] shadow-nexus-xs">
              <div className="text-[11px] text-[#6B7280] font-medium">{label}</div>
              <div className="text-2xl font-bold text-[#111827] mt-1">{value}</div>
            </div>
          ))}
        </div>

        <div className="grid lg:grid-cols-2 gap-6">
          <div className="p-5 rounded-2xl bg-white border border-[#E5E7EB] shadow-nexus-xs space-y-3">
            <h2 className="font-semibold text-sm text-[#111827]">AI Provider Calls &amp; Errors</h2>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={stats.provider_usage}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
                  <XAxis dataKey="provider" stroke="#6B7280" fontSize={12} />
                  <YAxis stroke="#6B7280" fontSize={12} />
                  <Tooltip contentStyle={{ backgroundColor: '#FFFFFF', borderColor: '#E5E7EB', borderRadius: 12 }} />
                  <Bar dataKey="calls" fill="#7C3AED" radius={[6, 6, 0, 0]} />
                  <Bar dataKey="errors" fill="#DC2626" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="p-5 rounded-2xl bg-white border border-[#E5E7EB] shadow-nexus-xs space-y-3">
            <h2 className="font-semibold text-sm text-[#111827]">Recent Registered Accounts</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-[#6B7280] border-b border-[#E5E7EB]">
                    <th className="py-2">Email</th>
                    <th className="py-2">Status</th>
                    <th className="py-2">Role</th>
                  </tr>
                </thead>
                <tbody>
                  {stats.recent_users.map((u) => (
                    <tr key={u.id} className="border-b border-[#E5E7EB]/60">
                      <td className="py-2 text-[#111827]">{u.email}</td>
                      <td className="py-2 text-[#6B7280]">{u.is_active ? 'Verified' : 'Pending OTP'}</td>
                      <td className="py-2 text-[#6B7280]">{u.is_staff ? 'Admin' : 'User'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
