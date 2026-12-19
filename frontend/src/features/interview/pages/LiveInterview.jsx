import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  Camera,
  CameraOff,
  CheckCircle2,
  Circle,
  Loader2,
  Mic,
  MicOff,
  Pause,
  Play,
  RotateCcw,
  Send,
  SkipForward,
  Sparkles,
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
import { createSpeechRecognition } from '../services/speechRecognition';
import { speakQuestion, stopInterviewerVoice } from '../services/speechSynthesis';
import { INTERVIEW_CONFIG, INTERVIEW_STATES } from '../utils/interviewConfig';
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

  const [session, setSession] = useState(null);
  const [state, setState] = useState(INTERVIEW_STATES.LOADING_MODELS);
  const [question, setQuestion] = useState(null);
  const [transcript, setTranscript] = useState('');
  const [interimText, setInterimText] = useState('');
  const [lastFeedback, setLastFeedback] = useState(null);
  const [coachingAlert, setCoachingAlert] = useState(null);
  const [coachingEnabled, setCoachingEnabled] = useState(true);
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

  const showCoaching = useCallback((alert) => {
    setCoachingAlert(alert);
    if (coachTimerRef.current) window.clearTimeout(coachTimerRef.current);
    coachTimerRef.current = window.setTimeout(() => setCoachingAlert(null), 5000);
    if (sessionId && alert) {
      interviewApi.logCoachingEvents(sessionId, [
        {
          event_type: alert.type,
          message: alert.message,
          severity: 'warning',
          timestamp_ms: Math.max(0, Date.now() - sessionStartTsRef.current),
        },
      ]).catch(() => {});
    }
  }, [sessionId]);

  const stopSpeechRecognition = useCallback(() => {
    try {
      recognitionRef.current?.abort();
    } catch {
      // ignore
    }
    recognitionRef.current = null;
    setInterimText('');
  }, []);

  const startSpeechRecognition = useCallback((lang) => {
    stopSpeechRecognition();
    const rec = createSpeechRecognition({
      language: lang || 'en-IN',
      onFinal: (chunk) => {
        setTranscript((prev) => (prev ? `${prev} ${chunk}` : chunk));
      },
      onInterim: (txt) => setInterimText(txt),
      onError: () => {},
      onEnd: () => {},
    });
    if (!rec) return;
    recognitionRef.current = rec;
    try {
      rec.start();
    } catch {
      // ignore already started
    }
  }, [stopSpeechRecognition]);

  const askAndSpeakQuestion = useCallback(async (qObj, sessObj) => {
    if (!qObj) return;
    stopSpeechRecognition();
    setQuestion(qObj);
    setTranscript('');
    setInterimText('');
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
      startSpeechRecognition(sessObj?.language || 'en-IN');
    }
  }, [micMuted, startSpeechRecognition, stopSpeechRecognition]);

  // Boot session + camera + start first question
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const started = await interviewApi.start(sessionId);
        if (!active) return;
        const sess = started.session;
        setSession(sess);
        sessionStartTsRef.current = Date.now();

        const isText = sess.practice_mode === 'text';
        const wantVideo = !isText && sess.practice_mode !== 'audio_only' && sess.consents?.camera !== false;
        const wantAudio = !isText && sess.consents?.microphone !== false;
        setCameraEnabled(wantVideo);
        setCoachingEnabled(sess.practice_mode === 'guided' && sess.consents?.video_analysis !== false);

        let mediaStream = null;
        if (wantVideo || wantAudio) {
          mediaStream = await startCamera({ video: wantVideo, audio: wantAudio });
        }

        if (mediaStream && wantAudio) {
          const az = createAudioAnalyzer(mediaStream);
          analyzerRef.current = az;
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
          await askAndSpeakQuestion(started.current_question, sess);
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
      stopSpeechRecognition();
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

  // Interview timer + live mic level meter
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
    }, 200);
    return () => window.clearInterval(id);
  }, [state, micMuted]);

  // Local MediaPipe face & head orientation coaching loop
  useEffect(() => {
    if (!stream || !cameraEnabled || !coachingEnabled || !videoRef.current) {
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
            if (alert && session?.practice_mode === 'guided') {
              showCoaching(alert);
            }
          },
        });
      } catch {
        // Vision fallback: continue interview smoothly without blocking
      }
    })();
    return () => {
      cancelled = true;
      visionStopRef.current?.();
      visionStopRef.current = null;
    };
  }, [stream, cameraEnabled, coachingEnabled, session?.practice_mode, showCoaching]);

  const handleSubmitAnswer = async () => {
    const fullText = `${transcript} ${interimText}`.trim();
    if (!fullText || !question || busy) return;
    setBusy(true);
    setError('');
    stopSpeechRecognition();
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

  const handleSkip = async () => {
    if (!question || busy) return;
    setBusy(true);
    stopSpeechRecognition();
    stopInterviewerVoice();
    try {
      const res = await interviewApi.skipQuestion(sessionId, question.id);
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

  const handleTogglePause = async () => {
    if (state === INTERVIEW_STATES.PAUSED) {
      await interviewApi.resume(sessionId).catch(() => {});
      setState(INTERVIEW_STATES.LISTENING);
      if (recorderRef.current?.state === 'paused') recorderRef.current.resume();
    } else {
      await interviewApi.pause(sessionId).catch(() => {});
      stopSpeechRecognition();
      stopInterviewerVoice();
      visualMetricsRef.current.pause();
      if (recorderRef.current?.state === 'recording') recorderRef.current.pause();
      setState(INTERVIEW_STATES.PAUSED);
    }
  };

  const handleEndInterview = async () => {
    setBusy(true);
    setState(INTERVIEW_STATES.GENERATING_REPORT);
    stopSpeechRecognition();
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
  const fullLiveTranscript = `${transcript}${interimText ? ` ${interimText}` : ''}`.trim();
  const liveStats = analyzeTranscript(fullLiveTranscript, answerStartTsRef.current ? (Date.now() - answerStartTsRef.current) / 1000 : 0);

  return (
    <div className="interview-workspace flex-1 overflow-y-auto">
      <div className="max-w-6xl mx-auto space-y-4">
        {/* Top bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 rounded-2xl bg-[#101016] border border-white/10 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-[#F4F4F8]">{session?.target_role || session?.interview_type?.replace(/_/g, ' ') || 'Mock Interview'}</span>
            <span className="px-2 py-0.5 rounded-full bg-[#8B5CF6]/20 text-[#C4A0FF] capitalize">{session?.difficulty || 'intermediate'}</span>
            <span className="text-[#9393A8]">Q{question?.sequence || 1} / {session?.question_count || 5}</span>
          </div>
          <div className="flex items-center gap-3">
            {isRecording && (
              <span className="inline-flex items-center gap-1 text-rose-400 font-medium">
                <Circle className="w-2.5 h-2.5 fill-rose-500 animate-pulse" /> REC
              </span>
            )}
            <span className="font-mono text-[#F4F4F8]">{mins}:{secs}</span>
          </div>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/35 text-xs text-rose-200">{error}</div>
        )}
        {camErr && session?.practice_mode !== 'text' && (
          <div className="p-3 rounded-xl bg-amber-500/12 border border-amber-500/30 text-xs text-amber-200">
            Camera/Mic notice: {camErr}. You can type your answers below seamlessly.
          </div>
        )}

        {/* Dual video call stage */}
        <div className="interview-video-grid">
          <CameraPreview
            stream={stream}
            videoRefExternal={videoRef}
            cameraEnabled={cameraEnabled}
            faceVisible={faceVisible}
            statusLabel={faceStatus}
          />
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
                : 'Listening for your answer'
            }
          />
        </div>

        {/* Coaching banner */}
        {coachingAlert && (
          <div className="interview-coaching-warning" role="status">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{coachingAlert.message}</span>
          </div>
        )}
        {micClipping && (
          <div className="interview-coaching-warning" role="status">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>Your microphone signal may be clipping. Try speaking slightly further from the mic.</span>
          </div>
        )}

        {/* Question Panel */}
        <div className="interview-question-panel space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#9393A8]">
            <span className="uppercase tracking-wider font-semibold text-[#B484FF]">
              {question?.is_follow_up ? 'Follow-Up Question' : `Question ${question?.sequence || 1}`}
              {question?.category ? ` · ${question.category}` : ''}
            </span>
            {question && (
              <button
                type="button"
                onClick={() => speakQuestion(question.question, { language: session?.language || 'en-IN' })}
                className="inline-flex items-center gap-1 text-[#42D9FF] hover:underline"
              >
                <Volume2 className="w-3.5 h-3.5" /> Repeat
              </button>
            )}
          </div>
          <p className="text-base sm:text-lg font-medium text-[#F4F4F8] leading-relaxed">
            {question?.question || 'Preparing your first question…'}
          </p>
          {question?.hint && session?.practice_mode === 'guided' && (
            <p className="text-xs text-[#9393A8] flex items-center gap-1.5 pt-1">
              <Sparkles className="w-3.5 h-3.5 text-[#8B5CF6] shrink-0" /> Hint: {question.hint}
            </p>
          )}
        </div>

        {/* Live Transcript + Editable Answer */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#9393A8]">
            <span className="font-medium text-[#C8C8D8]">Your Answer Transcript (editable before submitting)</span>
            <div className="flex items-center gap-3 font-mono text-[11px]">
              <span>Words: {liveStats.wordCount}</span>
              <span>WPM: {liveStats.wordsPerMinute ?? '—'}</span>
              <span>Fillers: {liveStats.detectedFillerWords}</span>
              <span className="inline-flex items-center gap-1">
                Mic:
                <span className="w-16 h-1.5 rounded-full bg-white/10 overflow-hidden inline-block">
                  <span className="block h-full bg-emerald-400 transition-all" style={{ width: `${micLevel}%` }} />
                </span>
              </span>
            </div>
          </div>
          <textarea
            rows={4}
            value={transcript}
            onChange={(e) => setTranscript(e.target.value)}
            placeholder="Speak your answer aloud (or type directly here)…"
            className="interview-transcript w-full focus:outline-none focus:border-[#8B5CF6]"
          />
          {interimText && (
            <div className="text-xs text-[#9393A8] italic px-2">Listening: {interimText}</div>
          )}
          <div className="flex justify-end">
            <button
              type="button"
              disabled={!fullLiveTranscript || busy}
              onClick={handleSubmitAnswer}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-white text-xs font-semibold disabled:opacity-40 shadow-aurora-sm"
              style={{ background: 'linear-gradient(135deg, #8B5CF6, #2C64ED)' }}
            >
              {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
              Submit Answer
            </button>
          </div>
        </div>

        {/* Last inline feedback (Guided mode) */}
        {lastFeedback && session?.practice_mode === 'guided' && (
          <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 text-xs space-y-1.5">
            <div className="font-semibold text-emerald-300 flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4" />
              Previous Answer Score: {lastFeedback.score != null ? `${lastFeedback.score}/100` : 'Evaluation unavailable'}
            </div>
            {lastFeedback.evaluation?.strengths?.[0] && (
              <p className="text-[#E4E4EF]">Strength: {lastFeedback.evaluation.strengths[0]}</p>
            )}
            {lastFeedback.evaluation?.improvements?.[0] && (
              <p className="text-[#C8C8D8]">Tip: {lastFeedback.evaluation.improvements[0]}</p>
            )}
          </div>
        )}

        {/* Control bar */}
        <div className="interview-control-bar">
          <button
            type="button"
            onClick={() => {
              const next = !micMuted;
              setMicMuted(next);
              stream?.getAudioTracks().forEach((t) => { t.enabled = !next; });
              if (next) stopSpeechRecognition();
              else if (state === INTERVIEW_STATES.LISTENING) startSpeechRecognition(session?.language || 'en-IN');
            }}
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
            onClick={() => question && speakQuestion(question.question, { language: session?.language || 'en-IN' })}
            className="interview-control-button"
            title="Repeat question"
            aria-label="Repeat question"
          >
            <RotateCcw className="w-4 h-4" />
          </button>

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
            End &amp; View Report
          </button>
        </div>
      </div>
    </div>
  );
}
