import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Mic, CheckCircle2, RotateCcw, AlertCircle } from 'lucide-react';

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
  const [status, setStatus] = useState('idle'); // idle | recording | done | error
  const [progress, setProgress] = useState(0);
  const [liveLevel, setLiveLevel] = useState(0);
  const [baseline, setBaseline] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');

  const streamRef = useRef(null);
  const audioCtxRef = useRef(null);
  const timerRef = useRef(null);

  const cleanupMedia = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    try {
      audioCtxRef.current?.close?.();
    } catch {
      // ignore
    }
    audioCtxRef.current = null;
    streamRef.current?.getTracks?.().forEach((t) => t.stop());
    streamRef.current = null;
    setLiveLevel(0);
  };

  useEffect(() => cleanupMedia, []);

  const startCalibration = async () => {
    cleanupMedia();
    setErrorMsg('');
    setBaseline(null);
    setProgress(0);

    let stream = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
    } catch {
      setStatus('error');
      setErrorMsg('Microphone permission is required to measure your real speech baseline.');
      return;
    }

    streamRef.current = stream;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const ctx = new AudioCtx();
    audioCtxRef.current = ctx;
    const src = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    src.connect(analyser);
    const buf = new Uint8Array(analyser.fftSize);

    const samples = [];
    const start = Date.now();
    const duration = 3500;
    setStatus('recording');

    timerRef.current = window.setInterval(() => {
      analyser.getByteTimeDomainData(buf);
      let sumSq = 0;
      for (let i = 0; i < buf.length; i++) {
        const norm = (buf[i] - 128) / 128;
        sumSq += norm * norm;
      }
      const rms = Math.sqrt(sumSq / buf.length);
      samples.push(rms);
      setLiveLevel(Math.min(100, Math.round(rms * 350)));

      const pct = Math.min(100, Math.round(((Date.now() - start) / duration) * 100));
      setProgress(pct);

      if (pct >= 100) {
        cleanupMedia();
        const avgRms = samples.reduce((a, b) => a + b, 0) / Math.max(1, samples.length);
        const peakRms = samples.length ? Math.max(...samples) : 0;
        const measured = {
          calibrated: true,
          avgRms: Number(avgRms.toFixed(4)),
          peakRms: Number(peakRms.toFixed(4)),
          speechDetected: peakRms >= 0.04,
          sentence,
          calibratedAt: Date.now(),
        };
        setBaseline(measured);
        setStatus('done');
        onComplete?.(measured);
      }
    }, 60);
  };

  return (
    <div className="p-4 rounded-2xl bg-[#101016] border border-[#8B5CF6]/35 space-y-3 text-xs">
      <div className="flex items-center justify-between gap-2">
        <div className="font-semibold text-[#F4F4F8] inline-flex items-center gap-1.5">
          <Mic className="w-4 h-4 text-[#9D5CFF]" /> Real Audio Baseline Calibration
        </div>
        {status === 'done' && (
          <span className={`${baseline?.speechDetected ? 'text-emerald-400' : 'text-amber-400'} inline-flex items-center gap-1 font-semibold`}>
            {baseline?.speechDetected ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertCircle className="w-3.5 h-3.5" />}
            {baseline?.speechDetected ? 'Calibrated' : 'Low audio detected'}
          </span>
        )}
      </div>

      <p className="text-[#B5B5C9] leading-relaxed">
        Read this sentence aloud to measure your real microphone speech level before starting strict monitoring:
      </p>

      <blockquote className="p-3 rounded-xl bg-[#17171F] border border-white/[0.08] text-[#F4F4F8] italic">
        &ldquo;{sentence}&rdquo;
      </blockquote>

      {errorMsg && (
        <div className="p-2.5 rounded-xl bg-rose-500/12 border border-rose-500/30 text-rose-200 text-[11px]">
          {errorMsg}
        </div>
      )}

      {status === 'recording' && (
        <div className="space-y-1.5">
          <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-[#8B5CF6] to-[#42D9FF] transition-all duration-100"
              style={{ width: `${progress}%` }}
            />
          </div>
          <div className="flex items-center gap-2 text-[10px] text-[#9393A8]">
            <span>Mic level:</span>
            <div className="flex-1 h-1.5 rounded-full bg-white/10 overflow-hidden">
              <div
                className="h-full bg-emerald-400 transition-all duration-75"
                style={{ width: `${liveLevel}%` }}
              />
            </div>
          </div>
        </div>
      )}

      {status === 'done' && baseline && (
        <div className="text-[11px] text-[#B5B5C9]">
          Measured average RMS: <strong className="text-[#F4F4F8]">{baseline.avgRms}</strong> · Peak:{' '}
          <strong className="text-[#F4F4F8]">{baseline.peakRms}</strong>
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
            {status === 'recording' ? 'Listening… keep reading aloud' : 'Start 3.5s Mic Calibration'}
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
