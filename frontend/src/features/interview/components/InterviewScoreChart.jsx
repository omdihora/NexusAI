import React from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

export default function InterviewScoreChart({ scores = {} }) {
  const data = [
    { name: 'Technical', score: scores.technical_accuracy },
    { name: 'Relevance', score: scores.answer_relevance },
    { name: 'Comm.', score: scores.communication },
    { name: 'Fluency', score: scores.speaking_fluency },
    { name: 'Grammar', score: scores.grammar_vocabulary },
    { name: 'Structure', score: scores.answer_structure },
  ].filter((item) => typeof item.score === 'number' && Number.isFinite(item.score));

  if (!data.length) {
    return (
      <div className="h-[240px] flex items-center justify-center text-xs text-[#9393A8] border border-dashed border-white/10 rounded-2xl">
        No scored rubric metrics available for this session yet.
      </div>
    );
  }

  return (
    <div className="w-full h-[260px]">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data}>
          <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.08)" />
          <XAxis dataKey="name" tick={{ fill: '#9393A8', fontSize: 12 }} />
          <YAxis domain={[0, 100]} tick={{ fill: '#9393A8', fontSize: 12 }} />
          <Tooltip
            contentStyle={{
              backgroundColor: '#14141C',
              borderColor: 'rgba(255,255,255,0.12)',
              borderRadius: 12,
              fontSize: 12,
              color: '#F4F4F8',
            }}
          />
          <Bar dataKey="score" fill="#8B5CF6" radius={[8, 8, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
