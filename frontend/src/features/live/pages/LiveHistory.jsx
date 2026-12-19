import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Trash2 } from 'lucide-react';
import { rootHttp } from '../../../services/api';
import '../../interview/styles/interview.css';

export default function LiveHistory() {
  const [sessions, setSessions] = useState([]);
  const [loading, setLoading] = useState(true);

  const load = () => {
    setLoading(true);
    rootHttp
      .get('/api/interviews/live/sessions/')
      .then((res) => setSessions(res.data?.sessions || []))
      .finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, []);

  const handleDelete = async (id) => {
    await rootHttp.delete(`/api/interviews/live/sessions/${id}/`);
    load();
  };

  return (
    <div className="interview-workspace">
      <div className="max-w-4xl mx-auto space-y-4">
        <div className="flex items-center justify-between">
          <h1 className="text-xl font-semibold text-[#F4F4F8]">Nexus Live History</h1>
          <Link to="/live" className="px-3.5 py-2 rounded-xl bg-[#8B5CF6] text-xs font-semibold text-white">
            New Live Chat
          </Link>
        </div>
        {loading ? (
          <div className="text-xs text-[#9393A8] py-8 text-center">Loading…</div>
        ) : sessions.length === 0 ? (
          <div className="p-8 rounded-2xl border border-dashed border-white/10 text-center text-xs text-[#9393A8]">
            No saved Nexus Live conversations yet.
          </div>
        ) : (
          <div className="space-y-2.5">
            {sessions.map((s) => (
              <div key={s.id} className="p-4 rounded-2xl bg-[#101016] border border-white/10 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-medium text-[#F4F4F8] truncate">{s.title}</div>
                  <div className="text-[11px] text-[#9393A8] mt-0.5">
                    {s.language} · {s.model_used || 'Auto'} · {new Date(s.updated_at || s.created_at).toLocaleString()}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <Link to={`/live/session/${s.id}`} className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs text-[#F4F4F8]">
                    Open
                  </Link>
                  <button
                    type="button"
                    onClick={() => handleDelete(s.id)}
                    className="p-2 rounded-lg text-[#9393A8] hover:text-rose-400 hover:bg-rose-500/15"
                    aria-label="Delete live session"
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
