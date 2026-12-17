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
  onFallbackAuth,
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
  const activeChallengeRef = useRef(null); // { challenge, action, instruction, hint }
  const activeStartTsRef = useRef(0);
  const activeBaselineCapturedRef = useRef(false);
  const activePeakCapturedRef = useRef(false);

  const submittingRef = useRef(false);
  const cooldownUntilRef = useRef(0);
  const attemptsRef = useRef(0);
  const burstFramesRef = useRef([]);
  const frameTimestampsRef = useRef([]);
  const lastCaptureTsRef = useRef(0);
  const enrollSamplesRef = useRef([]);
  const enrollTimestampsRef = useRef([]);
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
    minPitch: 0,
    maxPitch: 0,
    minSmile: 1,
    maxSmile: 0,
    lastNose: null,
    landmarkMotion: 0,
  });

  const [camReady, setCamReady] = useState(false);
  const [camError, setCamError] = useState('');
  const [engineBadge, setEngineBadge] = useState('MediaPipe + MiniFASNet + ArcFace');
  const [stage, setStage] = useState('initializing'); // initializing | aligning | capturing | active_challenge | verifying | verified | paused
  const [activePrompt, setActivePrompt] = useState(null);
  const stageRef = useRef('initializing');
  const updateStage = useCallback((next) => {
    stageRef.current = next;
    setStage(next);
  }, []);
  const perfRef = useRef({ cameraInitMs: 0, detectSumMs: 0, detectCount: 0, lastPrepMs: 0 });
  const coldStartTimerRef = useRef(null);
  const [statusText, setStatusText] = useState('Starting Face ID…');
  const [progressPct, setProgressPct] = useState(0);
  const [faceTracking, setFaceTracking] = useState({ detected: false, count: 0, x: 50, y: 50, size: 0 });
  const [usingFallbackDetector, setUsingFallbackDetector] = useState(false);

  const resetLivenessStats = useCallback(() => {
    livenessStatsRef.current = {
      blinkDetected: false,
      minYaw: 0,
      maxYaw: 0,
      minPitch: 0,
      maxPitch: 0,
      minSmile: 1,
      maxSmile: 0,
      lastNose: null,
      landmarkMotion: 0,
    };
  }, []);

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
            `MediaPipe + MiniFASNet + ${data.engine === 'insightface' ? 'ArcFace' : data.model_name || 'DeepFace'}`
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

  /**
   * Captures full 480px scene context (no tight face-crop) so dual-scale MiniFASNetV2/V1SE
   * (2.7x and 4.0x context) and bezel/glare/moiré detectors see screen boundaries clearly.
   */
  const grabFrameDataUrl = useCallback(() => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas || video.videoWidth === 0) return null;
    const t0 = performance.now();
    const vw = video.videoWidth;
    const vh = video.videoHeight;
    const targetW = Math.min(480, vw);
    const scale = targetW / vw;
    canvas.width = targetW;
    canvas.height = Math.max(240, Math.round(vh * scale));
    const ctx = canvas.getContext('2d');
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const url = canvas.toDataURL('image/jpeg', 0.85);
    perfRef.current.lastPrepMs = performance.now() - t0;
    return url;
  }, []);

  const submitCapturedBurst = useCallback(
    async (frames, timestamps) => {
      if (submittingRef.current || !frames.length) return;
      submittingRef.current = true;
      updateStage('verifying');
      setProgressPct(92);
      setStatusText(
        activeChallengeRef.current
          ? 'Verifying live challenge & identity…'
          : mode === 'enroll'
          ? 'Saving Face ID profile…'
          : 'Verifying Face ID & anti-spoofing…'
      );

      if (coldStartTimerRef.current) clearTimeout(coldStartTimerRef.current);
      coldStartTimerRef.current = setTimeout(() => {
        if (submittingRef.current && stageRef.current === 'verifying') {
          setStatusText('Waking backend server — verifying liveness…');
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
        frame_timestamps: timestamps,
        image: frames[0],
        challenge: challengeRef.current,
        client_liveness: {
          blink_detected: ls.blinkDetected,
          pose_delta: Math.round(Math.abs(ls.maxYaw - ls.minYaw) * 100) / 100,
          pitch_delta: Math.round(Math.abs(ls.maxPitch - ls.minPitch) * 100) / 100,
          smile_delta: Math.round(Math.max(0, ls.maxSmile - ls.minSmile) * 1000) / 1000,
          landmark_motion: Math.round(ls.landmarkMotion * 10000) / 10000,
        },
        perf: {
          camera_init_ms: Math.round(p.cameraInitMs * 10) / 10,
          face_detect_ms: Math.round(avgDetectMs * 10) / 10,
          frame_prep_ms: Math.round(p.lastPrepMs * 10) / 10,
        },
      };

      try {
        const result = await onCaptureRef.current(payload);
        if (coldStartTimerRef.current) {
          clearTimeout(coldStartTimerRef.current);
          coldStartTimerRef.current = null;
        }

        if (result === true) {
          activeChallengeRef.current = null;
          setActivePrompt(null);
          updateStage('verified');
          setProgressPct(100);
          setStatusText(mode === 'enroll' ? 'Face ID enrolled!' : 'Face ID & liveness verified!');
          stopCamera();
          return;
        }

        // Backend escalated to randomized Active Liveness Challenge
        if (result && typeof result === 'object' && result.requires_active_challenge && result.active_challenge) {
          const ac = result.active_challenge;
          activeChallengeRef.current = ac;
          challengeRef.current = ac.challenge;
          activeStartTsRef.current = Date.now();
          activeBaselineCapturedRef.current = false;
          activePeakCapturedRef.current = false;
          burstFramesRef.current = [];
          frameTimestampsRef.current = [];
          resetLivenessStats();
          setActivePrompt(ac);
          submittingRef.current = false;
          cooldownUntilRef.current = Date.now() + 250;
          updateStage('active_challenge');
          setProgressPct(38);
          setStatusText(ac.instruction || 'Complete live verification challenge');
          return;
        }
      } catch {
        if (coldStartTimerRef.current) {
          clearTimeout(coldStartTimerRef.current);
          coldStartTimerRef.current = null;
        }
      }

      activeChallengeRef.current = null;
      setActivePrompt(null);
      challengeRef.current = '';
      burstFramesRef.current = [];
      frameTimestampsRef.current = [];
      enrollSamplesRef.current = [];
      enrollTimestampsRef.current = [];
      enrollStepIdxRef.current = 0;
      resetLivenessStats();
      attemptsRef.current += 1;
      if (attemptsRef.current >= 4 && mode === 'login') {
        submittingRef.current = false;
        updateStage('paused');
        setProgressPct(0);
        setStatusText('Face verification paused. Retry Scan or use Email OTP / Password.');
        return;
      }
      await fetchChallenge();
      submittingRef.current = false;
      cooldownUntilRef.current = Date.now() + 1100;
      updateStage('aligning');
      setProgressPct(20);
      setStatusText('Retrying live scan — look directly at camera…');
    },
    [fetchChallenge, mode, resetLivenessStats, stopCamera, updateStage]
  );

  const startCamera = useCallback(async () => {
    stopCamera();
    setCamError('');
    setCamReady(false);
    updateStage('initializing');
    setProgressPct(0);
    attemptsRef.current = 0;
    submittingRef.current = false;
    activeChallengeRef.current = null;
    setActivePrompt(null);
    burstFramesRef.current = [];
    frameTimestampsRef.current = [];
    enrollSamplesRef.current = [];
    enrollTimestampsRef.current = [];
    enrollStepIdxRef.current = 0;
    perfRef.current = { cameraInitMs: 0, detectSumMs: 0, detectCount: 0, lastPrepMs: 0 };
    resetLivenessStats();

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
          : 'Scanning live face…'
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
  }, [fetchChallenge, mode, resetLivenessStats, stopCamera, updateStage]);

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

  // Throttled ~12 FPS MediaPipe detector loop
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
          if (!submittingRef.current && !activeChallengeRef.current) {
            updateStage('aligning');
            setStatusText('Look directly at the camera…');
            setProgressPct(10);
            burstFramesRef.current = [];
            frameTimestampsRef.current = [];
          }
        } else if (faces.length > 1) {
          setFaceTracking({ detected: false, count: faces.length, x: 50, y: 50, size: 0 });
          burstFramesRef.current = [];
          frameTimestampsRef.current = [];
          if (!submittingRef.current) {
            if (!activeChallengeRef.current) updateStage('aligning');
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
          const scoreOf = (name) => blend.find((b) => b.categoryName === name)?.score || 0;
          const leftBlink = scoreOf('eyeBlinkLeft');
          const rightBlink = scoreOf('eyeBlinkRight');
          const smileScore = (scoreOf('mouthSmileLeft') + scoreOf('mouthSmileRight')) / 2;
          const nose = pts[1];

          const ls = livenessStatsRef.current;
          if (leftBlink > 0.36 || rightBlink > 0.36) ls.blinkDetected = true;
          ls.minYaw = Math.min(ls.minYaw, pose.yaw);
          ls.maxYaw = Math.max(ls.maxYaw, pose.yaw);
          ls.minPitch = Math.min(ls.minPitch, pose.pitch);
          ls.maxPitch = Math.max(ls.maxPitch, pose.pitch);
          ls.minSmile = Math.min(ls.minSmile, smileScore);
          ls.maxSmile = Math.max(ls.maxSmile, smileScore);
          if (ls.lastNose && nose) {
            const d = Math.hypot(nose.x - ls.lastNose.x, nose.y - ls.lastNose.y);
            ls.landmarkMotion = Math.max(ls.landmarkMotion, d);
          }
          ls.lastNose = nose ? { x: nose.x, y: nose.y } : null;

          // Mirror X coordinate to match selfie video CSS transform scaleX(-1)
          setFaceTracking({ detected: true, count: 1, x: 100 - cx, y: cy, size: widthRatio * 100 });

          const centered = cx > 16 && cx < 84 && cy > 14 && cy < 86 && widthRatio >= 0.13 && widthRatio <= 0.84;
          const canCapture =
            !submittingRef.current &&
            !busyRef.current &&
            Date.now() >= cooldownUntilRef.current &&
            (mode === 'login' || consentCheckedRef.current);

          if (!centered) {
            if (!activeChallengeRef.current) updateStage('aligning');
            setStatusText(widthRatio < 0.13 ? 'Move slightly closer to camera' : 'Center your face inside the circle');
            if (!activeChallengeRef.current) setProgressPct(22);
          } else if (canCapture) {
            const tNow = Date.now();
            if (activeChallengeRef.current) {
              // Active Liveness Challenge Sequence (baseline -> peak -> completion)
              const ac = activeChallengeRef.current;
              const elapsedAc = tNow - activeStartTsRef.current;
              const act = ac.action;

              if (!activeBaselineCapturedRef.current) {
                const frame = grabFrameDataUrl();
                if (frame) {
                  activeBaselineCapturedRef.current = true;
                  lastCaptureTsRef.current = tNow;
                  burstFramesRef.current.push(frame);
                  frameTimestampsRef.current.push(tNow);
                  setProgressPct(52);
                }
              } else if (tNow - lastCaptureTsRef.current >= 220) {
                const actionHit =
                  (act === 'blink' && ls.blinkDetected) ||
                  (act === 'turn_left' && Math.abs(ls.maxYaw - ls.minYaw) >= 8.5) ||
                  (act === 'turn_right' && Math.abs(ls.maxYaw - ls.minYaw) >= 8.5) ||
                  (act === 'look_up' && Math.abs(ls.maxPitch - ls.minPitch) >= 6.0) ||
                  (act === 'smile' && smileScore >= 0.36);

                if (actionHit || (activePeakCapturedRef.current && elapsedAc >= 700) || elapsedAc >= 1900) {
                  const frame = grabFrameDataUrl();
                  if (frame) {
                    lastCaptureTsRef.current = tNow;
                    burstFramesRef.current.push(frame);
                    frameTimestampsRef.current.push(tNow);
                    if (actionHit) activePeakCapturedRef.current = true;
                    const count = burstFramesRef.current.length;
                    setProgressPct(Math.min(88, 52 + count * 12));
                    if (count >= 4) {
                      submitCapturedBurst([...burstFramesRef.current], [...frameTimestampsRef.current]);
                    }
                  }
                }
              }
            } else if (mode === 'login') {
              const frontal = Math.abs(pose.yaw) <= 25 && Math.abs(pose.pitch) <= 25;
              if (!frontal) {
                updateStage('aligning');
                setStatusText('Face the camera directly');
                setProgressPct(30);
              } else {
                updateStage('capturing');
                const needDelay = burstFramesRef.current.length === 0 ? 0 : 190;
                if (tNow - lastCaptureTsRef.current >= needDelay) {
                  const frame = grabFrameDataUrl();
                  if (frame) {
                    lastCaptureTsRef.current = tNow;
                    burstFramesRef.current.push(frame);
                    frameTimestampsRef.current.push(tNow);
                    const count = burstFramesRef.current.length;
                    setProgressPct(Math.min(88, 35 + count * 18));
                    setStatusText(count < 3 ? `Verifying live presence (${count}/3)…` : 'Running anti-spoofing checks…');
                    if (count >= 3) {
                      submitCapturedBurst([...burstFramesRef.current], [...frameTimestampsRef.current]);
                    }
                  }
                }
              }
            } else {
              // 4-angle automatic enrollment
              const idx = enrollStepIdxRef.current;
              const step = ENROLL_STEPS[idx] || ENROLL_STEPS[0];
              const elapsed = tNow - stepStartTsRef.current;
              const angleMatched = step.check(pose) || elapsed > 900;
              updateStage('capturing');
              setStatusText(`Step ${idx + 1}/4: ${step.label}`);
              if (angleMatched && tNow - lastCaptureTsRef.current >= 220) {
                const frame = grabFrameDataUrl();
                if (frame) {
                  lastCaptureTsRef.current = tNow;
                  enrollSamplesRef.current.push(frame);
                  enrollTimestampsRef.current.push(tNow);
                  const nextIdx = idx + 1;
                  setProgressPct(Math.min(88, Math.round((nextIdx / ENROLL_STEPS.length) * 85)));
                  if (nextIdx >= ENROLL_STEPS.length) {
                    submitCapturedBurst([...enrollSamplesRef.current], [...enrollTimestampsRef.current]);
                  } else {
                    enrollStepIdxRef.current = nextIdx;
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
          frameTimestampsRef.current.push(Date.now());
          const need = mode === 'enroll' ? 4 : 3;
          setProgressPct(Math.min(85, Math.round((burstFramesRef.current.length / need) * 80)));
          setStatusText(
            activePrompt?.instruction || `Capturing live frame ${burstFramesRef.current.length}/${need}…`
          );
          if (burstFramesRef.current.length >= need) {
            submitCapturedBurst([...burstFramesRef.current], [...frameTimestampsRef.current]);
          }
        } else {
          burstFramesRef.current = [];
          frameTimestampsRef.current = [];
          setStatusText(data?.message || 'Look into the camera…');
        }
      } catch {
        // ignore transient detect error
      }
    }, 520);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [activePrompt, busy, camReady, consentChecked, grabFrameDataUrl, mode, stage, submitCapturedBurst, usingFallbackDetector]);

  const totalTicks = 40;
  const filledTicks = Math.round((progressPct / 100) * totalTicks);
  const ringColor =
    stage === 'verified'
      ? '#059669'
      : faceTracking.count > 1 || camError
      ? '#DC2626'
      : stage === 'active_challenge'
      ? '#7C3AED'
      : faceTracking.detected
      ? '#7C3AED'
      : '#6D28D9';

  return (
    <div className="rounded-2xl bg-[#F8F9FC] border border-[#E5E7EB] p-5 space-y-4 shadow-nexus-sm">
      <div className="flex items-center justify-between text-xs gap-2 flex-wrap">
        <span className="font-semibold text-[#111827] inline-flex items-center gap-1.5">
          <ScanFace className="w-4 h-4 text-[#7C3AED]" />
          {mode === 'enroll' ? 'Multi-Angle Liveness Face Setup' : 'Live Liveness Face ID'}
        </span>
        <div className="flex items-center gap-2">
          <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-[#F5F3FF] text-[#6D28D9] border border-[#DDD6FE]">
            {engineBadge}
          </span>
          {onClose && (
            <button
              type="button"
              onClick={() => {
                stopCamera();
                onClose();
              }}
              className="p-1 rounded-lg text-[#6B7280] hover:text-[#111827] hover:bg-[#E5E7EB]/60 transition"
              aria-label="Close camera"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Active Challenge Banner */}
      {activePrompt && stage !== 'verified' && (
        <motion.div
          initial={{ opacity: 0, y: -4 }}
          animate={{ opacity: 1, y: 0 }}
          className="p-3 rounded-xl bg-[#F5F3FF] border border-[#DDD6FE] text-center space-y-1"
        >
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[#7C3AED]">
            Active Liveness Verification
          </div>
          <div className="text-xs font-semibold text-[#111827]">{activePrompt.instruction}</div>
          {activePrompt.hint && <div className="text-[11px] text-[#6B7280]">{activePrompt.hint}</div>}
        </motion.div>
      )}

      {/* Apple Face ID Circular Scanner */}
      <div className="flex flex-col items-center justify-center py-2">
        <div className="relative w-60 h-60 sm:w-68 sm:h-68 flex items-center justify-center">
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
                  stroke={active ? ringColor : '#D1D5DB'}
                  strokeWidth={active ? '3' : '2'}
                  strokeLinecap="round"
                  transform={`rotate(${angle} 120 120)`}
                />
              );
            })}
          </svg>

          <div className="relative w-48 h-48 sm:w-52 sm:h-52 rounded-full overflow-hidden bg-white border-2 border-[#E5E7EB] shadow-nexus-md flex items-center justify-center">
            {camError ? (
              <div className="p-5 text-center space-y-3 bg-white">
                <AlertTriangle className="w-8 h-8 text-rose-600 mx-auto" />
                <p className="text-[11px] text-rose-700 leading-snug">{camError}</p>
                <button
                  type="button"
                  onClick={startCamera}
                  className="px-3 py-1.5 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs inline-flex items-center gap-1.5"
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
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-white/90 text-xs text-[#374151]">
                    <Loader2 className="w-6 h-6 animate-spin text-[#7C3AED]" />
                    <span>Starting camera…</span>
                  </div>
                )}

                {camReady && faceTracking.detected && stage !== 'verified' && (
                  <motion.div
                    animate={{
                      left: `${faceTracking.x}%`,
                      top: `${faceTracking.y}%`,
                    }}
                    transition={{ type: 'spring', stiffness: 280, damping: 24 }}
                    className="absolute -translate-x-1/2 -translate-y-1/2 w-24 h-28 rounded-2xl border-2 border-[#7C3AED] shadow-nexus-sm pointer-events-none"
                  />
                )}

                {camReady && (stage === 'capturing' || stage === 'active_challenge') && (
                  <motion.div
                    animate={{ y: [-90, 90, -90] }}
                    transition={{ duration: 1.6, repeat: Infinity, ease: 'easeInOut' }}
                    className="absolute inset-x-4 h-0.5 bg-gradient-to-r from-transparent via-[#7C3AED] to-transparent pointer-events-none"
                  />
                )}

                {stage === 'verified' && (
                  <motion.div
                    initial={{ scale: 0.7, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    className="absolute inset-0 bg-emerald-50/90 backdrop-blur-sm flex flex-col items-center justify-center gap-2 text-emerald-700"
                  >
                    <CheckCircle2 className="w-14 h-14 text-emerald-600" />
                    <span className="text-xs font-semibold">Live Face ID Verified</span>
                  </motion.div>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      <canvas ref={canvasRef} className="hidden" />

      <div className="text-center space-y-2">
        <div
          className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full text-xs font-medium border ${
            stage === 'verified'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
              : faceTracking.count > 1 || stage === 'paused'
              ? 'bg-rose-50 border-rose-200 text-rose-700'
              : faceTracking.detected
              ? 'bg-[#F5F3FF] border-[#DDD6FE] text-[#6D28D9]'
              : 'bg-white border-[#E5E7EB] text-[#374151]'
          }`}
        >
          {stage === 'verifying' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          {stage === 'verified' && <ShieldCheck className="w-3.5 h-3.5" />}
          <span>{statusText}</span>
        </div>

        {externalError && stage !== 'verified' && (
          <p className="text-[11px] text-rose-700">{externalError}</p>
        )}

        <div className="flex items-center justify-center gap-2 flex-wrap">
          {stage === 'paused' && (
            <button
              type="button"
              onClick={startCamera}
              className="px-4 py-1.5 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs font-medium inline-flex items-center gap-1.5"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Retry Face Scan
            </button>
          )}
          {onFallbackAuth && stage !== 'verified' && (
            <button
              type="button"
              onClick={() => {
                stopCamera();
                onFallbackAuth();
              }}
              className="px-3.5 py-1.5 rounded-xl border border-[#E5E7EB] bg-white hover:bg-[#F3F4F6] text-[#374151] text-xs font-medium"
            >
              Use Email OTP / Password instead
            </button>
          )}
        </div>

        <p className="text-[11px] text-[#6B7280]">
          Dual-model MiniFASNet anti-spoofing, 3D pose &amp; live challenge protection active.
        </p>
      </div>
    </div>
  );
}
