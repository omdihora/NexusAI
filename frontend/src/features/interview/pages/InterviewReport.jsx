import {useAgentPage,field,choice,toggle,button,text} from '../../../features/voice-agent/registry';
import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Download, Trash2, Video } from 'lucide-react';
import InterviewScoreChart from '../components/InterviewScoreChart';
import { interviewApi } from '../services/interviewApi';
import {
  deleteLocalRecording,
  downloadRecording,
  exportInterviewReportPdf,
  loadLocalRecording,
} from '../services/recordingService';
import '../styles/interview.css';

export default function InterviewReport() {
  const { sessionId } = useParams();
  const [report, setReport] = useState(null);
  const [recordingBlob, setRecordingBlob] = useState(null);
  const [recordingUrl, setRecordingUrl] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let url = '';
    interviewApi.getReport(sessionId).then(setReport).catch((e) => setError(e?.message || 'Report unavailable.'));
    loadLocalRecording(sessionId).then((blob) => {
      if (blob) {
        setRecordingBlob(blob);
        url = URL.createObjectURL(blob);
        setRecordingUrl(url);
      }
    });
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [sessionId]);

  const handleDeleteRecording = async () => {
    await deleteLocalRecording(sessionId);
    await interviewApi.deleteRecording(sessionId).catch(() => {});
    if (recordingUrl) URL.revokeObjectURL(recordingUrl);
    setRecordingBlob(null);
    setRecordingUrl('');
  };

  useAgentPage('report',{ready:!!report,actions:{
    download:button('Export requested',async()=>{await exportInterviewReportPdf(report);return true},{confirm:true})}
  });

  if (error) return <div className="interview-workspace p-8 text-rose-300 text-sm">{error}</div>;
  if (!report) return <div className="interview-workspace p-8 text-[#9393A8] text-sm">Loading interview report…</div>;

  return (
    <div className="interview-workspace flex-1 overflow-y-auto">
      <div className="max-w-5xl mx-auto space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link to="/interview" className="inline-flex items-center gap-1.5 text-xs text-[#9393A8] hover:text-[#F4F4F8]">
            <ArrowLeft className="w-4 h-4" /> Back to Interview Studio
          </Link>
          <button
            type="button"
            onClick={() => exportInterviewReportPdf(report)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-white text-xs font-semibold shadow-aurora-sm"
            style={{ background: 'linear-gradient(135deg, #8B5CF6, #2C64ED)' }}
          >
            <Download className="w-3.5 h-3.5" /> Export PDF Report
          </button>
        </div>

        <div className="p-6 rounded-3xl bg-[#101016] border border-white/10 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 className="text-2xl font-semibold text-[#F4F4F8]">
                {report.target_role || report.interview_type.replace(/_/g, ' ')} — Report
              </h1>
              <p className="text-xs text-[#9393A8] mt-1 capitalize">
                {report.interview_type.replace(/_/g, ' ')} · {report.difficulty} · {report.practice_mode} · Rubric {report.rubric_version}
              </p>
            </div>
            <div className="text-right">
              <div className="text-3xl font-bold text-[#F4F4F8]">
                {report.overall_score != null ? `${report.overall_score}` : '—'}
                <span className="text-sm font-normal text-[#9393A8]"> / 100</span>
              </div>
              <div className="text-[11px] text-[#9393A8]">
                Coverage: {report.score_coverage != null ? `${Math.round(report.score_coverage * 100)}%` : '0%'}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
            {[
              ['Answered / Skipped', `${report.questions_answered} / ${report.questions_skipped}`],
              ['Avg Speaking Rate', report.words_per_minute != null ? `${report.words_per_minute} WPM` : '—'],
              ['Filler Words', report.filler_count ?? '—'],
              ['Facing Camera', report.camera_facing_percentage != null ? `${report.camera_facing_percentage}%` : '—'],
            ].map(([lbl, val]) => (
              <div key={lbl} className="p-3.5 rounded-xl bg-[#17171F] border border-white/[0.08]">
                <div className="text-[11px] text-[#9393A8]">{lbl}</div>
                <div className="text-lg font-semibold text-[#F4F4F8] mt-0.5">{val}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="p-5 rounded-2xl bg-[#101016] border border-white/10 space-y-3">
          <h2 className="text-sm font-semibold text-[#F4F4F8]">Rubric Score Breakdown</h2>
          <InterviewScoreChart scores={report.metric_averages || {}} />
          <p className="text-[11px] text-[#9393A8]">{report.assessment_note}</p>
        </div>

        {recordingUrl && (
          <div className="p-5 rounded-2xl bg-[#101016] border border-white/10 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-[#F4F4F8] flex items-center gap-2">
                <Video className="w-4 h-4 text-[#8B5CF6]" /> Private Local Recording
              </h2>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => downloadRecording(recordingBlob, sessionId)}
                  className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs text-[#F4F4F8] inline-flex items-center gap-1"
                >
                  <Download className="w-3.5 h-3.5" /> Download
                </button>
                <button
                  type="button"
                  onClick={handleDeleteRecording}
                  className="px-3 py-1.5 rounded-lg bg-rose-500/15 border border-rose-500/30 text-xs text-rose-300 inline-flex items-center gap-1"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Delete Recording
                </button>
              </div>
            </div>
            <video src={recordingUrl} controls className="w-full rounded-xl bg-black max-h-[420px]" />
          </div>
        )}

        <div className="grid md:grid-cols-2 gap-4">
          <div className="p-5 rounded-2xl bg-[#101016] border border-white/10 space-y-2 text-xs">
            <h3 className="text-sm font-semibold text-emerald-300">Key Strengths</h3>
            {(report.strengths || []).length > 0 ? (
              <ul className="list-disc pl-4 space-y-1 text-[#D6D6E4]">
                {report.strengths.map((s, i) => <li key={i}>{s}</li>)}
              </ul>
            ) : <p className="text-[#9393A8]">No strengths recorded yet.</p>}
          </div>
          <div className="p-5 rounded-2xl bg-[#101016] border border-white/10 space-y-2 text-xs">
            <h3 className="text-sm font-semibold text-amber-300">Areas to Improve</h3>
            {(report.improvements || []).length > 0 ? (
              <ul className="list-disc pl-4 space-y-1 text-[#D6D6E4]">
                {report.improvements.map((s, i) => <li key={i}>{s}</li>)}
              </ul>
            ) : <p className="text-[#9393A8]">No improvement items recorded yet.</p>}
          </div>
        </div>

        <div className="space-y-3">
          <h2 className="text-sm font-semibold text-[#F4F4F8]">Question-by-Question Review</h2>
          {(report.questions || []).map((q) => (
            <div key={q.question_id} className="p-5 rounded-2xl bg-[#101016] border border-white/10 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-[#B484FF]">
                  Q{q.sequence}{q.is_follow_up ? ' (Follow-up)' : ''}
                </span>
                <span className="px-2.5 py-0.5 rounded-full bg-white/10 text-[#F4F4F8] font-medium">
                  {q.skipped ? 'Skipped' : q.score != null ? `Score: ${q.score}/100` : 'Unscored'}
                </span>
              </div>
              <p className="text-sm font-medium text-[#F4F4F8]">{q.question}</p>
              {!q.skipped && q.transcript && (
                <div className="p-3 rounded-xl bg-[#17171F] border border-white/[0.06] text-[#C8C8D8]">
                  <span className="font-semibold text-[#9393A8]">Your answer: </span>{q.transcript}
                </div>
              )}
              {q.evaluation?.improved_answer && (
                <div className="p-3 rounded-xl bg-[#8B5CF6]/10 border border-[#8B5CF6]/25 text-[#E4E4EF]">
                  <span className="font-semibold text-[#C4A0FF]">Improved answer: </span>{q.evaluation.improved_answer}
                </div>
              )}
              {(q.evaluation?.limitations || []).map((lim, i) => (
                <p key={i} className="text-[11px] text-amber-300">{lim}</p>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
