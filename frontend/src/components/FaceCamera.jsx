import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Loader2,
  RefreshCw,
  ScanFace,
  ShieldCheck,
  X,
} from 'lucide-react';
import { rootHttp } from '../services/api';

const MEDIAPIPE_WASM_PATH = '/mediapipe/wasm';
const MEDIAPIPE_FACE_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

const ENROLL_STEPS = [
  { id: 'front', label: 'Look straight at the camera', check: (p) => Math.abs(p.yaw) < 12 && Math.abs(p.pitch) < 14 },
  { id: 'left', label: 'Turn your head slightly left', check: (p) => p.yaw <= -7 || p.yaw >= 7 },
  { id: 'right', label: 'Turn your head slightly right', check: (p) => Math.abs(p.yaw) >= 7 },
  { id: 'blink', label: 'Hold steady or blink naturally', check: () => true },
];

function extractPoseFromMatrix(matrixData) {
  if (!matrixData || matrixData.length < 16) return { yaw: 0, pitch: 0, roll: 0 };
  const m00 = matrixData[0];
  const m10 = matrixData[4];
  const m20 = matrixData[8];
  const m21 = matrixData[9];
  const m22 = matrixData[10];
  const sy = Math.sqrt(m00 * m00 + m10 * m10);
  const pitch = (Math.atan2(m21, m22) * 180) / Math.PI;
  const yaw = (Math.atan2(-m20, sy) * 180) / Math.PI;
  const roll = (Math.atan2(m10, m00) * 180) / Math.PI;
  return { yaw, pitch, roll };
}

