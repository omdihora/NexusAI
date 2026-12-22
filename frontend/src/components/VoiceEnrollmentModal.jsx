import React, { useEffect, useRef, useState } from 'react';
import { AudioLines, CheckCircle2, Mic, RefreshCw, ShieldCheck, X } from 'lucide-react';
import { api } from '../services/api';
import { sample as recordVoiceSample } from '../voice';

export default function VoiceEnrollmentModal({ open, onClose, onComplete }) {
  const [consent, setConsent] = useState(false);
  const [step, setStep] = useState('consent'); // consent | enrolling | done | unavailable
  const [phrase, setPhrase] = useState('');
  const [sampleCount, setSampleCount] = useState(0);
  const [requiredSamples, setRequiredSamples] = useState(5);
  const [recording, setRecording] = useState(false);
  const [busy, setBusy] = useState(false);
  const [qualityMsg, setQualityMsg] = useState('');
  const [error, setError] = useState('');

  const canvasRef = useRef(null);
  const rafRef = useRef(null);
  const waveStreamRef = useRef(null);
  const audioCtxRef = useRef(null);
  const abortRef = useRef(null);

  const stopWaveform = () => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    try {
      audioCtxRef.current?.close?.();
    } catch {}
    audioCtxRef.current = null;
    waveStreamRef.current?.getTracks?.().forEach((t) => t.stop());
    waveStreamRef.current = null;
  };

  useEffect(() => {
    if (!open) {
      abortRef.current?.abort?.();
      stopWaveform();
    }
    return () => {
      abortRef.current?.abort?.();
      stopWaveform();
    };
  }, [open]);

  if (!open) return null;

  const startWaveform = async () => {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true });
      waveStreamRef.current = s;
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      const ctx = new AudioCtx();
      audioCtxRef.current = ctx;
      const src = ctx.createMediaStreamSource(s);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      src.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);

      const draw = () => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const c = canvas.getContext('2d');
        analyser.getByteFrequencyData(data);
        c.clearRect(0, 0, canvas.width, canvas.height);
        const barW = canvas.width / data.length;
        for (let i = 0; i < data.length; i++) {
          const val = data[i] / 255;
          const h = Math.max(4, val * canvas.height);
          const grad = c.createLinearGradient(0, 0, 0, canvas.height);
          grad.addColorStop(0, '#42D9FF');
          grad.addColorStop(1, '#9D5CFF');
          c.fillStyle = grad;
          c.fillRect(i * barW + 1, (canvas.height - h) / 2, Math.max(2, barW - 2), h);
        }
        rafRef.current = requestAnimationFrame(draw);
      };
      draw();
    } catch {
      // Waveform optional; sample recorder will report permission errors cleanly
    }
  };

  const handleStartEnrollment = async () => {
    if (!consent) {
      setError('Please accept microphone and biometric storage consent first.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const res = await api('voice/enroll/start/', 'POST', { consent: true });
      setPhrase(res.phrase || '');
      setSampleCount(res.samples || 0);
      setRequiredSamples(res.required_samples || 5);
      setStep('enrolling');
    } catch (e) {
      setError(e.message || 'Voice enrollment unavailable right now.');
      if ((e.message || '').toLowerCase().includes('unavailable')) {
        setStep('unavailable');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleRecordSample = async () => {
    setBusy(true);
    setRecording(true);
    setError('');
    setQualityMsg('Listening… speak clearly for 6 seconds.');
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    startWaveform();
    try {
      const pcm = await recordVoiceSample(ctrl.signal);
      stopWaveform();
      setRecording(false);
      setQualityMsg('Verifying your voice sample…');
      const res = await api('voice/enroll/sample/', 'POST', { pcm });
      setSampleCount(res.samples);
      setPhrase(res.phrase || '');
      if (res.ready_to_complete) {
        setQualityMsg('Finalizing encrypted voice profile…');
        const done = await api('voice/enroll/complete/', 'POST', {});
        setStep('done');
        onComplete?.(done);
      } else {
        setQualityMsg(`Sample ${res.samples} of ${requiredSamples} accepted. Record the next sentence.`);
      }
    } catch (e) {
      stopWaveform();
      setRecording(false);
      setQualityMsg('');
      if (e?.name !== 'AbortError') {
        setError(e.message || 'Please repeat the sentence clearly.');
      }
    } finally {
      setBusy(false);
    }
  };

  const pct = Math.round((sampleCount / Math.max(1, requiredSamples)) * 100);

  return (
    <div
      className="fixed inset-0 z-[1100] bg-black/75 backdrop-blur-md flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="voice-enroll-title"
    >
      <div className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-3xl bg-[#101018] border border-white/15 shadow-2xl p-6 space-y-4 text-[#F4F4F8]">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-full bg-gradient-to-br from-[#42D9FF] via-[#7C3AED] to-[#EE6AFF] flex items-center justify-center">
              <AudioLines className="w-5 h-5 text-white" />
            </div>
            <div>
              <h2 id="voice-enroll-title" className="text-base font-bold">Voice ID Enrollment</h2>
              <p className="text-[11px] text-[#9393A8]">Encrypted speaker profile · 5 samples</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-2 rounded-xl hover:bg-white/10 text-[#9393A8] hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/35 text-xs text-rose-200">{error}</div>
        )}

        {step === 'consent' && (
          <div className="space-y-4 text-xs text-[#C8C8D8]">
            <div className="p-3.5 rounded-2xl bg-[#171722] border border-white/10 space-y-1.5 leading-relaxed">
              <div className="font-semibold text-[#F4F4F8] inline-flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-400" /> Biometric Privacy Notice
              </div>
              <p>
                Five short voice samples are processed on the server to extract an encrypted speaker embedding vector.
                Raw audio recordings are discarded immediately after processing. You can delete your voice profile at any time.
              </p>
            </div>
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
                className="mt-0.5 accent-[#7C3AED]"
              />
              <span>I consent to microphone access and encrypted storage of my voice embedding for Voice ID.</span>
            </label>
            <button
              type="button"
              disabled={busy || !consent}
              onClick={handleStartEnrollment}
              className="w-full py-3 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] disabled:opacity-45 text-white font-semibold text-sm transition"
            >
              {busy ? 'Preparing…' : 'Begin 5-Sample Enrollment'}
            </button>
          </div>
        )}

        {step === 'enrolling' && (
          <div className="space-y-4 text-center">
            <div className="space-y-1">
              <div className="text-[11px] uppercase tracking-wider text-[#42D9FF] font-semibold">
                Sample {Math.min(requiredSamples, sampleCount + 1)} of {requiredSamples}
              </div>
              <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-[#42D9FF] to-[#9D5CFF] transition-all duration-300"
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>

            <blockquote className="p-4 rounded-2xl bg-[#171722] border border-[#9D5CFF]/35 text-sm font-medium text-[#F4F4F8]">
              &ldquo;{phrase}&rdquo;
            </blockquote>

            <canvas ref={canvasRef} width={360} height={54} className="w-full h-14 rounded-xl bg-[#090910] border border-white/10" />

            {qualityMsg && <p className="text-xs text-[#B5B5C9]">{qualityMsg}</p>}

            <div className="flex gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={handleRecordSample}
                className={`flex-1 py-3 rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-2 transition ${
                  recording
                    ? 'bg-rose-600 text-white'
                    : 'bg-[#7C3AED] hover:bg-[#6D28D9] text-white'
                }`}
              >
                <Mic className={`w-4 h-4 ${recording ? 'animate-pulse' : ''}`} />
                {recording ? 'Recording (6s)…' : 'Record Sample'}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={handleStartEnrollment}
                className="px-3.5 py-3 rounded-xl border border-white/15 hover:bg-white/10 text-[#C8C8D8]"
                title="Restart enrollment"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {step === 'done' && (
          <div className="py-4 text-center space-y-3">
            <CheckCircle2 className="w-12 h-12 text-emerald-400 mx-auto" />
            <h3 className="text-lg font-bold">Voice ID Registered</h3>
            <p className="text-xs text-[#B5B5C9]">
              Your encrypted speaker profile is active for Voice ID login and owner-only voice commands.
            </p>
            <button
              type="button"
              onClick={onClose}
              className="w-full py-2.5 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-sm font-semibold"
            >
              Done
            </button>
          </div>
        )}

        {step === 'unavailable' && (
          <div className="py-3 text-center space-y-3 text-xs text-[#B5B5C9]">
            <p>Voice verification unavailable because the server speaker model is not installed yet.</p>
            <button
              type="button"
              onClick={onClose}
              className="w-full py-2.5 rounded-xl border border-white/15 hover:bg-white/10 text-white font-semibold"
            >
              Close
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
