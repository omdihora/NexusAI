import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, CheckCircle2, Loader2, RefreshCw, ScanFace, X } from 'lucide-react';
import { rootHttp } from '../services/api';

export default function FaceCamera({
  mode = 'login', // 'enroll' | 'login'
  onCapture,
  onClose,
  busy = false,
  consentChecked = true,
}) {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const detectingRef = useRef(false);

  const [camReady, setCamReady] = useState(false);
  const [camError, setCamError] = useState('');
  const [detectInfo, setDetectInfo] = useState({ detected: false, box: null, message: 'Align your face in the frame…' });

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }, []);

  const startCamera = useCallback(async () => {
    stopCamera();
    setCamError('');
    setCamReady(false);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCamError('Camera access is not supported in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCamReady(true);
    } catch (err) {
      if (err?.name === 'NotAllowedError') {
        setCamError('Camera permission denied. Allow camera access in your browser bar and retry.');
      } else if (err?.name === 'NotFoundError') {
        setCamError('No webcam found on this device.');
      } else {
        setCamError(err?.message || 'Unable to access camera.');
      }
    }
  }, [stopCamera]);

  useEffect(() => {
    startCamera();
    return () => stopCamera();
  }, [startCamera, stopCamera]);

  const grabFrameDataUrl = useCallback(() => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || video.videoWidth === 0) return null;
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.85);
  }, []);

  // Poll OpenCV backend face detector every 1200ms while camera is live
  useEffect(() => {
    if (!camReady) return;
    let alive = true;
    const timer = setInterval(async () => {
      if (!alive || detectingRef.current || busy) return;
      const frame = grabFrameDataUrl();
      if (!frame) return;
      detectingRef.current = true;
      try {
        const { data } = await rootHttp.post('/api/auth/face/detect/', { image: frame });
        if (alive) setDetectInfo(data);
      } catch {
        // ignore transient frame error
      } finally {
        detectingRef.current = false;
      }
    }, 1200);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [camReady, busy, grabFrameDataUrl]);

  const handleCaptureClick = async () => {
    const frame = grabFrameDataUrl();
    if (!frame) return;
    await onCapture(frame);
  };

  const boxStyle = (() => {
    const b = detectInfo.box;
    if (!b || !b.img_w || !b.img_h) return null;
    // Mirror horizontally to match scaleX(-1) selfie preview
    const rightPct = ((b.x + b.w) / b.img_w) * 100;
    const leftPct = 100 - rightPct;
    return {
      left: `${leftPct}%`,
      top: `${(b.y / b.img_h) * 100}%`,
      width: `${(b.w / b.img_w) * 100}%`,
      height: `${(b.h / b.img_h) * 100}%`,
    };
  })();

  return (
    <div className="rounded-2xl bg-[#141621] border border-violet-500/35 p-4 space-y-3">
      <div className="flex items-center justify-between text-xs">
        <span className="font-semibold text-white inline-flex items-center gap-1.5">
          <Camera className="w-4 h-4 text-cyan-400" />
          {mode === 'enroll' ? 'Live Camera Face Enrollment' : 'Live Camera Face Verification'}
        </span>
        {onClose && (
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="p-1 rounded-lg text-slate-400 hover:text-white hover:bg-white/10"
            aria-label="Close camera"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      <div className="relative aspect-[4/3] w-full rounded-xl overflow-hidden bg-[#08090d] border border-[#252833] flex items-center justify-center">
        {camError ? (
          <div className="p-4 text-center space-y-3">
            <p className="text-xs text-rose-300">{camError}</p>
            <button
              type="button"
              onClick={startCamera}
              className="px-3 py-1.5 rounded-lg bg-violet-600 text-white text-xs inline-flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Retry Camera
            </button>
          </div>
        ) : (
          <>
            <video
              ref={videoRef}
              playsInline
              muted
              className="w-full h-full object-cover"
              style={{ transform: 'scaleX(-1)' }}
            />
            {!camReady && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#08090d]/85 text-xs text-slate-300">
                <Loader2 className="w-6 h-6 animate-spin text-violet-400" />
                Opening camera…
              </div>
            )}
            {boxStyle && (
              <div
                className="absolute border-2 border-emerald-400 rounded-xl shadow-[0_0_16px_rgba(52,211,153,0.45)] pointer-events-none transition-all duration-150"
                style={boxStyle}
              />
            )}
            <div className="absolute bottom-2 inset-x-2 flex justify-center pointer-events-none">
              <span
                className={`px-3 py-1 rounded-full text-[11px] font-medium backdrop-blur-md border ${
                  detectInfo.detected
                    ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                    : 'bg-black/60 border-white/15 text-slate-300'
                }`}
              >
                {detectInfo.detected ? '✓ Face detected — ready' : detectInfo.message}
              </span>
            </div>
          </>
        )}
      </div>

      <canvas ref={canvasRef} className="hidden" />

      <button
        type="button"
        disabled={!camReady || busy || (mode === 'enroll' && !consentChecked)}
        onClick={handleCaptureClick}
        className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-violet-600 to-cyan-600 hover:from-violet-500 hover:to-cyan-500 text-white text-sm font-semibold flex items-center justify-center gap-2 shadow-lg shadow-violet-600/20 disabled:opacity-50 transition"
      >
        {busy ? (
          <>
            <Loader2 className="w-4 h-4 animate-spin" />
            {mode === 'enroll' ? 'Encrypting & saving template…' : 'Verifying face…'}
          </>
        ) : mode === 'enroll' ? (
          <>
            <CheckCircle2 className="w-4 h-4" /> Capture & Save My Face
          </>
        ) : (
          <>
            <ScanFace className="w-4 h-4" /> Verify Face & Sign In
          </>
        )}
      </button>
    </div>
  );
}
