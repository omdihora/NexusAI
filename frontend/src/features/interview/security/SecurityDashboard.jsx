import React from 'react';
import { Shield, ShieldAlert, CheckCircle2, AlertCircle, PauseCircle } from 'lucide-react';
import { MONITOR_STATUS } from './config/securityConfig';

function statusClass(status) {
  if (status === MONITOR_STATUS.NORMAL) return 'text-emerald-400';
  if (status === MONITOR_STATUS.MONITORING) return 'text-sky-400';
  if (status === MONITOR_STATUS.CORRECTION_REQUIRED || status === MONITOR_STATUS.UNCERTAIN) return 'text-amber-400';
  if (status === MONITOR_STATUS.WARNING_ISSUED || status === MONITOR_STATUS.TERMINATED) return 'text-rose-400';
  return 'text-[#9393A8]';
}

export default function SecurityDashboard({
  mode,
  warningCount = 0,
  maxWarnings = 3,
  statuses = {},
  latestIncident = null,
  modelReady = false,
  technicalPause = '',
  vadEngine = '',
  workerActive = false,
  perfProfile = 'BALANCED',
  perfMetrics = null,
}) {
  if (mode === 'practice') return null;

  const items = [
    ['Face Visibility', statuses.face || MONITOR_STATUS.MONITORING],
    ['Head Orientation', statuses.head || MONITOR_STATUS.MONITORING],
    ['Audio-Video Sync', statuses.lipSync || MONITOR_STATUS.MONITORING],
    ['Phone / Objects', statuses.objects || (modelReady ? MONITOR_STATUS.MONITORING : MONITOR_STATUS.UNAVAILABLE)],
    ['People in Frame', statuses.people || (modelReady ? MONITOR_STATUS.MONITORING : MONITOR_STATUS.UNAVAILABLE)],
    ['Camera / Mic', statuses.integrity || MONITOR_STATUS.MONITORING],
    ['Browser / Screen', statuses.browser || MONITOR_STATUS.NORMAL],
  ];

  return (
    <div className="p-3.5 rounded-2xl bg-[#101016] border border-white/[0.08] space-y-2.5 text-xs">
      <div className="flex items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1.5 font-semibold text-[#F4F4F8]">
          {warningCount > 0 ? (
            <ShieldAlert className={`w-4 h-4 ${warningCount >= 2 ? 'text-rose-400' : 'text-amber-400'}`} />
          ) : (
            <Shield className="w-4 h-4 text-[#9D5CFF]" />
          )}
          <span>{mode === 'strict' ? 'Strict Proctoring Active' : 'Standard Monitoring'}</span>
        </div>
        {mode !== 'practice' && (
          <span
            className={`px-2 py-0.5 rounded-full font-bold text-[11px] border ${
              warningCount >= 2
                ? 'bg-rose-500/15 text-rose-300 border-rose-500/40'
                : warningCount === 1
                  ? 'bg-amber-500/15 text-amber-300 border-amber-500/40'
                  : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
            }`}
          >
            Warnings: {warningCount} / {maxWarnings}
          </span>
        )}
      </div>

      {technicalPause && (
        <div className="p-2 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 flex items-center gap-2 text-[11px]">
          <PauseCircle className="w-4 h-4 shrink-0" />
          <span>Paused for recovery: {technicalPause}</span>
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-1.5">
        {items.map(([label, st]) => (
          <div key={label} className="px-2.5 py-1.5 rounded-lg bg-[#17171F] border border-white/[0.06] flex items-center justify-between gap-1.5">
            <span className="text-[#9393A8] truncate">{label}</span>
            <span className={`font-semibold text-[10px] shrink-0 inline-flex items-center gap-1 ${statusClass(st)}`}>
              {st === MONITOR_STATUS.NORMAL ? (
                <CheckCircle2 className="w-3 h-3" />
              ) : st === MONITOR_STATUS.UNAVAILABLE ? (
                <AlertCircle className="w-3 h-3" />
              ) : null}
              {st}
            </span>
          </div>
        ))}
      </div>

      {latestIncident && (
        <div className="text-[11px] text-[#C8C8D8] border-t border-white/[0.06] pt-2 truncate">
          Latest event: <strong className="text-amber-300">{latestIncident.type}</strong> — {latestIncident.description}
        </div>
      )}

      {mode !== 'practice' && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[10px] text-[#9393A8] border-t border-white/[0.06] pt-2">
          <span>
            Speech Engine:{' '}
            <strong className="text-[#E5E5F0]">
              {vadEngine === 'silero-vad-onnx'
                ? 'Silero VAD (ONNX)'
                : vadEngine === 'disabled'
                  ? 'Disabled (accommodation)'
                  : 'Web Audio RMS (fallback)'}
            </strong>
          </span>
          <span>
            Correlation: <strong className="text-[#E5E5F0]">{workerActive ? 'Web Worker' : 'Main thread'}</strong>
          </span>
          <span>
            Profile: <strong className="text-[#E5E5F0]">{perfProfile}</strong>
            {perfMetrics?.medianObjectLatencyMs ? ` (${perfMetrics.medianObjectLatencyMs}ms obj)` : ''}
          </span>
        </div>
      )}
    </div>
  );
}
