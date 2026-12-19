import React from 'react';
import { ShieldAlert, Clock, CheckCircle2 } from 'lucide-react';

export default function SecurityIncidentReport({ report }) {
  if (!report) return null;

  return (
    <div className="space-y-4 text-xs text-[#E5E5F0]">
      <div className="p-4 rounded-2xl bg-[#17171F] border border-rose-500/35 space-y-2">
        <div className="flex items-center gap-2 text-rose-400 font-bold text-sm">
          <ShieldAlert className="w-5 h-5" />
          <span>{report.status_label}</span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 text-[11px]">
          <div>
            <div className="text-[#9393A8]">Session ID</div>
            <div className="font-mono truncate">{report.session_id}</div>
          </div>
          <div>
            <div className="text-[#9393A8]">Category</div>
            <div className="capitalize font-medium">{report.interview_type}</div>
          </div>
          <div>
            <div className="text-[#9393A8]">Warnings</div>
            <div className="font-bold text-rose-300">
              {report.warning_count} / {report.max_warnings}
            </div>
          </div>
          <div>
            <div className="text-[#9393A8]">Duration</div>
            <div>{Math.round(report.duration_seconds || 0)}s</div>
          </div>
        </div>
      </div>

      <div className="p-4 rounded-2xl bg-[#101016] border border-white/[0.08] space-y-2.5">
        <h3 className="text-sm font-semibold text-[#F4F4F8]">Recorded Security Incidents ({report.incidents?.length || 0})</h3>
        {(!report.incidents || report.incidents.length === 0) ? (
          <div className="text-[#9393A8]">No confirmed security incidents recorded.</div>
        ) : (
          <div className="space-y-2">
            {report.incidents.map((inc) => (
              <div key={inc.incident_id} className="p-3 rounded-xl bg-[#17171F] border border-white/[0.07] space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-amber-300">
                    Warning {inc.warning_number} · {inc.incident_type}
                  </span>
                  <span className="text-[11px] text-[#9393A8] inline-flex items-center gap-1">
                    <Clock className="w-3 h-3" /> {inc.created_at ? new Date(inc.created_at).toLocaleString() : '—'}
                  </span>
                </div>
                <div className="text-[#D4D4E0]">{inc.description}</div>
                {inc.evidence && Object.keys(inc.evidence).length > 0 && (
                  <div className="text-[11px] text-[#9393A8] font-mono">
                    Evidence: {JSON.stringify(inc.evidence)}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {report.answered_before_termination?.length > 0 && (
        <div className="p-4 rounded-2xl bg-[#101016] border border-white/[0.08] space-y-2">
          <h3 className="text-sm font-semibold text-[#F4F4F8] inline-flex items-center gap-1.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-400" /> Questions Answered Before Termination
          </h3>
          {report.answered_before_termination.map((q) => (
            <div key={q.sequence} className="p-3 rounded-xl bg-[#17171F] border border-white/[0.06] space-y-1">
              <div className="font-semibold text-[#F4F4F8]">
                Q{q.sequence}. {q.question}
              </div>
              <div className="text-[#B5B5C9]">{q.skipped ? '(Skipped)' : q.transcript || '—'}</div>
            </div>
          ))}
        </div>
      )}

      <div className="p-4 rounded-2xl bg-[#101016] border border-white/[0.07] text-[11px] text-[#9393A8] space-y-1">
        <div className="font-semibold text-[#C8C8D8]">Technical Limitations &amp; Notice</div>
        {(report.limitations || []).map((line, i) => (
          <div key={i}>• {line}</div>
        ))}
      </div>
    </div>
  );
}
