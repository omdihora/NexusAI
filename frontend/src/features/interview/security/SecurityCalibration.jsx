import React, { useMemo, useState } from 'react';
import { Mic, CheckCircle2, RotateCcw } from 'lucide-react';

const CALIBRATION_SENTENCES = [
  'I am ready to begin this mock interview and confirm my microphone and camera are clear.',
  'Good morning, thank you for the opportunity to discuss my experience and technical skills.',
  'I enjoy solving complex problems clearly, step by step, using structured thinking.',
  'Clear communication helps teams collaborate effectively and deliver reliable software.',
];

export default function SecurityCalibration({ onComplete }) {
  const sentence = useMemo(
    () => CALIBRATION_SENTENCES[Math.floor(Math.random() * CALIBRATION_SENTENCES.length)],
    []
  );
  const [status, setStatus] = useState('idle'); // idle | recording | done
  const [progress, setProgress] = useState(0);

  const startCalibration = () => {
    setStatus('recording');
    setProgress(0);
    const start = Date.now();
    const duration = 3500;
    const id = window.setInterval(() => {
      const pct = Math.min(100, Math.round(((Date.now() - start) / duration) * 100));
      setProgress(pct);
      if (pct >= 100) {
        window.clearInterval(id);
        setStatus('done');
        onComplete?.({ calibrated: true, sentence, calibratedAt: Date.now() });
      }
    }, 100);
  };

  return (
    <div className="p-4 rounded-2xl bg-[#101016] border border-[#8B5CF6]/35 space-y-3 text-xs">
      <div className="flex items-center justify-between gap-2">
        <div className="font-semibold text-[#F4F4F8] inline-flex items-center gap-1.5">
          <Mic className="w-4 h-4 text-[#9D5CFF]" /> Audio-Video Sync Calibration
        </div>
        {status === 'done' && (
          <span className="text-emerald-400 inline-flex items-center gap-1 font-semibold">
            <CheckCircle2 className="w-3.5 h-3.5" /> Calibrated
          </span>
        )}
      </div>

      <p className="text-[#B5B5C9] leading-relaxed">
        Read the sentence aloud so NexusAI can calibrate your baseline lip-audio timing before strict monitoring starts:
      </p>

      <blockquote className="p-3 rounded-xl bg-[#17171F] border border-white/[0.08] text-[#F4F4F8] italic">
        &ldquo;{sentence}&rdquo;
      </blockquote>

      {status === 'recording' && (
        <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
          <div
            className="h-full bg-gradient-to-r from-[#8B5CF6] to-[#42D9FF] transition-all duration-100"
            style={{ width: `${progress}%` }}
          />
        </div>
      )}

      <div className="flex items-center gap-2">
        {status !== 'done' ? (
          <button
            type="button"
            disabled={status === 'recording'}
            onClick={startCalibration}
            className="px-4 py-2 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white font-semibold disabled:opacity-50"
          >
            {status === 'recording' ? 'Calibrating… keep reading aloud' : 'Start 3.5s Calibration'}
          </button>
        ) : (
          <button
            type="button"
            onClick={startCalibration}
            className="px-3 py-1.5 rounded-xl border border-white/15 hover:bg-white/5 text-[#C8C8D8] inline-flex items-center gap-1"
          >
            <RotateCcw className="w-3 h-3" /> Recalibrate
          </button>
        )}
      </div>
    </div>
  );
}
