import {useAgentPage,field,choice,toggle,button,text} from '../../../features/voice-agent/registry';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  Camera,
  CameraOff,
  Hand,
  History,
  Mic,
  MicOff,
  Pause,
  Play,
  Send,
  Shield,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { rootHttp } from '../../../services/api';
import { useCamera } from '../../interview/hooks/useCamera';
import { captureCameraFrameBase64, streamLiveConversation } from '../../interview/services/liveStreamClient';
import { InterruptionController, SpeechQueue } from '../../interview/services/speechQueue';
import { createSpeechRecognition, isSpeechRecognitionSupported } from '../../interview/services/speechRecognition';
import { INTERVIEW_LANGUAGES } from '../../interview/utils/interviewConfig';
import '../../interview/styles/interview.css';

const LIVE_STATES = {
  READY: 'READY',
  LISTENING: 'LISTENING',
  THINKING: 'THINKING',
  AI_SPEAKING: 'AI_SPEAKING',
  PAUSED: 'PAUSED',
};

import {useVoiceAssistant} from '../../../VoiceAssistant';
export default function NexusLive() {
  const {controls,setLiveOwned}=useVoiceAssistant();
  const pausedRef=useRef(false);
  const liveOptions=useRef({});
  useEffect(()=>()=>setLiveOwned(false),[setLiveOwned]);
  const { sessionId: routeSessionId } = useParams();
  const { stream, startCamera, stopCamera } = useCamera();

  const videoRef = useRef(null);
  const recRef = useRef(null);
  const speechQueueRef = useRef(null);
  const interruptRef = useRef(null);
  const abortRef = useRef(null);
  const sentenceBufRef = useRef('');
  const silenceTimerRef = useRef(null);
  const latestFinalRef = useRef('');
  const msgEndRef = useRef(null);

  const [sessionId, setSessionId] = useState(routeSessionId || null);
  const [liveState, setLiveState] = useState(LIVE_STATES.READY);
  const [messages, setMessages] = useState([]);
  const [streamingReply, setStreamingReply] = useState('');
  const [liveUserDraft, setLiveUserDraft] = useState('');
  const [interimText, setInterimText] = useState('');
  const [manualText, setManualText] = useState('');
  const [language, setLanguage] = useState('en-IN');
  const [micEnabled, setMicEnabled] = useState(false);
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [cameraEnabled, setCameraEnabled] = useState(false);
  const [isTemporary, setIsTemporary] = useState(false);
  const [autoSend, setAutoSend] = useState(true);
  const [error, setError] = useState('');
  const [activeModel, setActiveModel] = useState('');
  const [latencyMs, setLatencyMs] = useState(null);

  // Initialize SpeechQueue + InterruptionController once
  useEffect(() => {
    const sq = new SpeechQueue(language, 0.98);
    sq.onStateChange = (speaking) => {
      if(speaking) {
        controls.current?.stop();
        recRef.current?.abort();
      } else if(recRef.current && !document.hidden && !pausedRef.current) recRef.current.start();
      setLiveState((prev) => {
        if (prev === LIVE_STATES.PAUSED || prev === LIVE_STATES.THINKING) return prev;
        return speaking ? LIVE_STATES.AI_SPEAKING : (recRef.current ? LIVE_STATES.LISTENING : LIVE_STATES.READY);
      });
    };
    speechQueueRef.current = sq;
    interruptRef.current = new InterruptionController({
      speechQueue: sq,
      thresholdMs: 450,
      onInterrupted: () => {
        setStreamingReply('');
        setLiveState(micEnabled ? LIVE_STATES.LISTENING : LIVE_STATES.READY);
      },
    });
    return () => {
      recRef.current?.abort();
      recRef.current=null;
      sq.stop();
      abortRef.current?.abort();
      if (silenceTimerRef.current) window.clearTimeout(silenceTimerRef.current);
      stopCamera();
    };
  }, []);

  useEffect(() => {
    speechQueueRef.current?.setLanguage(language);
  }, [language]);

  useEffect(() => {
    speechQueueRef.current?.setMuted(speakerMuted);
  }, [speakerMuted]);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.srcObject = cameraEnabled && stream ? stream : null;
    }
  }, [stream, cameraEnabled]);

  useEffect(() => {
    msgEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streamingReply, liveUserDraft]);

  // Load existing session when opened from /live/session/:sessionId
  useEffect(() => {
    if (!routeSessionId) return;
    rootHttp
      .get(`/api/interviews/live/sessions/${routeSessionId}/`)
      .then((res) => {
        const s = res.data?.session;
        if (s) {
          setSessionId(s.id);
          setLanguage(s.language || 'en-IN');
          setIsTemporary(Boolean(s.is_temporary));
          setMessages(s.messages || []);
        }
      })
      .catch(() => setError('Could not load conversation session.'));
  }, [routeSessionId]);

  const ensureSession = useCallback(async () => {
    if (sessionId) return sessionId;
    const res = await rootHttp.post('/api/interviews/live/sessions/', {
      language,
      is_temporary: isTemporary,
    });
    const newId = res.data?.session?.id;
    setSessionId(newId);
    return newId;
  }, [sessionId, language, isTemporary]);

  const sendMessage = useCallback(async (rawText, { attachCamera = false } = {}) => {
    const text = String(rawText || '').trim();
    if (!text) return;
    setError('');
    if (silenceTimerRef.current) window.clearTimeout(silenceTimerRef.current);
    latestFinalRef.current = '';
    setLiveUserDraft('');
    setInterimText('');
    setManualText('');

    // Interrupt any currently playing AI turn before starting the next
    interruptRef.current?.interrupt();

    const sid = await ensureSession();
    let imgData = '';
    if (attachCamera && cameraEnabled && videoRef.current) {
      try {
        imgData = captureCameraFrameBase64(videoRef.current);
      } catch {
        imgData = '';
      }
    }

    setMessages((prev) => [...prev, { role: 'user', content: text, had_camera_frame: Boolean(imgData) }]);
    setLiveState(LIVE_STATES.THINKING);
    setStreamingReply('');
    sentenceBufRef.current = '';

    const ctrl = new AbortController();
    abortRef.current = ctrl;
    interruptRef.current?.setRequest(ctrl);

    const t0 = performance.now();
    let firstTokenSeen = false;
    let accumulated = '';

    try {
      await streamLiveConversation({
        path: `/api/interviews/live/sessions/${sid}/stream/`,
        payload: { message: text, language, image_data_url: imgData },
        signal: ctrl.signal,
        onMeta: (m) => {
          if (m.model) setActiveModel(m.model);
        },
        onDelta: (delta) => {
          if (!firstTokenSeen) {
            firstTokenSeen = true;
            setLatencyMs(Math.round(performance.now() - t0));
          }
          accumulated += delta;
          setStreamingReply(accumulated);

          // Sentence-buffered streaming TTS so NexusAI speaks immediately without waiting for full reply
          sentenceBufRef.current += delta;
          const m = sentenceBufRef.current.match(/^([\s\S]+?[.!?।…]+)\s+/);
          if (m) {
            speechQueueRef.current?.enqueue(m[1]);
            sentenceBufRef.current = sentenceBufRef.current.slice(m[0].length);
          }
        },
        onDone: () => {
          if (sentenceBufRef.current.trim()) {
            speechQueueRef.current?.enqueue(sentenceBufRef.current.trim());
            sentenceBufRef.current = '';
          }
          if (accumulated.trim()) {
            setMessages((prev) => [...prev, { role: 'assistant', content: accumulated.trim() }]);
          }
          setStreamingReply('');
          if (!speechQueueRef.current?.speaking) {
            setLiveState(micEnabled ? LIVE_STATES.LISTENING : LIVE_STATES.READY);
          }
        },
      });
    } catch (err) {
      if (err?.name !== 'AbortError') {
        setError(err?.message || 'Unable to stream response.');
        setLiveState(micEnabled ? LIVE_STATES.LISTENING : LIVE_STATES.READY);
      }
      setStreamingReply('');
    }
  }, [ensureSession, cameraEnabled, language, micEnabled]);

  liveOptions.current={autoSend,sendMessage,cameraEnabled};
  const stopMic = useCallback(() => {
    setMicEnabled(false);
    setLiveOwned(false);
    recRef.current?.abort();
    recRef.current = null;
    setInterimText('');
    if (silenceTimerRef.current) window.clearTimeout(silenceTimerRef.current);
    setLiveState(LIVE_STATES.READY);
  }, []);

  const startMic = useCallback(() => {
    if (!isSpeechRecognitionSupported()) {
      setError('Voice recognition requires Chrome or Edge. You can still type messages below.');
      return;
    }
    setError('');
    controls.current?.stop();
    setLiveOwned(true);
    setMicEnabled(true);
    setLiveState(LIVE_STATES.LISTENING);

    const rec = createSpeechRecognition({
      continuous:true,
      language,
      onFinal: (chunk) => {
        if (speechQueueRef.current?.speaking || pausedRef.current) return;
        latestFinalRef.current = `${latestFinalRef.current} ${chunk}`.trim();
        setLiveUserDraft(latestFinalRef.current);
        if (liveOptions.current.autoSend) {
          if (silenceTimerRef.current) window.clearTimeout(silenceTimerRef.current);
          silenceTimerRef.current = window.setTimeout(() => {
            if (latestFinalRef.current.trim()) {
              liveOptions.current.sendMessage(latestFinalRef.current, { attachCamera: liveOptions.current.cameraEnabled });
            }
          }, 1600);
        }
      },
      onEnd:stopMic,
      onInterim: (txt) => setInterimText(txt),
      onError: (code) => {
        setError('Voice recognition stopped: '+code);
        stopMic();
      },
    });
    if (rec) {
      recRef.current = rec;
      rec.start();
    }
  }, [language, autoSend, cameraEnabled, sendMessage, stopMic]);

  const toggleCamera = async () => {
    if (cameraEnabled) {
      setCameraEnabled(false);
      stopCamera();
    } else {
      const s = await startCamera({ video: true, audio: false });
      if (s) setCameraEnabled(true);
    }
  };

  const isSpeaking = liveState === LIVE_STATES.AI_SPEAKING;
  const isListening = liveState === LIVE_STATES.LISTENING;
  const isThinking = liveState === LIVE_STATES.THINKING;

  useAgentPage('live',{fields:{muted:toggle(speakerMuted,setSpeakerMuted),
    language:choice(language,setLanguage,['en-IN','en-US','hi-IN','gu-IN'])},
    actions:{start:button('Live session created',async()=>Boolean(await ensureSession())),
      stop:button('Stopped playback',()=>{speechQueueRef.current?.stop();return true}),
      microphone:button('Microphone requested',()=>{startMic();return true},{enabled:!micEnabled,confirm:true})}
  });

  return (
    <div className="interview-live-shell">
      <div className="interview-live-scroll">
        <div className="max-w-4xl mx-auto space-y-5">
          {/* Top Header */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 rounded-2xl bg-[#101016]/90 border border-white/10 text-xs">
            <div className="flex items-center gap-2.5">
              <span className="font-semibold text-[#F4F4F8]">Nexus Live</span>
              <span className="px-2 py-0.5 rounded-full bg-[#8B5CF6]/18 border border-[#8B5CF6]/30 text-[11px] text-[#C4A0FF]">
                {isTemporary ? 'Temporary' : 'Memory Sync ON'}
              </span>
              {latencyMs != null && (
                <span className="hidden sm:inline text-[11px] font-mono text-[#9393A8]">TTFT {latencyMs}ms</span>
              )}
              {activeModel && (
                <span className="hidden md:inline text-[11px] font-mono text-[#6E6E85]">{activeModel}</span>
              )}
            </div>
            <div className="flex items-center gap-2">
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                className="h-7 px-2 rounded-lg bg-[#17171F] border border-white/10 text-[11px] text-[#F4F4F8]"
              >
                {INTERVIEW_LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
              </select>
              <button
                type="button"
                onClick={() => setIsTemporary((v) => !v)}
                className={`h-7 px-2.5 rounded-lg border text-[11px] inline-flex items-center gap-1 ${
                  isTemporary ? 'bg-amber-500/15 border-amber-400/40 text-amber-200' : 'bg-[#17171F] border-white/10 text-[#C8C8D8]'
                }`}
              >
                <Shield className="w-3 h-3" /> {isTemporary ? 'Temp ON' : 'Temp'}
              </button>
              <Link to="/live/history" className="h-7 px-2.5 rounded-lg bg-[#17171F] border border-white/10 text-[11px] text-[#C8C8D8] hover:text-white inline-flex items-center gap-1">
                <History className="w-3 h-3" /> History
              </Link>
            </div>
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/35 text-xs text-rose-200">{error}</div>
          )}

          {/* Animated Nexus Live Centerpiece Orb */}
          <div className="flex flex-col items-center justify-center py-4 sm:py-6 gap-3 relative">
            <div className="relative flex items-center justify-center w-44 h-44 sm:w-52 sm:h-52">
              <motion.div
                className="absolute inset-0 rounded-full"
                style={{
                  background: isListening
                    ? 'radial-gradient(circle, rgba(34,197,94,0.28), rgba(66,217,255,0.12) 48%, transparent 72%)'
                    : isSpeaking
                    ? 'radial-gradient(circle, rgba(139,92,246,0.38), rgba(44,100,237,0.18) 48%, transparent 72%)'
                    : 'radial-gradient(circle, rgba(139,92,246,0.18), transparent 70%)',
                }}
                animate={
                  isSpeaking
                    ? { scale: [1, 1.18, 1], opacity: [0.7, 1, 0.7] }
                    : isListening
                    ? { scale: [1, 1.10, 1], opacity: [0.6, 0.95, 0.6] }
                    : { scale: [1, 1.04, 1], opacity: [0.5, 0.7, 0.5] }
                }
                transition={{ duration: isSpeaking ? 1.1 : 2.6, repeat: Infinity, ease: 'easeInOut' }}
              />
              <div className="relative w-24 h-24 sm:w-28 sm:h-28 rounded-3xl bg-[#101016]/90 border border-white/12 flex items-center justify-center shadow-aurora-md">
                <img src="/assets/nexus-logo.png" alt="Nexus Live" className="w-16 h-16 object-contain" />
              </div>
            </div>

            <div className="text-center space-y-1">
              <div className="text-sm font-medium text-[#F4F4F8]">
                {isSpeaking
                  ? 'NexusAI is speaking…'
                  : isThinking
                  ? 'Thinking…'
                  : isListening
                  ? 'Listening — speak naturally'
                  : 'Tap the mic to start talking'}
              </div>
              {cameraEnabled && (
                <div className="text-[11px] text-emerald-300">Camera sharing active for visual questions</div>
              )}
            </div>

            {/* Optional Voluntary Camera Preview */}
            {cameraEnabled && stream && (
              <div className="w-48 aspect-video rounded-2xl overflow-hidden border border-white/15 bg-black shadow-lg">
                <video ref={videoRef} autoPlay muted playsInline className="w-full h-full object-cover scale-x-[-1]" />
              </div>
            )}
          </div>

          {/* Live Transcript Thread */}
          <div className="space-y-2.5">
            {messages.map((m, idx) => (
              <div
                key={idx}
                className={`p-3.5 rounded-2xl border text-sm leading-relaxed ${
                  m.role === 'user'
                    ? 'ml-8 bg-[#9D5CFF]/[0.12] border-[#9D5CFF]/25 text-[#F4F4F8]'
                    : 'mr-8 bg-[#101016]/90 border-white/[0.08] text-[#E4E4EF]'
                }`}
              >
                <div className="text-[10px] uppercase tracking-wider font-semibold text-[#9393A8] mb-1">
                  {m.role === 'user' ? `You${m.had_camera_frame ? ' · 📷' : ''}` : 'NexusAI'}
                </div>
                {m.content}
              </div>
            ))}
            {(liveUserDraft || interimText) && (
              <div className="ml-8 p-3.5 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 text-sm text-[#F4F4F8]">
                <span>{liveUserDraft}</span>
                {interimText && <span className="text-[#42D9FF] italic"> {interimText}</span>}
              </div>
            )}
            {streamingReply && (
              <div className="mr-8 p-3.5 rounded-2xl border border-[#8B5CF6]/30 bg-[#101016] text-sm text-[#E4E4EF]">
                <div className="text-[10px] uppercase tracking-wider font-semibold text-[#B484FF] mb-1">NexusAI</div>
                {streamingReply}
              </div>
            )}
            <div ref={msgEndRef} />
          </div>

          {/* Optional Quick Text Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage(manualText, { attachCamera: cameraEnabled });
            }}
            className="flex items-center gap-2 pt-1"
          >
            <input
              value={manualText}
              onChange={(e) => setManualText(e.target.value)}
              placeholder="Or type a message to Nexus Live…"
              className="flex-1 h-10 px-4 rounded-xl bg-[#101016] border border-white/10 text-xs text-[#F4F4F8] focus:outline-none focus:border-[#8B5CF6]"
            />
            <button
              type="submit"
              disabled={!manualText.trim() || isThinking}
              className="h-10 px-4 rounded-xl text-white text-xs font-semibold disabled:opacity-40 inline-flex items-center gap-1.5"
              style={{ background: 'linear-gradient(135deg, #8B5CF6, #2C64ED)' }}
            >
              <Send className="w-3.5 h-3.5" /> Send
            </button>
          </form>
        </div>
      </div>

      {/* Pinned Always-Visible Control Dock */}
      <div className="interview-dock-footer">
        <div className="max-w-4xl mx-auto flex justify-center">
          <div className="interview-control-dock">
            <button
              type="button"
              onClick={() => (micEnabled ? stopMic() : startMic())}
              className={`interview-control-button ${micEnabled ? 'active-accent' : ''}`}
              title={micEnabled ? 'Stop microphone' : 'Start talking'}
              aria-label={micEnabled ? 'Stop microphone' : 'Start talking'}
            >
              {micEnabled ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={toggleCamera}
              className={`interview-control-button ${cameraEnabled ? 'active-accent' : ''}`}
              title={cameraEnabled ? 'Turn off camera' : 'Share camera'}
              aria-label={cameraEnabled ? 'Turn off camera' : 'Share camera'}
            >
              {cameraEnabled ? <Camera className="w-4 h-4" /> : <CameraOff className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={() => setSpeakerMuted((v) => !v)}
              className={`interview-control-button ${speakerMuted ? 'active-danger' : ''}`}
              title={speakerMuted ? 'Unmute AI voice' : 'Mute AI voice'}
              aria-label={speakerMuted ? 'Unmute AI voice' : 'Mute AI voice'}
            >
              {speakerMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={() => setAutoSend((v) => !v)}
              className={`h-9 px-3 rounded-full border text-[11px] font-medium transition ${
                autoSend ? 'bg-[#8B5CF6]/20 border-[#8B5CF6]/45 text-[#D4BBFF]' : 'bg-white/[0.04] border-white/10 text-[#9393A8]'
              }`}
              title="Toggle automatic turn-taking after speaking"
            >
              Auto-turn: {autoSend ? 'ON' : 'OFF'}
            </button>

            <button
              type="button"
              onClick={() => interruptRef.current?.interrupt()}
              disabled={!isSpeaking && !isThinking}
              className="h-9 px-3 rounded-full border border-amber-400/35 bg-amber-500/15 text-amber-200 text-[11px] font-medium inline-flex items-center gap-1 disabled:opacity-35"
            >
              <Hand className="w-3.5 h-3.5" /> Interrupt
            </button>

            <button
              type="button"
              onClick={() => {
                if (liveState === LIVE_STATES.PAUSED) {
                  pausedRef.current=false;
                  recRef.current?.start();
                  setLiveState(micEnabled ? LIVE_STATES.LISTENING : LIVE_STATES.READY);
                } else {
                  pausedRef.current=true;
                  recRef.current?.abort();
                  clearTimeout(silenceTimerRef.current);
                  speechQueueRef.current?.stop();
                  setLiveState(LIVE_STATES.PAUSED);
                }
              }}
              className="interview-control-button"
              title="Pause / Resume"
              aria-label="Pause or resume"
            >
              {liveState === LIVE_STATES.PAUSED ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
