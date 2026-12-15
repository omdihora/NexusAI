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
const MEDIAPIPE_LOCAL_MODEL_URL = '/mediapipe/models/face_landmarker.task';
const MEDIAPIPE_CDN_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

let _landmarkerSingleton = null;
let _landmarkerLoadPromise = null;

export function preloadFaceLandmarker() {
  if (_landmarkerSingleton) return Promise.resolve(_landmarkerSingleton);
  if (_landmarkerLoadPromise) return _landmarkerLoadPromise;

  _landmarkerLoadPromise = (async () => {
    const { FilesetResolver, FaceLandmarker } = await import('@mediapipe/tasks-vision');
    const vision = await FilesetResolver.forVisionTasks(MEDIAPIPE_WASM_PATH);

    const createWithModel = async (modelAssetPath, delegate) =>
      FaceLandmarker.createFromOptions(vision, {
        baseOptions: { modelAssetPath, delegate },
        outputFaceBlendshapes: true,
        outputFacialTransformationMatrixes: true,
        runningMode: 'VIDEO',
        numFaces: 2,
      });

    try {
      _landmarkerSingleton = await createWithModel(MEDIAPIPE_LOCAL_MODEL_URL, 'CPU');
      return _landmarkerSingleton;
    } catch {
      try {
        _landmarkerSingleton = await createWithModel(MEDIAPIPE_CDN_MODEL_URL, 'CPU');
        return _landmarkerSingleton;
      } catch (err) {
        _landmarkerLoadPromise = null;
        throw err;
      }
    }
  })();

  return _landmarkerLoadPromise;
}

