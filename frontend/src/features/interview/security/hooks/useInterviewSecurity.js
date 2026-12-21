import { useCallback, useEffect, useRef, useState } from 'react';
import {
  MONITOR_STATUS,
  SECURITY_CONFIG,
  SECURITY_EVENTS,
} from '../config/securityConfig';
import {
  enterInterviewFullscreen,
  exitInterviewFullscreen,
  monitorBrowserSecurity,
} from '../engines/BrowserMonitoringEngine';
import { CameraIntegrityEngine } from '../engines/CameraIntegrityEngine';
import { CooldownGate, PersistentIncidentDetector } from '../engines/EvidenceValidationEngine';
import { isHeadTurnedAway } from '../engines/HeadOrientationEngine';
import { getMouthOpening, LipAudioSyncEngine } from '../engines/LipAudioSyncEngine';
import { AdaptivePerformanceEngine } from '../engines/AdaptivePerformanceEngine';
import { SileroVadEngine } from '../engines/SileroVadEngine';
import {
  countDetectedPeople,
  detectObjects,
  disposeObjectDetector,
  getSecurityObjects,
  initializeObjectDetector,
} from '../engines/ObjectDetectionEngine';
import {
  InterviewSecurityEngine,
  speakSecurityWarning,
  terminateInterview,
} from '../engines/SecurityEngine';
import { securityApi } from '../services/securityApi';