export default function FaceCamera({
  mode = 'login', // 'enroll' | 'login'
  onCapture,
  onClose,
  busy = false,
  consentChecked = true,
  externalError = '',
  successState = false,
}) {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const landmarkerRef = useRef(null);
  const rafRef = useRef(null);
  const challengeRef = useRef('');
  const submittingRef = useRef(false);
  const cooldownUntilRef = useRef(0);
  const attemptsRef = useRef(0);
  const burstFramesRef = useRef([]);
  const lastCaptureTsRef = useRef(0);
  const enrollSamplesRef = useRef([]);
  const stepStartTsRef = useRef(0);
  const livenessStatsRef = useRef({
    blinkDetected: false,
    minYaw: 0,
    maxYaw: 0,
    lastNose: null,
    landmarkMotion: 0,
  });

  const [camReady, setCamReady] = useState(false);
  const [camError, setCamError] = useState('');
  const [engineBadge, setEngineBadge] = useState('MediaPipe + ArcFace');
  const [stage, setStage] = useState('initializing'); // initializing | aligning | capturing | verifying | verified | paused
  const [statusText, setStatusText] = useState('Initializing Apple Face ID scanner…');
  const [progressPct, setProgressPct] = useState(0);
  const [enrollStepIdx, setEnrollStepIdx] = useState(0);
  const [faceTracking, setFaceTracking] = useState({ detected: false, count: 0, x: 50, y: 50, size: 0 });
  const [usingFallbackDetector, setUsingFallbackDetector] = useState(false);

  const stopCamera = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }, []);

  const fetchChallenge = useCallback(async () => {
    try {
      const { data } = await rootHttp.post('/api/auth/face/challenge/', { op: mode });
      challengeRef.current = data?.challenge || '';
      if (data?.engine) {
        setEngineBadge(
          `MediaPipe + ${data.engine === 'insightface' ? 'InsightFace ArcFace' : `DeepFace ${data.model_name || ''}`}`
        );
      }
    } catch {
      challengeRef.current = '';
    }
  }, [mode]);

  const grabFrameDataUrl = useCallback(() => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || video.videoWidth === 0) return null;
    const targetW = Math.min(640, video.videoWidth);
    const scale = targetW / video.videoWidth;
    canvas.width = targetW;
    canvas.height = Math.round(video.videoHeight * scale);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.85);
  }, []);

  const submitCapturedBurst = useCallback(
    async (frames) => {
      if (submittingRef.current || !frames.length) return;
      submittingRef.current = true;
      setStage('verifying');
      setProgressPct(92);
      setStatusText(mode === 'enroll' ? 'Encrypting multi-angle facial profile…' : 'Verifying encrypted ArcFace identity…');

      const ls = livenessStatsRef.current;
      const payload = {
        frames,
        image: frames[0],
        challenge: challengeRef.current,
        client_liveness: {
          blink_detected: ls.blinkDetected,
          pose_delta: Math.round(Math.abs(ls.maxYaw - ls.minYaw) * 100) / 100,
          landmark_motion: Math.round(ls.landmarkMotion * 10000) / 10000,
        },
      };

      try {
        const ok = await onCapture(payload);
        if (ok) {
          setStage('verified');
          setProgressPct(100);
          setStatusText(mode === 'enroll' ? 'Face ID enrolled!' : 'Face ID verified — unlocking workspace…');
          stopCamera();
          return;
        }
      } catch {
        // parent sets externalError; handle retry cooldown below
      }

      // Reset for automatic retry after cooldown
      submittingRef.current = false;
      burstFramesRef.current = [];
      enrollSamplesRef.current = [];
      setEnrollStepIdx(0);
      attemptsRef.current += 1;
      if (attemptsRef.current >= 5 && mode === 'login') {
        setStage('paused');
        setProgressPct(0);
        setStatusText('Automatic attempts paused. Tap Retry Scan or sign in with password/passkey.');
        return;
      }
      cooldownUntilRef.current = Date.now() + 2200;
      setStage('aligning');
      setProgressPct(15);
      setStatusText('Retrying scan — look directly at the camera…');
      await fetchChallenge();
    },
    [fetchChallenge, mode, onCapture, stopCamera]
  );

  const startCamera = useCallback(async () => {
    stopCamera();
    setCamError('');
    setCamReady(false);
    setStage('initializing');
    setProgressPct(0);
    attemptsRef.current = 0;
    submittingRef.current = false;
    burstFramesRef.current = [];
    enrollSamplesRef.current = [];
    setEnrollStepIdx(0);
    livenessStatsRef.current = { blinkDetected: false, minYaw: 0, maxYaw: 0, lastNose: null, landmarkMotion: 0 };

    if (!navigator.mediaDevices?.getUserMedia) {
      setCamError('Camera access is not supported in this browser.');
      return;
    }

    await fetchChallenge();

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

      // Initialize browser-side MediaPipe FaceLandmarker (WASM + WebGL/CPU)
      if (!landmarkerRef.current) {
        try {
          const { FilesetResolver, FaceLandmarker } = await import('@mediapipe/tasks-vision');
          const vision = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_PATH);
          try {
            landmarkerRef.current = await FaceLandmarker.createFromOptions(vision, {
              baseOptions: { modelAssetPath: MEDIAPIPE_FACE_MODEL_URL, delegate: 'GPU' },
              outputFaceBlendshapes: true,
              outputFacialTransformationMatrixes: true,
              runningMode: 'VIDEO',
              numFaces: 3,
            });
          } catch {
            landmarkerRef.current = await FaceLandmarker.createFromOptions(vision, {
              baseOptions: { modelAssetPath: MEDIAPIPE_FACE_MODEL_URL, delegate: 'CPU' },
              outputFaceBlendshapes: true,
              outputFacialTransformationMatrixes: true,
              runningMode: 'VIDEO',
              numFaces: 3,
            });
          }
          setUsingFallbackDetector(false);
        } catch {
          setUsingFallbackDetector(true);
        }
      }

      stepStartTsRef.current = Date.now();
      setCamReady(true);
      setStage('aligning');
      setStatusText(
        mode === 'enroll' && !consentChecked
          ? 'Check the consent box to begin automatic enrollment'
          : 'Position your face inside the circle'
      );
    } catch (err) {
      if (err?.name === 'NotAllowedError') {
        setCamError('Camera permission denied. Allow camera access in your browser bar and tap Retry.');
      } else if (err?.name === 'NotFoundError') {
        setCamError('No webcam found on this device.');
      } else {
        setCamError(err?.message || 'Unable to access camera.');
      }
    }
  }, [consentChecked, fetchChallenge, mode, stopCamera]);

  useEffect(() => {
    startCamera();
    return () => stopCamera();
  }, [startCamera, stopCamera]);

  useEffect(() => {
    if (successState) {
      setStage('verified');
      setProgressPct(100);
      stopCamera();
    }
  }, [successState, stopCamera]);

  // Real-time MediaPipe 30-60 FPS loop for face mesh, head pose, blink liveness & hands-free capture
  useEffect(() => {
    if (!camReady || usingFallbackDetector || stage === 'verified' || stage === 'paused') return;
    let alive = true;
    let lastVideoTime = -1;

    const tick = () => {
      if (!alive) return;
      const video = videoRef.current;
      const lm = landmarkerRef.current;
      if (video && lm && video.readyState >= 2 && video.currentTime !== lastVideoTime) {
        lastVideoTime = video.currentTime;
        const now = performance.now();
        let res;
        try {
          res = lm.detectForVideo(video, now);
        } catch {
          res = null;
        }

        const faces = res?.faceLandmarks || [];
        if (faces.length === 0) {
          setFaceTracking({ detected: false, count: 0, x: 50, y: 50, size: 0 });
          if (!submittingRef.current) {
            setStage('aligning');
            setStatusText('Look into the circle — detecting face…');
            setProgressPct(8);
            burstFramesRef.current = [];
          }
        } else if (faces.length > 1) {
          setFaceTracking({ detected: false, count: faces.length, x: 50, y: 50, size: 0 });
          burstFramesRef.current = [];
          if (!submittingRef.current) {
            setStage('aligning');
            setStatusText('Multiple faces detected. Keep only 1 face in frame.');
            setProgressPct(0);
          }
        } else {
          const pts = faces[0];
          let minX = 1, maxX = 0, minY = 1, maxY = 0;
          for (const p of pts) {
            if (p.x < minX) minX = p.x;
            if (p.x > maxX) maxX = p.x;
            if (p.y < minY) minY = p.y;
            if (p.y > maxY) maxY = p.y;
          }
          const cx = ((minX + maxX) / 2) * 100;
          const cy = ((minY + maxY) / 2) * 100;
          const widthRatio = maxX - minX;

          const matrix = res?.facialTransformationMatrixes?.[0]?.data;
          const pose = extractPoseFromMatrix(matrix);
          const blend = res?.faceBlendshapes?.[0]?.categories || [];
          const leftBlink = blend.find((b) => b.categoryName === 'eyeBlinkLeft')?.score || 0;
          const rightBlink = blend.find((b) => b.categoryName === 'eyeBlinkRight')?.score || 0;
          const nose = pts[1];

          const ls = livenessStatsRef.current;
          if (leftBlink > 0.36 || rightBlink > 0.36) ls.blinkDetected = true;
          ls.minYaw = Math.min(ls.minYaw, pose.yaw);
          ls.maxYaw = Math.max(ls.maxYaw, pose.yaw);
          if (ls.lastNose && nose) {
            const d = Math.hypot(nose.x - ls.lastNose.x, nose.y - ls.lastNose.y);
            ls.landmarkMotion = Math.max(ls.landmarkMotion, d);
          }
          ls.lastNose = nose ? { x: nose.x, y: nose.y } : null;

          // Mirror X coordinate to match selfie video CSS transform scaleX(-1)
          setFaceTracking({ detected: true, count: 1, x: 100 - cx, y: cy, size: widthRatio * 100 });

          const centered = cx > 24 && cx < 76 && cy > 22 && cy < 78 && widthRatio >= 0.17 && widthRatio <= 0.78;
          const canCapture =
            !submittingRef.current &&
            !busy &&
            Date.now() >= cooldownUntilRef.current &&
            (mode === 'login' || consentChecked);

          if (!centered) {
            setStage('aligning');
            setStatusText(widthRatio < 0.17 ? 'Move slightly closer to camera' : 'Center your face inside the circle');
            setProgressPct(18);
          } else if (canCapture) {
            const tNow = Date.now();
            if (mode === 'login') {
              const frontal = Math.abs(pose.yaw) <= 22 && Math.abs(pose.pitch) <= 22;
              if (!frontal) {
                setStage('aligning');
                setStatusText('Face the camera directly');
                setProgressPct(25);
              } else {
                setStage('capturing');
                if (tNow - lastCaptureTsRef.current >= 150) {
                  const frame = grabFrameDataUrl();
                  if (frame) {
                    lastCaptureTsRef.current = tNow;
                    burstFramesRef.current.push(frame);
                    const count = burstFramesRef.current.length;
                    setProgressPct(Math.min(85, 25 + count * 20));
                    setStatusText(
                      count < 3 ? 'Scanning Face ID · Keep steady…' : 'Completing liveness & ArcFace check…'
                    );
                    if (count >= 3) {
                      submitCapturedBurst([...burstFramesRef.current]);
                    }
                  }
                }
              }
            } else {
              // Multi-angle automatic enrollment
              const step = ENROLL_STEPS[enrollStepIdx] || ENROLL_STEPS[0];
              const elapsed = tNow - stepStartTsRef.current;
              const angleMatched = step.check(pose) || elapsed > 2400;
              setStage('capturing');
              setStatusText(`Step ${enrollStepIdx + 1}/4: ${step.label}`);
              if (angleMatched && tNow - lastCaptureTsRef.current >= 450) {
                const frame = grabFrameDataUrl();
                if (frame) {
                  lastCaptureTsRef.current = tNow;
                  enrollSamplesRef.current.push(frame);
                  const nextIdx = enrollStepIdx + 1;
                  setProgressPct(Math.min(88, Math.round((nextIdx / ENROLL_STEPS.length) * 85)));
                  if (nextIdx >= ENROLL_STEPS.length) {
                    submitCapturedBurst([...enrollSamplesRef.current]);
                  } else {
                    setEnrollStepIdx(nextIdx);
                    stepStartTsRef.current = tNow;
                  }
                }
              }
            }
          }
        }
      }
      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      alive = false;
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [
    busy,
    camReady,
    consentChecked,
    enrollStepIdx,
    grabFrameDataUrl,
    mode,
    stage,
    submitCapturedBurst,
    usingFallbackDetector,
  ]);

  // Fallback OpenCV polling if browser MediaPipe WASM cannot load
  useEffect(() => {
    if (!camReady || !usingFallbackDetector || stage === 'verified' || stage === 'paused') return;
    let alive = true;
    const timer = setInterval(async () => {
      if (!alive || submittingRef.current || busy || Date.now() < cooldownUntilRef.current) return;
      if (mode === 'enroll' && !consentChecked) return;
      const frame = grabFrameDataUrl();
      if (!frame) return;
      try {
        const { data } = await rootHttp.post('/api/auth/face/detect/', { image: frame });
        if (!alive) return;
        if (data?.detected) {
          setFaceTracking({ detected: true, count: 1, x: 50, y: 50, size: 42 });
          burstFramesRef.current.push(frame);
          const need = mode === 'enroll' ? 3 : 3;
          setProgressPct(Math.min(85, Math.round((burstFramesRef.current.length / need) * 80)));
          setStatusText(`Capturing frame ${burstFramesRef.current.length}/${need}…`);
          if (burstFramesRef.current.length >= need) {
            submitCapturedBurst([...burstFramesRef.current]);
          }
        } else {
          burstFramesRef.current = [];
          setStatusText(data?.message || 'Look into the camera…');
        }
      } catch {
        // ignore transient detect error
      }
    }, 550);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [busy, camReady, consentChecked, grabFrameDataUrl, mode, stage, submitCapturedBurst, usingFallbackDetector]);

  const totalTicks = 40;
  const filledTicks = Math.round((progressPct / 100) * totalTicks);
  const ringColor =
    stage === 'verified'
      ? '#10B981'
      : faceTracking.count > 1 || camError
      ? '#F43F5E'
      : faceTracking.detected
      ? '#22D3EE'
      : '#8B5CF6';

  return (
    <div className="rounded-3xl bg-[#11131d] border border-violet-500/30 p-5 space-y-4 shadow-2xl">
      <div className="flex items-center justify-between text-xs">
        <span className="font-semibold text-white inline-flex items-center gap-1.5">
          <ScanFace className="w-4 h-4 text-cyan-400" />
          {mode === 'enroll' ? 'Automatic Multi-Angle Face Setup' : 'Hands-Free Face ID'}
        </span>
        <div className="flex items-center gap-2">
          <span className="px-2 py-0.5 rounded-full text-[10px] bg-violet-500/15 text-violet-300 border border-violet-500/25">
            {engineBadge}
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
      </div>

      {/* Apple Face ID Circular Scanner */}
      <div className="flex flex-col items-center justify-center py-2">
        <div className="relative w-64 h-64 sm:w-72 sm:h-72 flex items-center justify-center">
          {/* Animated Radial Ticks Ring */}
          <svg viewBox="0 0 240 240" className="absolute inset-0 w-full h-full pointer-events-none">
            {Array.from({ length: totalTicks }).map((_, idx) => {
              const angle = (idx / totalTicks) * 360 - 90;
              const active = idx < filledTicks;
              return (
                <line
                  key={idx}
                  x1="120"
                  y1="8"
                  x2="120"
                  y2={active ? '20' : '16'}
                  stroke={active ? ringColor : 'rgba(148,163,184,0.22)'}
                  strokeWidth={active ? '3' : '2'}
                  strokeLinecap="round"
                  transform={`rotate(${angle} 120 120)`}
                />
              );
            })}
          </svg>

          {/* Circular Video Viewport */}
          <div className="relative w-52 h-52 sm:w-56 sm:h-56 rounded-full overflow-hidden bg-[#08090d] border border-white/10 shadow-[0_0_40px_rgba(139,92,246,0.2)] flex items-center justify-center">
            {camError ? (
              <div className="p-5 text-center space-y-3">
                <AlertTriangle className="w-8 h-8 text-rose-400 mx-auto" />
                <p className="text-[11px] text-rose-300 leading-snug">{camError}</p>
                <button
                  type="button"
                  onClick={startCamera}
                  className="px-3 py-1.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs inline-flex items-center gap-1.5"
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
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[#08090d]/90 text-xs text-slate-300">
                    <Loader2 className="w-6 h-6 animate-spin text-cyan-400" />
                    <span>Starting camera…</span>
                  </div>
                )}

                {/* Real-Time Face Centering Reticle */}
                {camReady && faceTracking.detected && stage !== 'verified' && (
                  <motion.div
                    animate={{
                      left: `${faceTracking.x}%`,
                      top: `${faceTracking.y}%`,
                    }}
                    transition={{ type: 'spring', stiffness: 280, damping: 24 }}
                    className="absolute -translate-x-1/2 -translate-y-1/2 w-24 h-28 rounded-2xl border-2 border-cyan-400/80 shadow-[0_0_18px_rgba(34,211,238,0.4)] pointer-events-none"
                  />
                )}

                {/* Scanning Beam */}
                {camReady && stage === 'capturing' && (
                  <motion.div
                    animate={{ y: [-90, 90, -90] }}
                    transition={{ duration: 1.6, repeat: Infinity, ease: 'easeInOut' }}
                    className="absolute inset-x-4 h-0.5 bg-gradient-to-r from-transparent via-cyan-400 to-transparent shadow-[0_0_12px_#22D3EE] pointer-events-none"
                  />
                )}

                {/* Verified Checkmark Overlay */}
                {stage === 'verified' && (
                  <motion.div
                    initial={{ scale: 0.7, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    className="absolute inset-0 bg-emerald-950/80 backdrop-blur-sm flex flex-col items-center justify-center gap-2 text-emerald-300"
                  >
                    <CheckCircle2 className="w-14 h-14 text-emerald-400" />
                    <span className="text-xs font-semibold">Face ID Verified</span>
                  </motion.div>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      <canvas ref={canvasRef} className="hidden" />

      {/* Live Status Indicator */}
      <div className="text-center space-y-2">
        <div
          className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-medium border ${
            stage === 'verified'
              ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
              : faceTracking.count > 1 || stage === 'paused'
              ? 'bg-rose-500/15 border-rose-500/40 text-rose-300'
              : faceTracking.detected
              ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-200'
              : 'bg-[#171922] border-[#252833] text-slate-300'
          }`}
        >
          {stage === 'verifying' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          {stage === 'verified' && <ShieldCheck className="w-3.5 h-3.5" />}
          <span>{statusText}</span>
        </div>

        {externalError && stage !== 'verified' && (
          <p className="text-[11px] text-rose-300">{externalError}</p>
        )}

        {stage === 'paused' && (
          <div>
            <button
              type="button"
              onClick={startCamera}
              className="px-4 py-1.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-medium inline-flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Retry Face Scan
            </button>
          </div>
        )}

        <p className="text-[11px] text-slate-500">
          Hands-free liveness & anti-spoofing active · No capture button needed.
        </p>
      </div>
    </div>
  );
}
