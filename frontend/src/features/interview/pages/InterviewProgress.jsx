import React, { useEffect, useState } from 'react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { interviewApi } from '../services/interviewApi';
import '../styles/interview.css';

export default function InterviewProgress() {
  const [data, setData] = useState(null);

  useEffect(() => {
    interviewApi.getProgress().then(setData).catch(() => {});
  }, []);

  if (!data) return <div className="interview-workspace p-8 text-[#9393A8] text-sm">Loading progress analytics…</div>;

  return (
    <div className="interview-workspace flex-1 overflow-y-auto">
      <div className="max-w-5xl mx-auto space-y-5">
        <h1 className="text-xl font-semibold text-[#F4F4F8]">Interview Progress Analytics</h1>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            ['Total Sessions', data.total_sessions],
            ['Completed', data.completed_sessions],
            ['Average Score', data.average_score ?? '—'],
            ['Best Score', data.best_score ?? '—'],
          ].map(([lbl, val]) => (
            <div key={lbl} className="interview-score-card">
              <div className="text-xs text-[#9393A8]">{lbl}</div>
              <div className="text-2xl font-bold text-[#F4F4F8] mt-1">{val}</div>
            </div>
          ))}
        </div>

        <div className="p-5 rounded-2xl bg-[#101016] border border-white/10 space-y-3">
          <h2 className="text-sm font-semibold text-[#F4F4F8]">Score Trend Over Time</h2>
          {(data.score_trend || []).length === 0 ? (
            <div className="h-[220px] flex items-center justify-center text-xs text-[#9393A8] border border-dashed border-white/10 rounded-xl">
              Complete scored interviews to unlock your trend chart.
            </div>
          ) : (
            <div className="w-full h-[260px]">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={data.score_trend}>
                  <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.08)" />
                  <XAxis dataKey="date" tick={{ fill: '#9393A8', fontSize: 11 }} />
                  <YAxis domain={[0, 100]} tick={{ fill: '#9393A8', fontSize: 11 }} />
                  <Tooltip contentStyle={{ backgroundColor: '#14141C', borderColor: 'rgba(255,255,255,0.12)', borderRadius: 12, color: '#F4F4F8' }} />
                  <Line type="monotone" dataKey="score" stroke="#8B5CF6" strokeWidth={2.5} dot={{ fill: '#42D9FF' }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