const ENROLL_STEPS = [
  { id: 'front', label: 'Look straight at the camera', check: (p) => Math.abs(p.yaw) < 12 && Math.abs(p.pitch) < 14 },
  { id: 'left', label: 'Turn your head slightly left', check: (p) => Math.abs(p.yaw) >= 6 },
  { id: 'right', label: 'Turn your head slightly right', check: (p) => Math.abs(p.yaw) >= 6 },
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
  const challengePromiseRef = useRef(null);
  const submittingRef = useRef(false);
  const cooldownUntilRef = useRef(0);
  const attemptsRef = useRef(0);
  const burstFramesRef = useRef([]);
  const lastCaptureTsRef = useRef(0);
  const enrollSamplesRef = useRef([]);
  const enrollStepIdxRef = useRef(0);
  const stepStartTsRef = useRef(0);
  const onCaptureRef = useRef(onCapture);
  const consentCheckedRef = useRef(consentChecked);
  const busyRef = useRef(busy);
  onCaptureRef.current = onCapture;
  consentCheckedRef.current = consentChecked;
  busyRef.current = busy;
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
  const stageRef = useRef('initializing');
  const updateStage = useCallback((next) => {
    stageRef.current = next;
    setStage(next);
  }, []);
  const perfRef = useRef({ cameraInitMs: 0, detectSumMs: 0, detectCount: 0, lastPrepMs: 0 });
  const coldStartTimerRef = useRef(null);
  const [statusText, setStatusText] = useState('Starting Face ID…');
  const [progressPct, setProgressPct] = useState(0);
  const [enrollStepIdx, setEnrollStepIdx] = useState(0);
  const [faceTracking, setFaceTracking] = useState({ detected: false, count: 0, x: 50, y: 50, size: 0 });
  const [usingFallbackDetector, setUsingFallbackDetector] = useState(false);

  const stopCamera = useCallback(() => {
    if (coldStartTimerRef.current) {
      clearTimeout(coldStartTimerRef.current);
      coldStartTimerRef.current = null;
    }
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  }, []);

  const fetchChallenge = useCallback(() => {
    const p = rootHttp
      .post('/api/auth/face/challenge/', { op: mode })
      .then(({ data }) => {
        challengeRef.current = data?.challenge || '';
        if (data?.engine) {
          setEngineBadge(
            `MediaPipe + ${data.engine === 'insightface' ? 'InsightFace ArcFace' : `DeepFace ${data.model_name || ''}`}`
          );
        }
        return challengeRef.current;
      })
      .catch(() => {
        challengeRef.current = '';
        return '';
      });
    challengePromiseRef.current = p;
    return p;
  }, [mode]);

  const grabFrameDataUrl = useCallback((bbox = null) => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || video.videoWidth === 0) return null;
    const t0 = performance.now();
    const vw = video.videoWidth;
    const vh = video.videoHeight;

    if (bbox && bbox.maxX > bbox.minX && bbox.maxY > bbox.minY) {
      // Crop detected face with +55% context margin so liveness/anti-spoofing sees boundary & natural lighting
      const bw = (bbox.maxX - bbox.minX) * vw;
      const bh = (bbox.maxY - bbox.minY) * vh;
      const cx = ((bbox.minX + bbox.maxX) / 2) * vw;
      const cy = ((bbox.minY + bbox.maxY) / 2) * vh;
      const side = Math.min(Math.max(bw, bh) * 1.9, Math.max(vw, vh));
      const sx = Math.max(0, Math.round(cx - side / 2));
      const sy = Math.max(0, Math.round(cy - side / 2));
      const sw = Math.min(vw - sx, Math.round(side));
      const sh = Math.min(vh - sy, Math.round(side));
      canvas.width = 320;
      canvas.height = Math.max(240, Math.round((sh / Math.max(1, sw)) * 320));
      const ctx = canvas.getContext('2d');
      ctx.drawImage(video, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
    } else {
      const targetW = Math.min(480, vw);
      const scale = targetW / vw;
      canvas.width = targetW;
      canvas.height = Math.round(vh * scale);
      const ctx = canvas.getContext('2d');
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    }
    const url = canvas.toDataURL('image/jpeg', 0.82);
    perfRef.current.lastPrepMs = performance.now() - t0;
    return url;
  }, []);

  const submitCapturedBurst = useCallback(
    async (frames) => {
      if (submittingRef.current || !frames.length) return;
      submittingRef.current = true;
      updateStage('verifying');
      setProgressPct(92);
      setStatusText(mode === 'enroll' ? 'Saving Face ID profile…' : 'Verifying Face ID…');

      if (coldStartTimerRef.current) clearTimeout(coldStartTimerRef.current);
      coldStartTimerRef.current = setTimeout(() => {
        if (submittingRef.current && stageRef.current === 'verifying') {
          setStatusText('Waking backend server (Render cold start) — please hold…');
        }
      }, 3200);

      if (!challengeRef.current && challengePromiseRef.current) {
        try {
          await challengePromiseRef.current;
        } catch {
          // fallback
        }
      }

      const ls = livenessStatsRef.current;
      const p = perfRef.current;
      const avgDetectMs = p.detectCount > 0 ? p.detectSumMs / p.detectCount : 0;
      const payload = {
        frames,
        image: frames[0],
        challenge: challengeRef.current,
        client_liveness: {
          blink_detected: ls.blinkDetected,
          pose_delta: Math.round(Math.abs(ls.maxYaw - ls.minYaw) * 100) / 100,
          landmark_motion: Math.round(ls.landmarkMotion * 10000) / 10000,
        },
        perf: {
          camera_init_ms: Math.round(p.cameraInitMs * 10) / 10,
          face_detect_ms: Math.round(avgDetectMs * 10) / 10,
          frame_prep_ms: Math.round(p.lastPrepMs * 10) / 10,
        },
      };

      try {
        const ok = await onCaptureRef.current(payload);
        if (coldStartTimerRef.current) {
          clearTimeout(coldStartTimerRef.current);
          coldStartTimerRef.current = null;
        }
        if (ok) {
          updateStage('verified');
          setProgressPct(100);
          setStatusText(mode === 'enroll' ? 'Face ID enrolled!' : 'Face ID verified!');
          stopCamera();
          return;
        }
      } catch {
        if (coldStartTimerRef.current) {
          clearTimeout(coldStartTimerRef.current);
          coldStartTimerRef.current = null;
        }
      }

      challengeRef.current = '';
      burstFramesRef.current = [];
      enrollSamplesRef.current = [];
      enrollStepIdxRef.current = 0;
      setEnrollStepIdx(0);
      attemptsRef.current += 1;
      if (attemptsRef.current >= 5 && mode === 'login') {
        submittingRef.current = false;
        updateStage('paused');
        setProgressPct(0);
        setStatusText('Automatic attempts paused. Tap Retry Scan or sign in with password/passkey.');
        return;
      }
      await fetchChallenge();
      submittingRef.current = false;
      cooldownUntilRef.current = Date.now() + 900;
      updateStage('aligning');
      setProgressPct(20);
      setStatusText('Retrying scan — look at camera…');
    },
    [fetchChallenge, mode, stopCamera, updateStage]
  );

  const startCamera = useCallback(async () => {
    stopCamera();
    setCamError('');
    setCamReady(false);
    updateStage('initializing');
    setProgressPct(0);
    attemptsRef.current = 0;
    submittingRef.current = false;
    burstFramesRef.current = [];
    enrollSamplesRef.current = [];
    enrollStepIdxRef.current = 0;
    setEnrollStepIdx(0);
    perfRef.current = { cameraInitMs: 0, detectSumMs: 0, detectCount: 0, lastPrepMs: 0 };
    livenessStatsRef.current = { blinkDetected: false, minYaw: 0, maxYaw: 0, lastNose: null, landmarkMotion: 0 };

    if (!navigator.mediaDevices?.getUserMedia) {
      setCamError('Camera access is not supported in this browser.');
      return;
    }

    const tCam0 = performance.now();
    fetchChallenge();
    const landmarkerFuture = landmarkerRef.current
      ? Promise.resolve(landmarkerRef.current)
      : preloadFaceLandmarker().catch(() => null);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 15, max: 30 } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }

      const lm = await landmarkerFuture;
      perfRef.current.cameraInitMs = performance.now() - tCam0;
      if (lm) {
        landmarkerRef.current = lm;
        setUsingFallbackDetector(false);
      } else {
        setUsingFallbackDetector(true);
      }

      stepStartTsRef.current = Date.now();
      setCamReady(true);
      updateStage('aligning');
      setStatusText(
        mode === 'enroll' && !consentCheckedRef.current
          ? 'Check the consent box to begin automatic enrollment'
          : 'Scanning face…'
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
  }, [fetchChallenge, mode, stopCamera, updateStage]);

  useEffect(() => {
    startCamera();
    return () => stopCamera();
  }, [startCamera, stopCamera]);

  useEffect(() => {
    if (successState) {
      updateStage('verified');
      setProgressPct(100);
      stopCamera();
    }
  }, [successState, stopCamera, updateStage]);

  // Throttled ~12 FPS MediaPipe detector loop (targeting <50ms detection, zero 60FPS CPU churn)
  useEffect(() => {
    if (!camReady || usingFallbackDetector) return;
    let alive = true;
    let lastVideoTime = -1;
    let lastDetectTs = 0;

    const tick = () => {
      if (!alive) return;
      if (stageRef.current === 'verified' || stageRef.current === 'paused') {
        rafRef.current = requestAnimationFrame(tick);
        return;
      }
      const video = videoRef.current;
      const lm = landmarkerRef.current;
      const nowMs = performance.now();
      if (video && lm && video.readyState >= 2 && video.currentTime !== lastVideoTime && (nowMs - lastDetectTs) >= 75) {
        lastVideoTime = video.currentTime;
        lastDetectTs = nowMs;
        let res;
        const tDet0 = performance.now();
        try {
          res = lm.detectForVideo(video, nowMs);
        } catch {
          res = null;
        }
        const detDur = performance.now() - tDet0;
        if (perfRef.current.detectCount < 60) {
          perfRef.current.detectSumMs += detDur;
          perfRef.current.detectCount += 1;
        }

        const faces = res?.faceLandmarks || [];
        if (faces.length === 0) {
          setFaceTracking({ detected: false, count: 0, x: 50, y: 50, size: 0 });
          if (!submittingRef.current) {
            updateStage('aligning');
            setStatusText('Look at the camera…');
            setProgressPct(10);
            burstFramesRef.current = [];
          }
        } else if (faces.length > 1) {
          setFaceTracking({ detected: false, count: faces.length, x: 50, y: 50, size: 0 });
          burstFramesRef.current = [];
          if (!submittingRef.current) {
            updateStage('aligning');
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
          const bbox = { minX, maxX, minY, maxY };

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

          const centered = cx > 18 && cx < 82 && cy > 16 && cy < 84 && widthRatio >= 0.14 && widthRatio <= 0.82;
          const canCapture =
            !submittingRef.current &&
            !busyRef.current &&
            Date.now() >= cooldownUntilRef.current &&
            (mode === 'login' || consentCheckedRef.current);

          if (!centered) {
            updateStage('aligning');
            setStatusText(widthRatio < 0.14 ? 'Move slightly closer to camera' : 'Center your face inside the circle');
            setProgressPct(22);
          } else if (canCapture) {
            const tNow = Date.now();
            if (mode === 'login') {
              const frontal = Math.abs(pose.yaw) <= 25 && Math.abs(pose.pitch) <= 25;
              if (!frontal) {
                updateStage('aligning');
                setStatusText('Face the camera directly');
                setProgressPct(30);
              } else {
                updateStage('capturing');
                const needDelay = burstFramesRef.current.length === 0 ? 0 : 85;
                if (tNow - lastCaptureTsRef.current >= needDelay) {
                  const frame = grabFrameDataUrl(bbox);
                  if (frame) {
                    lastCaptureTsRef.current = tNow;
                    burstFramesRef.current.push(frame);
                    const count = burstFramesRef.current.length;
                    setProgressPct(count === 1 ? 58 : 88);
                    setStatusText(count < 2 ? 'Face locked — scanning…' : 'Completing Face ID check…');
                    if (count >= 2) {
                      submitCapturedBurst([...burstFramesRef.current]);
                    }
                  }
                }
              }
            } else {
              // Fast 4-angle automatic enrollment
              const idx = enrollStepIdxRef.current;
              const step = ENROLL_STEPS[idx] || ENROLL_STEPS[0];
              const elapsed = tNow - stepStartTsRef.current;
              const angleMatched = step.check(pose) || elapsed > 850;
              updateStage('capturing');
              setStatusText(`Step ${idx + 1}/4: ${step.label}`);
              if (angleMatched && tNow - lastCaptureTsRef.current >= 180) {
                const frame = grabFrameDataUrl(bbox);
                if (frame) {
                  lastCaptureTsRef.current = tNow;
                  enrollSamplesRef.current.push(frame);
                  const nextIdx = idx + 1;
                  setProgressPct(Math.min(88, Math.round((nextIdx / ENROLL_STEPS.length) * 85)));
                  if (nextIdx >= ENROLL_STEPS.length) {
                    submitCapturedBurst([...enrollSamplesRef.current]);
                  } else {
                    enrollStepIdxRef.current = nextIdx;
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
  }, [camReady, grabFrameDataUrl, mode, submitCapturedBurst, updateStage, usingFallbackDetector]);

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
