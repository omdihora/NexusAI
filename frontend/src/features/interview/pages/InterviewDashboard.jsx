import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { BarChart3, Clock, History, Play, ShieldCheck, Video } from 'lucide-react';
import { interviewApi } from '../services/interviewApi';
import '../styles/interview.css';

export default function InterviewDashboard() {
  const [progress, setProgress] = useState(null);
  const [recent, setRecent] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    Promise.all([
      interviewApi.getProgress().catch(() => null),
      interviewApi.getHistory().catch(() => ({ sessions: [] })),
    ]).then(([p, h]) => {
      if (!active) return;
      setProgress(p);
      setRecent((h?.sessions || []).slice(0, 5));
      setLoading(false);
    });
    return () => { active = false; };
  }, []);

  return (
    <div className="interview-workspace flex-1 overflow-y-auto">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="p-6 rounded-3xl border border-white/10 bg-[#101016] flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#9D5CFF]/15 border border-[#9D5CFF]/30 text-[11px] font-semibold text-[#C4A0FF]">
              <Video className="w-3.5 h-3.5" /> Nexus Interview AI Studio
            </div>
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-[#F4F4F8]">
              Real-Time AI Video Interview Practice
            </h1>
            <p className="text-xs sm:text-sm text-[#9393A8]">
              Practice verbal technical, HR, behavioral, admission, and IELTS interviews with local MediaPipe camera coaching,
              speech metrics, contextual follow-ups, and evidence-based reports — 100% free-tier powered.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <Link
              to="/live"
              className="inline-flex items-center gap-2 px-4 py-3 rounded-xl bg-white/[0.07] hover:bg-white/[0.12] border border-white/15 text-[#F4F4F8] text-sm font-semibold transition"
            >
              Open Nexus Live
            </Link>
            <Link
              to="/interview/setup"
              className="inline-flex items-center gap-2 px-5 py-3 rounded-xl text-white text-sm font-semibold shadow-aurora-sm transition hover:brightness-110"
              style={{ background: 'linear-gradient(135deg, #8B5CF6, #2C64ED)' }}
            >
              <Play className="w-4 h-4" /> Start Mock Interview
            </Link>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[
            ['Total Sessions', progress?.total_sessions ?? 0],
            ['Completed', progress?.completed_sessions ?? 0],
            ['Average Score', progress?.average_score != null ? `${progress.average_score}` : '—'],
            ['Best Score', progress?.best_score != null ? `${progress.best_score}` : '—'],
          ].map(([lbl, val]) => (
            <div key={lbl} className="interview-score-card">
              <div className="text-xs text-[#9393A8]">{lbl}</div>
              <div className="text-2xl font-bold text-[#F4F4F8] mt-1">{loading ? '…' : val}</div>
            </div>
          ))}
        </div>

        <div className="grid md:grid-cols-3 gap-3">
          <Link to="/interview/setup" className="p-5 rounded-2xl bg-[#101016] border border-white/10 hover:border-[#8B5CF6]/50 transition space-y-2">
            <Video className="w-5 h-5 text-[#8B5CF6]" />
            <div className="text-sm font-semibold text-[#F4F4F8]">New Interview Session</div>
            <div className="text-xs text-[#9393A8]">25 categories, resume-based questions, guided or exam simulation modes.</div>
          </Link>
          <Link to="/interview/history" className="p-5 rounded-2xl bg-[#101016] border border-white/10 hover:border-[#8B5CF6]/50 transition space-y-2">
            <History className="w-5 h-5 text-[#42D9FF]" />
            <div className="text-sm font-semibold text-[#F4F4F8]">Interview History</div>
            <div className="text-xs text-[#9393A8]">Review past reports, transcripts, local recordings, or resume sessions.</div>
          </Link>
          <Link to="/interview/progress" className="p-5 rounded-2xl bg-[#101016] border border-white/10 hover:border-[#8B5CF6]/50 transition space-y-2">
            <BarChart3 className="w-5 h-5 text-emerald-400" />
            <div className="text-sm font-semibold text-[#F4F4F8]">Progress Analytics</div>
            <div className="text-xs text-[#9393A8]">Track score trends, category averages, and practice consistency.</div>
          </Link>
        </div>

        <div className="p-5 rounded-2xl bg-[#101016] border border-white/10 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#F4F4F8]">Recent Interviews</h2>
            <Link to="/interview/history" className="text-xs text-[#42D9FF] hover:underline">View all</Link>
          </div>
          {recent.length === 0 ? (
            <div className="text-xs text-[#9393A8] py-6 text-center border border-dashed border-white/10 rounded-xl">
              No interviews yet. Start your first mock interview to see reports and analytics here.
            </div>
          ) : (
            <div className="space-y-2">
              {recent.map((s) => (
                <div key={s.id} className="p-3.5 rounded-xl bg-[#17171F] border border-white/[0.07] flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-medium text-[#F4F4F8]">
                      {s.target_role || s.interview_type.replace(/_/g, ' ')}
                    </div>
                    <div className="text-[11px] text-[#9393A8] flex items-center gap-2 mt-0.5">
                      <span className="capitalize">{s.difficulty}</span>
                      <span>· {s.practice_mode}</span>
                      <span className="inline-flex items-center gap-1"><Clock className="w-3 h-3" /> {Math.round((s.duration_seconds || 0) / 60)}m</span>
                      <span>· {s.status}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {s.overall_score != null && (
                      <span className="px-2.5 py-1 rounded-full bg-[#8B5CF6]/20 border border-[#8B5CF6]/35 text-xs font-semibold text-[#D4BBFF]">
                        {s.overall_score}/100
                      </span>
                    )}
                    {s.status === 'completed' ? (
                      <Link to={`/interview/report/${s.id}`} className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs text-[#F4F4F8]">
                        Report
                      </Link>
                    ) : (
                      <Link to={`/interview/practice/${s.id}`} className="px-3 py-1.5 rounded-lg bg-[#8B5CF6] text-xs font-medium text-white">
                        Resume
                      </Link>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="p-4 rounded-2xl bg-[#101016] border border-white/[0.08] flex items-start gap-3 text-xs text-[#9393A8]">
          <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
          <p>
            Privacy-first practice: video/pose analysis runs locally in your browser using MediaPipe.
            Recordings stay locally on your device unless you explicitly delete them.
            Scores reflect demonstrated answer content only — facial appearance, gaze, posture, and accent never lower scores.
          </p>
        </div>
      </div>
    </div>
  );
}