function makeIncidentId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function useInterviewSecurity({
  sessionId,
  session,
  stream,
  videoRef,
  aiSpeaking,
  interviewPaused,
  language,
  navigate,
  onPauseForWarning,
  onResumeAfterWarning,
  stopAllInterviewOps,
}) {
  const mode = session?.security_mode || 'practice';
  const isStrict = mode === 'strict';
  const isMonitored = mode === 'strict' || mode === 'standard';
  const accommodations = session?.accommodations || {};

  const [warningCount, setWarningCount] = useState(0);
  const [activeWarning, setActiveWarning] = useState(null);
  const [latestIncident, setLatestIncident] = useState(null);
  const [modelReady, setModelReady] = useState(false);
  const [technicalPause, setTechnicalPause] = useState('');
  const [vadEngine, setVadEngine] = useState('initializing');
  const [workerActive, setWorkerActive] = useState(false);
  const [perfProfile, setPerfProfile] = useState('BALANCED');
  const [perfMetrics, setPerfMetrics] = useState(null);
  const [statuses, setStatuses] = useState({
    face: MONITOR_STATUS.MONITORING,
    head: MONITOR_STATUS.MONITORING,
    lipSync: MONITOR_STATUS.MONITORING,
    objects: MONITOR_STATUS.UNAVAILABLE,
    people: MONITOR_STATUS.UNAVAILABLE,
    integrity: MONITOR_STATUS.MONITORING,
    browser: MONITOR_STATUS.NORMAL,
  });

  const engineRef = useRef(null);
  const integrityRef = useRef(new CameraIntegrityEngine());
  const vadRef = useRef(null);
  const perfRef = useRef(new AdaptivePerformanceEngine('BALANCED'));
  const corrWorkerRef = useRef(null);
  const corrInFlightRef = useRef(false);
  const corrReqIdRef = useRef(0);
  const lipAudioRef = useRef(
    new LipAudioSyncEngine({
      windowMs: SECURITY_CONFIG.lipAudio.analysisWindowMs,
      minimumValidSamples: SECURITY_CONFIG.lipAudio.minimumValidSamples,
      mismatchConfirmationWindows: SECURITY_CONFIG.lipAudio.mismatchConfirmationWindows,
    })
  );
  const cooldownRef = useRef(new CooldownGate(SECURITY_CONFIG.warnings.cooldownMs));

  const faceMissingDetRef = useRef(
    new PersistentIncidentDetector({
      durationMs: SECURITY_CONFIG.vision.faceMissingDurationMs,
      maximumGapMs: SECURITY_CONFIG.vision.maximumObservationGapMs,
      resetDurationMs: SECURITY_CONFIG.warnings.incidentResetDurationMs,
    })
  );
  const headAwayDetRef = useRef(
    new PersistentIncidentDetector({
      durationMs: accommodations.allowHeadMovement ? 9000 : SECURITY_CONFIG.vision.lookAwayDurationMs,
      maximumGapMs: SECURITY_CONFIG.vision.maximumObservationGapMs,
      resetDurationMs: SECURITY_CONFIG.warnings.incidentResetDurationMs,
    })
  );
  const multiPersonDetRef = useRef(
    new PersistentIncidentDetector({
      durationMs: SECURITY_CONFIG.vision.additionalPersonDurationMs,
      maximumGapMs: 1200,
      resetDurationMs: SECURITY_CONFIG.warnings.incidentResetDurationMs,
    })
  );

  const phoneStreakRef = useRef(0);
  const objectStreakRef = useRef(0);
  const activeWarningRef = useRef(null);
  const aiSpeakingRef = useRef(false);
  const pausedRef = useRef(false);
  const stopAllRef = useRef(stopAllInterviewOps);

  activeWarningRef.current = activeWarning;
  aiSpeakingRef.current = aiSpeaking;
  pausedRef.current = interviewPaused;
  stopAllRef.current = stopAllInterviewOps;

  const setModuleStatus = useCallback((key, val) => {
    setStatuses((prev) => (prev[key] === val ? prev : { ...prev, [key]: val }));
  }, []);

  const reportConfirmed = useCallback(
    async (type, description, evidence = {}) => {
      const incident = {
        id: makeIncidentId(),
        type,
        description,
        evidence,
        confirmed: true,
        timestamp: Date.now(),
      };
      setLatestIncident(incident);
      if (!isMonitored) return;
      if (!cooldownRef.current.canTrigger(type)) return;
      await engineRef.current?.registerIncident(incident);
    },
    [isMonitored]
  );

  // Initialize authoritative backend state + security engine
  useEffect(() => {
    if (!sessionId || !isMonitored) return undefined;

    const engine = new InterviewSecurityEngine({
      maximumWarnings: SECURITY_CONFIG.maxWarnings,
      persistIncident: (inc) =>
        securityApi.reportIncident(sessionId, {
          id: inc.id,
          type: inc.type,
          description: inc.description,
          evidence: inc.evidence,
        }),
      onWarning: async (warning) => {
        setWarningCount(warning.warningNumber);
        setActiveWarning(warning);
        onPauseForWarning?.();
        speakSecurityWarning(warning.message, language || 'en-IN');
      },
      onTerminate: async (warning) => {
        setWarningCount(warning.warningNumber);
        setActiveWarning(null);
        speakSecurityWarning(warning.message, language || 'en-IN');
        disposeObjectDetector();
        await exitInterviewFullscreen();
        await terminateInterview({
          ...(stopAllRef.current?.() || {}),
          navigate,
          sessionId,
        });
      },
      onError: () => {
        setTechnicalPause('Cannot reach security server. Please check connection.');
      },
    });
    engineRef.current = engine;

    securityApi
      .getStatus(sessionId)
      .then((st) => {
        engine.hydrate({ warningCount: st.warning_count || 0, terminated: st.terminated });
        setWarningCount(st.warning_count || 0);
        if (st.terminated) {
          navigate(`/interview/terminated/${sessionId}`, { replace: true });
        }
      })
      .catch(() => {});

    if (isStrict && SECURITY_CONFIG.browser.requireFullscreen && !accommodations.noFullscreen) {
      enterInterviewFullscreen().then((ok) => {
        setModuleStatus('browser', ok ? MONITOR_STATUS.NORMAL : MONITOR_STATUS.UNCERTAIN);
      });
    }

    return () => {
      engineRef.current = null;
    };
  }, [sessionId, isMonitored, isStrict, accommodations.noFullscreen, language, navigate, onPauseForWarning, setModuleStatus]);

  // Silero VAD (ONNX Runtime Web) with automatic Web Audio RMS fallback
  useEffect(() => {
    if (!isMonitored || !stream || accommodations.disableLipSyncCheck) {
      setVadEngine(accommodations.disableLipSyncCheck ? 'disabled' : 'web-audio-rms-fallback');
      return undefined;
    }
    const vad = new SileroVadEngine();
    vadRef.current = vad;
    vad.initialize({ preferSilero: true, stream }).then((eng) => {
      setVadEngine(eng);
    });
    return () => {
      vad.dispose();
      vadRef.current = null;
    };
  }, [isMonitored, stream, accommodations.disableLipSyncCheck]);

  // Dedicated Web Worker for normalized cross-correlation (with main-thread fallback)
  useEffect(() => {
    if (!isMonitored || typeof Worker === 'undefined') {
      setWorkerActive(false);
      return undefined;
    }
    let worker = null;
    try {
      worker = new Worker(new URL('../workers/correlation.worker.js', import.meta.url), { type: 'module' });
      worker.onmessage = (ev) => {
        corrInFlightRef.current = false;
        const { score } = ev.data || {};
        if (Number.isFinite(score)) {
          setModuleStatus('lipSync', score < 0.05 ? MONITOR_STATUS.UNCERTAIN : MONITOR_STATUS.NORMAL);
        }
      };
      worker.onerror = () => {
        corrInFlightRef.current = false;
        setWorkerActive(false);
      };
      corrWorkerRef.current = worker;
      setWorkerActive(true);
    } catch {
      setWorkerActive(false);
    }
    return () => {
      worker?.terminate?.();
      corrWorkerRef.current = null;
      corrInFlightRef.current = false;
      setWorkerActive(false);
    };
  }, [isMonitored]);

  // Browser tab switch / fullscreen exit monitoring
  useEffect(() => {
    if (!isMonitored || !sessionId) return undefined;
    return monitorBrowserSecurity({
      isActive: () => !pausedRef.current && !activeWarningRef.current && !engineRef.current?.terminated,
      onEvent: (ev) => {
        if (ev.type === SECURITY_EVENTS.TAB_SWITCH) {
          setModuleStatus('browser', MONITOR_STATUS.WARNING_ISSUED);
          reportConfirmed(
            SECURITY_EVENTS.TAB_SWITCH,
            'You switched away from the interview tab.',
            { visibility_state: 'hidden' }
          );
        } else if (ev.type === SECURITY_EVENTS.FULLSCREEN_EXIT && isStrict && !accommodations.noFullscreen) {
          setModuleStatus('browser', MONITOR_STATUS.CORRECTION_REQUIRED);
          reportConfirmed(
            SECURITY_EVENTS.FULLSCREEN_EXIT,
            'Fullscreen mode was exited during a strict proctored interview.',
            { fullscreen: false }
          );
        }
      },
    });
  }, [isMonitored, isStrict, sessionId, accommodations.noFullscreen, reportConfirmed, setModuleStatus]);

  // Camera & microphone integrity loop (technical pause — never counted as misconduct)
  useEffect(() => {
    if (!isMonitored || !stream) return undefined;
    const id = window.setInterval(() => {
      if (pausedRef.current || activeWarningRef.current) return;
      const res = integrityRef.current.check({ video: videoRef.current, stream });
      if (res.issue) {
        setTechnicalPause(res.issue.replace(/_/g, ' '));
        setModuleStatus('integrity', MONITOR_STATUS.UNAVAILABLE);
      } else {
        setTechnicalPause('');
        setModuleStatus('integrity', MONITOR_STATUS.NORMAL);
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [isMonitored, stream, videoRef, setModuleStatus]);

  // COCO-SSD browser-side object & additional person detection loop (~2.5 FPS)
  useEffect(() => {
    if (!isMonitored || !stream) return undefined;
    let cancelled = false;
    let timerId = null;

    (async () => {
      try {
        await initializeObjectDetector();
        if (cancelled) return;
        setModelReady(true);
        setModuleStatus('objects', MONITOR_STATUS.NORMAL);
        setModuleStatus('people', MONITOR_STATUS.NORMAL);

        const intervalMs = Math.round(1000 / SECURITY_CONFIG.vision.objectDetectionFPS);
        timerId = window.setInterval(async () => {
          if (cancelled || pausedRef.current || activeWarningRef.current || !videoRef.current) return;
          try {
            const t0 = performance.now();
            const preds = await detectObjects(videoRef.current);
            const nextProfile = perfRef.current.recordObjectLatency(performance.now() - t0);
            setPerfProfile(nextProfile.id);
            setPerfMetrics(perfRef.current.getMetrics());

            const phones = getSecurityObjects(preds, ['cell phone'], SECURITY_CONFIG.vision.objectConfidence);
            if (phones.length > 0) {
              phoneStreakRef.current += 1;
              setModuleStatus('objects', MONITOR_STATUS.CORRECTION_REQUIRED);
              if (phoneStreakRef.current >= SECURITY_CONFIG.vision.objectConfirmationFrames) {
                phoneStreakRef.current = 0;
                reportConfirmed(
                  SECURITY_EVENTS.PHONE_DETECTED,
                  'A mobile phone has been detected in the interview area. Remove the device immediately.',
                  {
                    detected_class: 'cell phone',
                    confidence: Number(phones[0].score.toFixed(3)),
                    frames_confirmed: SECURITY_CONFIG.vision.objectConfirmationFrames,
                    model_name: 'coco-ssd-lite_mobilenet_v2',
                  }
                );
              }
            } else {
              phoneStreakRef.current = 0;
              const others = getSecurityObjects(preds, ['book', 'laptop'], SECURITY_CONFIG.vision.objectConfidence);
              if (others.length > 0) {
                objectStreakRef.current += 1;
                setModuleStatus('objects', MONITOR_STATUS.CORRECTION_REQUIRED);
                if (objectStreakRef.current >= SECURITY_CONFIG.vision.objectConfirmationFrames + 2) {
                  objectStreakRef.current = 0;
                  reportConfirmed(
                    SECURITY_EVENTS.PROHIBITED_OBJECT,
                    `A prohibited object (${others[0].class}) was consistently detected in view.`,
                    {
                      detected_class: others[0].class,
                      confidence: Number(others[0].score.toFixed(3)),
                      frames_confirmed: SECURITY_CONFIG.vision.objectConfirmationFrames + 2,
                      model_name: 'coco-ssd-lite_mobilenet_v2',
                    }
                  );
                }
              } else {
                objectStreakRef.current = 0;
                setModuleStatus('objects', MONITOR_STATUS.NORMAL);
              }
            }

            const peopleCount = countDetectedPeople(preds, SECURITY_CONFIG.vision.objectConfidence);
            const multiTriggered = multiPersonDetRef.current.update({
              active: peopleCount >= 2,
              valid: true,
              timestamp: performance.now(),
            });
            setModuleStatus('people', peopleCount >= 2 ? MONITOR_STATUS.CORRECTION_REQUIRED : MONITOR_STATUS.NORMAL);
            if (multiTriggered) {
              reportConfirmed(
                SECURITY_EVENTS.MULTIPLE_PEOPLE,
                'An additional person has been detected. Ensure only you are present in the interview area.',
                { people_count: peopleCount, model_name: 'coco-ssd-lite_mobilenet_v2' }
              );
            }
          } catch {
            // Skip single failed frame cleanly
          }
        }, intervalMs);
      } catch {
        setModelReady(false);
        setModuleStatus('objects', MONITOR_STATUS.UNAVAILABLE);
        setModuleStatus('people', MONITOR_STATUS.UNAVAILABLE);
      }
    })();

    return () => {
      cancelled = true;
      if (timerId) window.clearInterval(timerId);
      disposeObjectDetector();
    };
  }, [isMonitored, stream, videoRef, reportConfirmed, setModuleStatus]);

  // Called from LiveInterview's MediaPipe vision loop
  const onFaceSample = useCallback(
    ({ hasFace, landmarks, yaw, pitch, audioLevelNormalized, timestamp }) => {
      if (!isMonitored || pausedRef.current || activeWarningRef.current) return;

      setModuleStatus('face', hasFace ? MONITOR_STATUS.NORMAL : MONITOR_STATUS.CORRECTION_REQUIRED);
      const missingTriggered = faceMissingDetRef.current.update({
        active: !hasFace,
        valid: true,
        timestamp,
      });
      if (missingTriggered && isMonitored) {
        reportConfirmed(
          SECURITY_EVENTS.FACE_MISSING,
          'Your face was not visible in the camera frame for an extended period.',
          { duration_ms: SECURITY_CONFIG.vision.faceMissingDurationMs }
        );
      }

      if (hasFace && Number.isFinite(yaw) && Number.isFinite(pitch)) {
        const turned = isHeadTurnedAway({
          yaw,
          pitch,
          calibrated: true,
          reliable: true,
          yawThreshold: SECURITY_CONFIG.vision.yawThreshold,
          pitchThreshold: SECURITY_CONFIG.vision.pitchThreshold,
        });
        setModuleStatus('head', turned ? MONITOR_STATUS.CORRECTION_REQUIRED : MONITOR_STATUS.NORMAL);
        const awayTriggered = headAwayDetRef.current.update({
          active: Boolean(turned),
          valid: turned !== null,
          timestamp,
        });
        if (awayTriggered && isMonitored) {
          reportConfirmed(
            SECURITY_EVENTS.HEAD_ORIENTATION,
            'Your head remained turned away from the camera for a sustained period.',
            { yaw: Number(yaw.toFixed(1)), pitch: Number(pitch.toFixed(1)) }
          );
        }
      }

      if (isMonitored && !accommodations.disableLipSyncCheck) {
        const mouthOpening = hasFace && landmarks ? getMouthOpening(landmarks) : null;
        const vadState = vadRef.current
          ? vadRef.current.getState(audioLevelNormalized)
          : { engine: 'web-audio-rms-fallback', speechProbability: audioLevelNormalized, audioEnergy: audioLevelNormalized };
        const sync = lipAudioRef.current.push({
          timestamp,
          mouthOpening,
          audioEnergy: Math.max(audioLevelNormalized, vadState.speechProbability * 0.12),
          aiSpeaking: aiSpeakingRef.current,
          faceVisible: hasFace,
        });
        // Also offload cross-correlation verification to the dedicated Web Worker without overlapping
        if (corrWorkerRef.current && !corrInFlightRef.current && lipAudioRef.current.samples.length >= 25) {
          corrInFlightRef.current = true;
          corrReqIdRef.current += 1;
          corrWorkerRef.current.postMessage({
            requestId: corrReqIdRef.current,
            mouthVals: lipAudioRef.current.samples.map((s) => s.mouth),
            audioVals: lipAudioRef.current.samples.map((s) => s.audio),
            maxLagSamples: 8,
          });
        }
        if (sync.status === 'uncertain') setModuleStatus('lipSync', MONITOR_STATUS.UNCERTAIN);
        else if (sync.status === 'normal') setModuleStatus('lipSync', MONITOR_STATUS.NORMAL);
        if (sync.anomaly) {
          lipAudioRef.current.reset();
          reportConfirmed(
            SECURITY_EVENTS.AUDIO_VIDEO_MISMATCH,
            'Audio and video synchronization could not be verified across multiple windows.',
            { correlation: sync.score, lag_ms: sync.lag, sample_count: sync.sampleCount }
          );
        }
      } else if (accommodations.disableLipSyncCheck) {
        setModuleStatus('lipSync', MONITOR_STATUS.UNAVAILABLE);
      }
    },
    [isMonitored, isStrict, accommodations.disableLipSyncCheck, reportConfirmed, setModuleStatus]
  );

  const acknowledgeWarning = useCallback(async () => {
    const w = activeWarning;
    setActiveWarning(null);
    if (w?.id) {
      securityApi.acknowledge(sessionId, w.id).catch(() => {});
    }
    if (isStrict && !accommodations.noFullscreen) {
      enterInterviewFullscreen().catch(() => {});
    }
    onResumeAfterWarning?.();
  }, [activeWarning, sessionId, isStrict, accommodations.noFullscreen, onResumeAfterWarning]);

  return {
    mode,
    isStrict,
    isMonitored,
    warningCount,
    activeWarning,
    latestIncident,
    modelReady,
    technicalPause,
    vadEngine,
    workerActive,
    perfProfile,
    perfMetrics,
    statuses,
    onFaceSample,
    acknowledgeWarning,
  };
}
