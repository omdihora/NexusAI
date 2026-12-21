import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  Camera,
  CameraOff,
  Check,
  CheckCircle2,
  Circle,
  Edit3,
  Eye,
  Loader2,
  Mic,
  MicOff,
  Pause,
  PhoneOff,
  Play,
  RotateCcw,
  Send,
  SkipForward,
  Sparkles,
  Trash2,
  Volume2,
} from 'lucide-react';
import CameraPreview from '../components/CameraPreview';
import InterviewerAvatar from '../components/InterviewerAvatar';
import { useCamera } from '../hooks/useCamera';
import { createAudioAnalyzer } from '../services/audioAnalysis';
import { CameraCoachingEngine, VisualMetrics } from '../services/coachingEngine';
import {
  analyzeFace,
  disposeFaceModel,
  estimateHeadPose,
  initializeFaceModel,
  smoothValue,
  startVisionLoop,
} from '../services/faceAnalysis';
import { interviewApi } from '../services/interviewApi';
import { createInterviewRecorder, saveLocalRecording } from '../services/recordingService';
import { analyzeTranscript } from '../services/speechAnalysis';
import { createSpeechRecognition, isSpeechRecognitionSupported } from '../services/speechRecognition';
import { useLocation } from 'react-router-dom';
import { interviewAction } from '../../../services/voiceCommandRouter';
import { wake } from '../../../voice';
import { api as voiceApi } from '../../../services/api';
import { InterviewSilenceController } from '../services/interviewSilenceController';
import { speakQuestion, stopInterviewerVoice } from '../services/speechSynthesis';
import { INTERVIEW_CONFIG, INTERVIEW_STATES } from '../utils/interviewConfig';
import SecurityDashboard from '../security/SecurityDashboard';
import SecurityWarningModal from '../security/SecurityWarningModal';
import { useInterviewSecurity } from '../security/hooks/useInterviewSecurity';
import '../styles/interview.css';

