import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Trash2 } from 'lucide-react';
import { interviewApi } from '../services/interviewApi';
import { deleteLocalRecording } from '../services/recordingService';
import '../styles/interview.css';

export default function InterviewHistory() {
  const [sessions, setSessions] = useState([]);
  const [difficulty, setDifficulty] = useState('all');
  const [loading, setLoading] = useState(true);

  const load = () => {
    setLoading(true);
    interviewApi
      .getHistory({ difficulty })
      .then((res) => setSessions(res.sessions || []))
      .finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, [difficulty]);

  const handleDelete = async (id) => {
    await deleteLocalRecording(id);
    await interviewApi.deleteSession(id);
    load();
  };

  return (
    <div className="interview-workspace flex-1 overflow-y-auto">
      <div className="max-w-5xl mx-auto space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-xl font-semibold text-[#F4F4F8]">Interview History</h1>
          <select
            value={difficulty}
            onChange={(e) => setDifficulty(e.target.value)}
            className="h-9 px-3 rounded-xl bg-[#101016] border border-white/10 text-xs text-[#F4F4F8]"
          >
            <option value="all">All difficulties</option>
            <option value="beginner">Beginner</option>
            <option value="intermediate">Intermediate</option>
            <option value="advanced">Advanced</option>
            <option value="adaptive">Adaptive</option>
          </select>
        </div>

        {loading ? (
          <div className="text-xs text-[#9393A8] py-8 text-center">Loading history…</div>
        ) : sessions.length === 0 ? (
          <div className="p-8 rounded-2xl border border-dashed border-white/10 text-center text-xs text-[#9393A8]">
            No interviews match this filter. <Link to="/interview/setup" className="text-[#42D9FF] underline">Start a new interview</Link>.
          </div>
        ) : (
          <div className="space-y-2.5">
            {sessions.map((s) => (
              <div key={s.id} className="p-4 rounded-2xl bg-[#101016] border border-white/10 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-medium text-[#F4F4F8]">{s.target_role || s.interview_type.replace(/_/g, ' ')}</div>
                  <div className="text-[11px] text-[#9393A8] mt-0.5 capitalize">
                    {s.interview_type.replace(/_/g, ' ')} · {s.difficulty} · {s.status} · {new Date(s.created_at).toLocaleDateString()}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  {s.overall_score != null && (
                    <span className="px-2.5 py-1 rounded-full bg-[#8B5CF6]/20 text-xs font-semibold text-[#D4BBFF]">
                      {s.overall_score}/100
                    </span>
                  )}
                  <Link
                    to={s.status === 'completed' ? `/interview/report/${s.id}` : `/interview/practice/${s.id}`}
                    className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs text-[#F4F4F8]"
                  >
                    {s.status === 'completed' ? 'View Report' : 'Resume'}
                  </Link>
                  <button
                    type="button"
                    onClick={() => handleDelete(s.id)}
                    className="p-2 rounded-lg text-[#9393A8] hover:text-rose-400 hover:bg-rose-500/15"
                    aria-label="Delete interview"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