export default function LiveInterview() {
  const { sessionId } = useParams();
  const navigate = useNavigate();
  const { stream, error: camErr, startCamera, stopCamera } = useCamera();

  const videoRef = useRef(null);
  const visionStopRef = useRef(null);
  const recognitionRef = useRef(null);
  const analyzerRef = useRef(null);
  const recorderRef = useRef(null);
  const coachingRef = useRef(new CameraCoachingEngine(INTERVIEW_CONFIG.vision));
  const visualMetricsRef = useRef(new VisualMetrics());
  const smoothedPoseRef = useRef({ yaw: null, pitch: null });
  const neutralPoseRef = useRef({ yaw: 0, pitch: 0 });
  const abortRef = useRef(null);
  const answerStartTsRef = useRef(null);
  const sessionStartTsRef = useRef(Date.now());
  const coachTimerRef = useRef(null);
  const transcriptBoxRef = useRef(null);

  const [session, setSession] = useState(null);
  const [state, setState] = useState(INTERVIEW_STATES.LOADING_MODELS);
  const [question, setQuestion] = useState(null);
  const [transcript, setTranscript] = useState('');
  const [interimText, setInterimText] = useState('');
  const [speechStatus, setSpeechStatus] = useState('idle'); // idle | listening | error | unsupported
  const [speechError, setSpeechError] = useState('');
  const [editingTranscript, setEditingTranscript] = useState(false);
  const [lastFeedback, setLastFeedback] = useState(null);
  const [coachingAlert, setCoachingAlert] = useState(null);
  const [coachingEnabled, setCoachingEnabled] = useState(true);
  const microphoneAllowed = useRef(false);
  const [micMuted, setMicMuted] = useState(false);
  const [cameraEnabled, setCameraEnabled] = useState(true);
  const [micLevel, setMicLevel] = useState(0);
  const [micClipping, setMicClipping] = useState(false);
  const [faceVisible, setFaceVisible] = useState(null);
  const [faceStatus, setFaceStatus] = useState('');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [isRecording, setIsRecording] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const micLevelRef = useRef(0);
  micLevelRef.current = micLevel;
  const onFaceSampleRef = useRef(null);

  // Auto-scroll live transcript box as user speaks
  useEffect(() => {
    if (transcriptBoxRef.current) {
      transcriptBoxRef.current.scrollTop = transcriptBoxRef.current.scrollHeight;
    }
  }, [transcript, interimText]);

  const showCoaching = useCallback((alert) => {
    setCoachingAlert(alert);
    if (coachTimerRef.current) window.clearTimeout(coachTimerRef.current);
    coachTimerRef.current = window.setTimeout(() => setCoachingAlert(null), 5000);
    if (sessionId && alert) {
      interviewApi
        .logCoachingEvents(sessionId, [
          {
            event_type: alert.type,
            message: alert.message,
            severity: 'warning',
            timestamp_ms: Math.max(0, Date.now() - sessionStartTsRef.current),
          },
        ])
        .catch(() => {});
    }
  }, [sessionId]);

  const voicePrefs = useRef();
  const interviewCommand = useRef();
  const announceStart=useLocation().state?.agentStarted;
  const resumeTimer=useRef();
  const allowResume=useRef(false);
  const [resumeListening,setResumeListening]=useState(false);
  useEffect(() => {
    voiceApi('voice/preferences/').then(p => { voicePrefs.current = p; }).catch(() => {});
  }, []);
  const [speaking, setSpeaking] = useState(false);
  const [heard, setHeard] = useState(false);
  const [remaining, setRemaining] = useState(null);
  const [extended, setExtended] = useState(false);
  const [completion, setCompletion] = useState(5);
  const stopListening = useCallback(() => {
    clearTimeout(resumeTimer.current);
    setResumeListening(false);
    try {
      setSpeaking(false);
      recognitionRef.current?.abort();
    } catch {
      // ignore
    }
    recognitionRef.current = null;
    setInterimText('');
    setSpeechStatus((prev) => (prev === 'unsupported' ? prev : 'idle'));
  }, []);

  const startListening = useCallback((lang) => {
    if (!microphoneAllowed.current) {
      setSpeechError('Microphone consent was not granted. Type your answer or start a new session with microphone access.');
      return;
    }
    if (!isSpeechRecognitionSupported()) {
      setSpeechStatus('unsupported');
      setSpeechError('Live voice transcription requires Chrome or Edge. You can type your answer below.');
      return;
    }
    stopListening();
    setSpeechError('');
    const rec = createSpeechRecognition({
      continuous:true,
      language: lang || 'en-IN',
      onSpeech: active => {
        setSpeaking(active);
        if (active) setHeard(true);
      },
      onStatus: (st) => setSpeechStatus(st),
      onFinal: (chunk) => {
        if (voicePrefs.current && interviewCommand.current?.(interviewAction(wake(chunk, voicePrefs.current.nickname)))) return;
        setTranscript((prev) => (prev ? `${prev.trim()} ${chunk}` : chunk));
      },
      onInterim: (txt) => setInterimText(txt),
      onError: (code) => {
        setSpeechError('Speech recognition interrupted. Restart listening or type your answer.');
        if (code === 'not-allowed' || code === 'service-not-allowed') {
          setSpeechError('Microphone permission blocked for speech recognition. Allow mic access in your browser bar.');
        } else if (code === 'network') {
          setSpeechError('Browser speech service had a network hiccup. Keep speaking or type below.');
        } else if (code === 'audio-capture') {
          setSpeechError('No working microphone detected.');
        }
      },
    });
    if (!rec) return;
    recognitionRef.current = rec;
    rec.start();
  }, [stopListening]);

  const pauseForSecurity = useCallback(() => {
    stopListening();
    setState(INTERVIEW_STATES.PAUSED);
  }, [stopListening]);

  const resumeAfterSecurity = useCallback(() => {
    setState(INTERVIEW_STATES.LISTENING);
    if (session?.practice_mode !== 'text' && !micMuted) {
      startListening(session?.language || 'en-IN');
    }
  }, [session?.practice_mode, session?.language, micMuted, startListening]);

  const stopAllInterviewOps = useCallback(() => ({
    abortController: abortRef.current,
    stopRecognition: stopListening,
    stopVision: () => {
      visionStopRef.current?.();
      visionStopRef.current = null;
      disposeFaceModel();
    },
    stopAudio: () => {
      stopInterviewerVoice();
      analyzerRef.current?.dispose?.();
    },
    stopRecording: async () => {
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        try { recorderRef.current.stop(); } catch {}
      }
    },
    stopCamera,
  }), [stopListening, stopCamera]);

  const security = useInterviewSecurity({
    sessionId,
    session,
    stream,
    videoRef,
    aiSpeaking: state === INTERVIEW_STATES.AI_SPEAKING,
    interviewPaused: state === INTERVIEW_STATES.PAUSED,
    language: session?.language || 'en-IN',
    navigate,
    onPauseForWarning: pauseForSecurity,
    onResumeAfterWarning: resumeAfterSecurity,
    stopAllInterviewOps,
  });
  onFaceSampleRef.current = security.onFaceSample;

  const askAndSpeakQuestion = useCallback(async (qObj, sessObj) => {
    if (!qObj) return;
    stopListening();
    setQuestion(qObj);
    setTranscript('');
    setInterimText('');
    setHeard(false);
    setEditingTranscript(false);
    setLastFeedback(null);
    visualMetricsRef.current.reset();

    const isText = sessObj?.practice_mode === 'text';
    if (!isText) {
      setState(INTERVIEW_STATES.AI_SPEAKING);
      await speakQuestion(qObj.question, {
        language: sessObj?.language || 'en-IN',
        rate: INTERVIEW_CONFIG.speech.interviewerRate,
      });
    }
    answerStartTsRef.current = Date.now();
    setState(INTERVIEW_STATES.LISTENING);
    if (!isText && !micMuted) {
      startListening(sessObj?.language || 'en-IN');
    }
  }, [micMuted, startListening, stopListening]);

  // Boot session + camera + mic analyzer + first question
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const started = await interviewApi.start(sessionId);
        if (!active) return;
        const sess = started.session;
        if (sess?.status === 'terminated') {
          navigate(`/interview/terminated/${sessionId}`, { replace: true });
          return;
        }
        setSession(sess);
        sessionStartTsRef.current = Date.now();

        const isText = sess.practice_mode === 'text';
        const wantVideo = !isText && sess.practice_mode !== 'audio_only' && sess.consents?.camera !== false;
        const wantAudio = !isText && sess.consents?.microphone !== false;
        microphoneAllowed.current = wantAudio;
        setCameraEnabled(wantVideo);
        setCoachingEnabled(
          (sess.practice_mode === 'guided' || sess.security_mode === 'strict' || sess.security_mode === 'standard') &&
          sess.consents?.video_analysis !== false
        );

        let mediaStream = null;
        if (wantVideo || wantAudio) {
          mediaStream = await startCamera({ video: wantVideo, audio: wantAudio });
        }

        if (mediaStream && wantAudio) {
          analyzerRef.current = createAudioAnalyzer(mediaStream);
        }

        if (mediaStream && sess.preferences?.recording_enabled) {
          try {
            const rec = createInterviewRecorder(mediaStream, (blob) => {
              saveLocalRecording(sessionId, blob).catch(() => {});
              interviewApi.syncMetrics(sessionId, {
                recording_meta: {
                  storage_mode: 'local',
                  mime_type: blob.type || 'video/webm',
                  duration_seconds: Math.round((Date.now() - sessionStartTsRef.current) / 1000),
                  file_size: blob.size,
                },
              }).catch(() => {});
            });
            if (rec) {
              recorderRef.current = rec;
              rec.start(INTERVIEW_CONFIG.recording.chunkIntervalMs);
              setIsRecording(true);
            }
          } catch {
            // optional local recording failure shouldn't block interview
          }
        }

        if (wantVideo && sess.consents?.video_analysis !== false) {
          initializeFaceModel().catch(() => {});
        }

        if (active) {
          if(announceStart && started.current_question && !isText)
            await speakQuestion('Interview started.',{language:sess.language});
          if(active) await askAndSpeakQuestion(started.current_question, sess);
        }
      } catch (err) {
        if (active) {
          setError(err?.response?.data?.error || err?.message || 'Unable to initialize interview studio.');
          setState(INTERVIEW_STATES.ERROR);
        }
      }
    })();

    return () => {
      active = false;
      stopInterviewerVoice();
      stopListening();
      visionStopRef.current?.();
      if (coachTimerRef.current) window.clearTimeout(coachTimerRef.current);
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        try { recorderRef.current.stop(); } catch {}
      }
      analyzerRef.current?.dispose?.();
      disposeFaceModel();
      stopCamera();
      abortRef.current?.abort();
    };
  }, [sessionId]);

  // Interview timer + live mic volume meter
  useEffect(() => {
    const id = window.setInterval(() => {
      if (state !== INTERVIEW_STATES.PAUSED && state !== INTERVIEW_STATES.COMPLETED) {
        setElapsedSec(Math.round((Date.now() - sessionStartTsRef.current) / 1000));
      }
      if (analyzerRef.current && !micMuted) {
        const m = analyzerRef.current.getMetrics();
        setMicLevel(m.level);
        setMicClipping(m.clipping);
      } else {
        setMicLevel(0);
        setMicClipping(false);
      }
    }, 150);
    return () => window.clearInterval(id);
  }, [state, micMuted]);

  // Local MediaPipe face & head orientation coaching loop
  useEffect(() => {
    if (!stream || !cameraEnabled || (!coachingEnabled && !security.isMonitored) || !videoRef.current) {
      visionStopRef.current?.();
      visionStopRef.current = null;
      return undefined;
    }
    let cancelled = false;
    (async () => {
      try {
        await initializeFaceModel();
        if (cancelled || !videoRef.current) return;
        visionStopRef.current = startVisionLoop({
          video: videoRef.current,
          analyze: analyzeFace,
          fps: INTERVIEW_CONFIG.vision.faceFPS,
          onResult: (result, ts) => {
            const hasFace = Boolean(result?.faceLandmarks?.length);
            setFaceVisible(hasFace);
            let yaw = null;
            let pitch = null;
            if (hasFace && result?.facialTransformationMatrixes?.[0]?.data) {
              const pose = estimateHeadPose(result.facialTransformationMatrixes[0].data);
              if (pose) {
                smoothedPoseRef.current.yaw = smoothValue(smoothedPoseRef.current.yaw, pose.yaw, 0.22);
                smoothedPoseRef.current.pitch = smoothValue(smoothedPoseRef.current.pitch, pose.pitch, 0.22);
                yaw = smoothedPoseRef.current.yaw - neutralPoseRef.current.yaw;
                pitch = smoothedPoseRef.current.pitch - neutralPoseRef.current.pitch;
              }
            }
            const alert = coachingRef.current.evaluate({ faceVisible: hasFace, yaw, pitch, timestamp: ts });
            const st = coachingRef.current.lastStatus;
            setFaceStatus(st === 'facing_camera' ? 'Facing camera' : st === 'looking_away' ? 'Look at camera' : 'Face not visible');
            visualMetricsRef.current.update({
              timestamp: ts,
              faceVisible: hasFace,
              facingCamera: hasFace ? st === 'facing_camera' : null,
            });
            onFaceSampleRef.current?.({
              hasFace,
              landmarks: hasFace ? result.faceLandmarks[0] : null,
              yaw,
              pitch,
              audioLevelNormalized: micLevelRef.current / 100,
              timestamp: ts,
            });
            if (alert && session?.practice_mode === 'guided') {
              showCoaching(alert);
            }
          },
        });
      } catch {
        // Vision fallback
      }
    })();
    return () => {
      cancelled = true;
      visionStopRef.current?.();
      visionStopRef.current = null;
    };
  }, [stream, cameraEnabled, coachingEnabled, security.isMonitored, session?.practice_mode, showCoaching]);

  const handleSubmitAnswer = async () => {
    const fullText = `${transcript} ${interimText}`.trim();
    if (!fullText || !question || busy) return;
    setBusy(true);
    setError('');
    stopListening();
    stopInterviewerVoice();
    setState(INTERVIEW_STATES.EVALUATING);
    const ansDur = answerStartTsRef.current ? (Date.now() - answerStartTsRef.current) / 1000 : 1;
    const speechMetrics = analyzeTranscript(fullText, ansDur);
    const visualMetrics = visualMetricsRef.current.getSummary();

    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;

    try {
      const res = await interviewApi.submitAnswer(
        sessionId,
        {
          question_id: question.id,
          transcript: fullText,
          duration_seconds: ansDur,
          speech_metrics: speechMetrics,
          visual_metrics: visualMetrics,
          idempotency_key: `${sessionId}-${question.id}`,
        },
        ctrl.signal
      );
      setLastFeedback(res.answer);
      if (res.completed || !res.next_question) {
        await handleEndInterview();
      } else {
        await askAndSpeakQuestion(res.next_question, session);
      }
    } catch (err) {
      if (err?.name !== 'CanceledError') {
        setError(err?.response?.data?.error || err?.message || 'Failed to submit answer.');
        setState(INTERVIEW_STATES.LISTENING);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSkip = async (automatic = false) => {
    if (!question || busy) return;
    setBusy(true);
    stopListening();
    stopInterviewerVoice();
    try {
      const res = await interviewApi.skipQuestion(sessionId, question.id);
      if (automatic === true) {
        setState(INTERVIEW_STATES.AI_SPEAKING);
        await speakQuestion(res.completed || !res.next_question
          ? 'The response time has expired. Your interview is now complete, and I will prepare your performance report.'
          : 'You have not provided an answer within the allotted time. We will now proceed to the next question.',
          { language: session.language });
      }
      if (res.completed || !res.next_question) {
        await handleEndInterview();
      } else {
        await askAndSpeakQuestion(res.next_question, session);
      }
    } catch (err) {
      setError(err?.message || 'Could not skip question.');
    } finally {
      setBusy(false);
    }
  };

  allowResume.current=state===INTERVIEW_STATES.PAUSED && !busy && !security.activeWarning && !security.technicalPause;
  const handleTogglePause = async () => {
    if(busy || security.activeWarning || security.technicalPause) return;
    if (state === INTERVIEW_STATES.PAUSED) {
      stopListening();
      try { await interviewApi.resume(sessionId); }
      catch { setError('Could not resume interview. Try again.'); return; }
      if (!allowResume.current) return;
      setState(INTERVIEW_STATES.LISTENING);
      if (recorderRef.current?.state === 'paused') recorderRef.current.resume();
      if (!micMuted && session?.practice_mode !== 'text') startListening(session?.language || 'en-IN');
    } else {
      stopListening();
      setState(INTERVIEW_STATES.PAUSED);
      await interviewApi.pause(sessionId).catch(() => {});
      stopInterviewerVoice();
      visualMetricsRef.current.pause();
      if (recorderRef.current?.state === 'recording') recorderRef.current.pause();
      setState(INTERVIEW_STATES.PAUSED);
    }
  };

  function listenForResume(){
    if(!allowResume.current || micMuted || !microphoneAllowed.current) return;
    stopListening();
    const resume=createSpeechRecognition({
      language:session.language,
      onStatus:status=>setResumeListening(status==='listening'),
      onEnd:stopListening,
      onError:()=>{stopListening();setSpeechError('Use the Resume button to continue.');},
      onFinal:text=>{
        stopListening();
        if(allowResume.current && interviewAction(text)==='resume interview') handleTogglePause();
      },
    });
    if(!resume) return;
    recognitionRef.current=resume;
    resumeTimer.current=setTimeout(stopListening,8000);
    resume.start();
  }
  const handleToggleMic = () => {
    const next = !micMuted;
    setMicMuted(next);
    stream?.getAudioTracks().forEach((t) => { t.enabled = !next; });
    if (next) {
      stopListening();
    } else if (state === INTERVIEW_STATES.LISTENING && session?.practice_mode !== 'text') {
      startListening(session?.language || 'en-IN');
    }
  };

  const handleEndInterview = async () => {
    setBusy(true);
    setState(INTERVIEW_STATES.GENERATING_REPORT);
    stopListening();
    stopInterviewerVoice();
    visionStopRef.current?.();
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try { recorderRef.current.stop(); } catch {}
    }
    stopCamera();
    try {
      await interviewApi.complete(sessionId, elapsedSec);
      navigate(`/interview/report/${sessionId}`);
    } catch (err) {
      setError(err?.message || 'Failed to finalize report.');
      setBusy(false);
    }
  };

  const mins = String(Math.floor(elapsedSec / 60)).padStart(2, '0');
  const secs = String(elapsedSec % 60).padStart(2, '0');
  const qSeq = question?.sequence || 1;
  const qTotal = session?.question_count || 5;
  const pct = Math.min(100, Math.round((qSeq / Math.max(1, qTotal)) * 100));
  const fullLiveTranscript = `${transcript}${interimText ? ` ${interimText}` : ''}`.trim();
  const liveStats = analyzeTranscript(fullLiveTranscript, answerStartTsRef.current ? (Date.now() - answerStartTsRef.current) / 1000 : 0);
  const isListeningNow = speechStatus === 'listening' && !micMuted && state === INTERVIEW_STATES.LISTENING;
  interviewCommand.current = command => {
    if (!isListeningNow || busy || security.activeWarning || security.technicalPause) return false;
    if(!command) return false;
    setHeard(false);
    if (command === 'pause interview') handleTogglePause();
    else if (command === 'repeat question' && question) {
      stopListening();
      setState(INTERVIEW_STATES.AI_SPEAKING);
      speakQuestion(question.question, {language: session.language}).then(() => {
        setState(INTERVIEW_STATES.LISTENING);
        startListening(session.language);
      });
    } else if (command === 'skip question') {
      if (window.confirm('Skip this question?')) handleSkip();
    } else if (command === 'end interview') {
      if (window.confirm('End the interview now?')) handleEndInterview();
    } else return false;
    return true;
  };
  const advance = useRef();

  const [audioInterrupted, setAudioInterrupted] = useState(false);
  useEffect(() => {
    const track = stream?.getAudioTracks()[0];
    if (!track) {
      setAudioInterrupted(Boolean(camErr));
      return;
    }
    const check = () => setAudioInterrupted(track.muted || track.readyState === 'ended');
    check();
    const events = ['mute', 'unmute', 'ended'];
    events.forEach(e=>track.addEventListener(e,check));
    return () => events.forEach(e=>track.removeEventListener(e,check));
  }, [stream, camErr]);
  // Native recognition ends during long silence in Chrome. Keep the same
  // deadline over a normal restart, but never submit while disconnected.
  const timing = !micMuted && state===INTERVIEW_STATES.LISTENING &&
    (isListeningNow || speechStatus==='restarting');
  const ready = !audioInterrupted && timing && question && !busy && !speechError && !security.activeWarning &&
    !security.technicalPause && !editingTranscript && !speaking && !interimText && (!heard || transcript.trim());
  advance.current = () => {
    if (!ready || !isListeningNow || document.hidden || !navigator.onLine || window.speechSynthesis?.speaking) return;
    if (fullLiveTranscript) handleSubmitAnswer();
    else handleSkip(true);
  };
  useEffect(() => {
    setRemaining(null);
    if (!ready) return;
    const timer = new InterviewSilenceController({
      timeoutMs: transcript ? completion * 1000 : extended ? 30000 : 10000,
      onTick: setRemaining,
      onTimeout: () => {
        if(recognitionRef.current?.isListening()) advance.current();
        else setSpeechError('Transcription was interrupted. Restart listening or type an answer.');
      },
    });
    const reset = () => document.hidden || !navigator.onLine ? timer.stop() : timer.start();
    reset();
    document.addEventListener('visibilitychange', reset);
    window.addEventListener('offline', reset);
    window.addEventListener('online', reset);
    return () => {
      timer.dispose();
      document.removeEventListener('visibilitychange', reset);
      window.removeEventListener('offline', reset);
      window.removeEventListener('online', reset);
    };
  }, [ready, question?.id, transcript, extended, completion]);

  return (
    <div className="interview-live-shell">
      <div className="interview-live-scroll">
        <div className="max-w-6xl mx-auto space-y-4">
        {/* Compact Studio Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 rounded-2xl bg-[#101016]/90 border border-white/10 backdrop-blur-md">
          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
            <span className="text-sm font-semibold text-[#F4F4F8] truncate">
              {session?.target_role || session?.interview_type?.replace(/_/g, ' ') || 'Nexus Interview AI'}
            </span>
            <span className="px-2.5 py-0.5 rounded-full bg-[#8B5CF6]/18 border border-[#8B5CF6]/30 text-[11px] font-medium text-[#C4A0FF] capitalize">
              {session?.difficulty || 'intermediate'}
            </span>
            <div className="hidden sm:flex items-center gap-2 text-[11px] text-[#9393A8]">
              <span>Q{qSeq}/{qTotal}</span>
              <span className="w-20 h-1.5 rounded-full bg-white/10 overflow-hidden">
                <span className="block h-full rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#42D9FF] transition-all" style={{ width: `${pct}%` }} />
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 text-xs">
            {isRecording && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-rose-500/15 border border-rose-500/30 text-rose-300 font-medium text-[11px]">
                <Circle className="w-2 h-2 fill-rose-400 animate-pulse" /> REC
              </span>
            )}
            <span className="font-mono text-[#F4F4F8] bg-white/[0.05] px-2.5 py-1 rounded-lg border border-white/[0.08]">
              {mins}:{secs}
            </span>
          </div>
        </div>

        {(error || speechError) && (
          <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/35 text-xs text-rose-200 flex items-center justify-between gap-2">
            <span>{error || speechError}</span>
            {speechError && !micMuted && (
              <button
                type="button"
                onClick={() => startListening(session?.language || 'en-IN')}
                className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white font-medium shrink-0"
              >
                Retry Mic
              </button>
            )}
          </div>
        )}
        {camErr && session?.practice_mode !== 'text' && (
          <div className="p-3 rounded-xl bg-amber-500/12 border border-amber-500/30 text-xs text-amber-200">
            Camera/Mic notice: {camErr}. You can still speak if mic is available or type your answer below.
          </div>
        )}

        {/* Dual Video Stage */}
        <div className="interview-video-grid">
          <div className="relative">
            <CameraPreview
              stream={stream}
              videoRefExternal={videoRef}
              cameraEnabled={cameraEnabled}
              faceVisible={faceVisible}
              statusLabel={faceStatus}
            />
            {/* Floating live mic level pill inside camera tile */}
            <div className="absolute bottom-3 left-3 flex items-center gap-2 px-3 py-1.5 rounded-full bg-black/65 backdrop-blur-md border border-white/10 text-[11px] text-[#E4E4EF]">
              {micMuted ? <MicOff className="w-3.5 h-3.5 text-rose-400" /> : <Mic className={`w-3.5 h-3.5 ${micLevel > 12 ? 'text-emerald-400' : 'text-[#9393A8]'}`} />}
              <div className="w-16 h-1.5 rounded-full bg-white/15 overflow-hidden">
                <div
                  className={`h-full transition-all duration-100 ${micClipping ? 'bg-rose-400' : 'bg-gradient-to-r from-emerald-400 to-[#42D9FF]'}`}
                  style={{ width: `${micLevel}%` }}
                />
              </div>
            </div>
          </div>

          <InterviewerAvatar
            speaking={state === INTERVIEW_STATES.AI_SPEAKING}
            statusText={
              state === INTERVIEW_STATES.EVALUATING
                ? 'Evaluating your answer…'
                : state === INTERVIEW_STATES.GENERATING_REPORT
                ? 'Generating final report…'
                : state === INTERVIEW_STATES.AI_SPEAKING
                ? 'AI Interviewer Speaking…'
                : state === INTERVIEW_STATES.PAUSED
                ? 'Interview Paused'
                : isListeningNow
                ? 'Listening to your voice…'
                : 'Nexus AI Interviewer'
            }
          />
        </div>

        {/* Coaching notifications */}
        <SecurityDashboard
          mode={security.mode}
          warningCount={security.warningCount}
          statuses={security.statuses}
          latestIncident={security.latestIncident}
          modelReady={security.modelReady}
          technicalPause={security.technicalPause}
          vadEngine={security.vadEngine}
          workerActive={security.workerActive}
          perfProfile={security.perfProfile}
          perfMetrics={security.perfMetrics}
        />
        <SecurityWarningModal
          warning={security.activeWarning}
          onAcknowledge={security.acknowledgeWarning}
        />
        {coachingAlert && (
          <div className="interview-coaching-warning" role="status">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{coachingAlert.message}</span>
          </div>
        )}
        {micClipping && (
          <div className="interview-coaching-warning" role="status">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>Your microphone signal is very loud/clipping. Move slightly back from your mic.</span>
          </div>
        )}

        {/* Question Card */}
        <div className="interview-question-panel space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className="uppercase tracking-wider font-semibold text-[#B484FF]">
              {question?.is_follow_up ? 'Follow-Up Question' : `Question ${qSeq}`}
              {question?.category ? ` · ${question.category}` : ''}
            </span>
            {question && (
              <button
                type="button"
                onClick={async () => {
                  stopListening();
                  setState(INTERVIEW_STATES.AI_SPEAKING);
                  await speakQuestion(question.question, { language: session?.language || 'en-IN' });
                  setState(INTERVIEW_STATES.LISTENING);
                  if (!micMuted && session?.practice_mode !== 'text') startListening(session?.language || 'en-IN');
                }}
                className="inline-flex items-center gap-1 text-[#42D9FF] hover:underline font-medium"
              >
                <Volume2 className="w-3.5 h-3.5" /> Repeat Question
              </button>
            )}
          </div>
          <p className="text-base sm:text-lg font-medium text-[#F4F4F8] leading-relaxed">
            {question?.question || 'Preparing your first question…'}
          </p>
          {question?.hint && session?.practice_mode === 'guided' && (
            <p className="text-xs text-[#9393A8] flex items-center gap-1.5 pt-0.5">
              <Sparkles className="w-3.5 h-3.5 text-[#8B5CF6] shrink-0" /> {question.hint}
            </p>
          )}
        </div>

        {/* Live Speech Transcript Card */}
        <div className="flex flex-wrap gap-4 text-sm">
          <label><input type="checkbox" checked={extended} onChange={e=>setExtended(e.target.checked)}/> Allow 30 seconds to begin</label>
          <label>Submit after <select value={completion} onChange={e=>setCompletion(Number(e.target.value))}>
            {[3,5,10,20].map(n=><option key={n}>{n}</option>)}</select> seconds of silence</label>
          {remaining !== null && <strong>{transcript ? 'Submitting' : 'Answer'} in {remaining}s</strong>}
          {heard && !transcript && !speaking && !interimText && 'Speech detected. Waiting for transcription or typed answer.'}
        </div>
        <div className={`interview-transcript-card space-y-3 ${isListeningNow ? 'is-listening' : ''}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs">
              <span
                className={`w-2.5 h-2.5 rounded-full ${
                  isListeningNow
                    ? 'bg-emerald-400 animate-pulse'
                    : state === INTERVIEW_STATES.AI_SPEAKING
                    ? 'bg-[#9D5CFF] animate-pulse'
                    : micMuted
                    ? 'bg-rose-400'
                    : 'bg-[#6E6E85]'
                }`}
              />
              <span className="font-semibold text-[#F4F4F8]">
                {isListeningNow
                  ? 'Live Transcript — Listening (speak now)'
                  : state === INTERVIEW_STATES.AI_SPEAKING
                  ? 'AI is speaking — mic paused'
                  : micMuted
                  ? 'Microphone muted'
                  : 'Your Answer Transcript'}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono text-[#9393A8]">
              <span>{liveStats.wordCount} words</span>
              <span>{liveStats.wordsPerMinute ?? '—'} WPM</span>
              <span>{liveStats.detectedFillerWords} fillers</span>
              {session?.practice_mode !== 'text' && (
                <button
                  type="button"
                  onClick={() => (isListeningNow ? stopListening() : startListening(session?.language || 'en-IN'))}
                  className={`font-sans px-2.5 py-1 rounded-lg border text-[11px] font-medium transition ${
                    isListeningNow
                      ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-300'
                      : 'bg-white/[0.06] border-white/15 text-[#F4F4F8] hover:border-[#8B5CF6]'
                  }`}
                >
                  {isListeningNow ? 'Pause Mic' : 'Start Listening'}
                </button>
              )}
              <button
                type="button"
                onClick={() => setEditingTranscript((v) => !v)}
                className="font-sans inline-flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-white/[0.07] text-[#C8C8D8]"
              >
                {editingTranscript ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Edit3 className="w-3.5 h-3.5" />}
                {editingTranscript ? 'Done' : 'Edit'}
              </button>
              {transcript && (
                <button
                  type="button"
                  onClick={() => { setTranscript(''); setInterimText(''); }}
                  className="font-sans inline-flex items-center gap-1 px-2 py-1 rounded-lg hover:bg-rose-500/15 text-[#9393A8] hover:text-rose-300"
                  title="Clear transcript"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {editingTranscript || session?.practice_mode === 'text' ? (
            <textarea
              value={transcript}
              onChange={(e) => setTranscript(e.target.value)}
              placeholder="Type or edit your answer here…"
              className="interview-transcript-textarea"
            />
          ) : (
            <div ref={transcriptBoxRef} className="interview-transcript-live">
              {transcript || interimText ? (
                <>
                  <span>{transcript}</span>
                  {interimText && (
                    <span className="text-[#42D9FF] italic">{transcript ? ` ${interimText}` : interimText}</span>
                  )}
                </>
              ) : (
                <span className="text-[#6E6E85]">
                  {isListeningNow
                    ? 'Start speaking aloud — your words will appear here in real time…'
                    : 'Click "Start Listening" to transcribe your voice, or click "Edit" to type.'}
                </span>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="text-[11px] text-[#6E6E85]">
              Browser speech recognition (free). Click Edit to fix any misheard words before submitting.
            </span>
            <button
              type="button"
              disabled={!fullLiveTranscript || busy}
              onClick={handleSubmitAnswer}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-white text-xs font-semibold disabled:opacity-40 shadow-aurora-sm transition hover:brightness-110"
              style={{ background: 'linear-gradient(135deg, #8B5CF6, #2C64ED)' }}
            >
              {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              Submit Answer
            </button>
          </div>
        </div>

        {/* Last inline feedback (Guided mode) */}
        {lastFeedback && session?.practice_mode === 'guided' && (
          <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 text-xs space-y-1">
            <div className="font-semibold text-emerald-300 flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4" />
              Previous Answer: {lastFeedback.score != null ? `${lastFeedback.score}/100` : 'Evaluation unavailable'}
            </div>
            {lastFeedback.evaluation?.strengths?.[0] && (
              <p className="text-[#E4E4EF]">Strength: {lastFeedback.evaluation.strengths[0]}</p>
            )}
            {lastFeedback.evaluation?.improvements?.[0] && (
              <p className="text-[#C8C8D8]">Tip: {lastFeedback.evaluation.improvements[0]}</p>
            )}
          </div>
        )}
        </div>
      </div>

      {/* Pinned Always-Visible Control Dock */}
      <div className="interview-dock-footer">
        <div className="max-w-6xl mx-auto flex justify-center">
          <div className="interview-control-dock">
            <button
              type="button"
              onClick={handleToggleMic}
              className={`interview-control-button ${micMuted ? 'active-danger' : ''}`}
              title={micMuted ? 'Unmute microphone' : 'Mute microphone'}
              aria-label={micMuted ? 'Unmute microphone' : 'Mute microphone'}
            >
              {micMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={() => {
                const next = !cameraEnabled;
                setCameraEnabled(next);
                stream?.getVideoTracks().forEach((t) => { t.enabled = next; });
              }}
              className={`interview-control-button ${!cameraEnabled ? 'active-danger' : ''}`}
              title={cameraEnabled ? 'Disable camera' : 'Enable camera'}
              aria-label={cameraEnabled ? 'Disable camera' : 'Enable camera'}
            >
              {cameraEnabled ? <Camera className="w-4 h-4" /> : <CameraOff className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={() => setCoachingEnabled((v) => !v)}
              className={`interview-control-button ${coachingEnabled ? 'active-accent' : ''}`}
              title={coachingEnabled ? 'Disable camera coaching' : 'Enable camera coaching'}
              aria-label={coachingEnabled ? 'Disable camera coaching' : 'Enable camera coaching'}
            >
              <Eye className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={async () => {
                if (!question) return;
                stopListening();
                setState(INTERVIEW_STATES.AI_SPEAKING);
                await speakQuestion(question.question, { language: session?.language || 'en-IN' });
                setState(INTERVIEW_STATES.LISTENING);
                if (!micMuted && session?.practice_mode !== 'text') startListening(session?.language || 'en-IN');
              }}
              className="interview-control-button"
              title="Repeat question"
              aria-label="Repeat question"
            >
              <RotateCcw className="w-4 h-4" />
            </button>

            {allowResume.current && !micMuted && microphoneAllowed.current &&
                <button type="button" onClick={resumeListening?stopListening:listenForResume}>
                  {resumeListening?'Listening for Resume interview':'Resume by voice'}
                </button>}
              <button
              type="button"
              onClick={handleTogglePause}
              className="interview-control-button"
              title={state === INTERVIEW_STATES.PAUSED ? 'Resume interview' : 'Pause interview'}
              aria-label={state === INTERVIEW_STATES.PAUSED ? 'Resume interview' : 'Pause interview'}
            >
              {state === INTERVIEW_STATES.PAUSED ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={handleSkip}
              className="interview-control-button"
              title="Skip question"
              aria-label="Skip question"
            >
              <SkipForward className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={handleEndInterview}
              disabled={busy}
              className="interview-end-button"
            >
              <PhoneOff className="w-4 h-4" /> End Interview
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
