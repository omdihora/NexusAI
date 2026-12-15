import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowUp,
  Bookmark,
  BookOpen,
  Bot,
  Brain,
  Check,
  Code2,
  Copy,
  Download,
  Edit3,
  FileText,
  FolderKanban,
  Globe,
  Mic,
  MicOff,
  Paperclip,
  PenLine,
  RefreshCw,
  Sparkles,
  Square,
  ThumbsDown,
  ThumbsUp,
  Volume2,
  VolumeX,
} from 'lucide-react';
import MarkdownView from '../components/MarkdownView';
import { useAuth } from '../context/AuthContext';
import { api, streamConversationMessage, uploadFile } from '../services/api';

const SUGGESTIONS = [
  { icon: PenLine, text: 'Write something creative' },
  { icon: Brain, text: 'Explain a complex topic' },
  { icon: Code2, text: 'Generate Python code' },
  { icon: FileText, text: 'Analyze a document' },
  { icon: Globe, text: 'Research a topic' },
  { icon: FolderKanban, text: 'Build a project' },
  { icon: Bot, text: 'Create an AI agent' },
  { icon: BookOpen, text: 'Help me study' },
];

function getGreeting(name) {
  const hour = new Date().getHours();
  const part = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  return `${part}, ${name || 'there'}. What would you like to explore today?`;
}

export default function ChatWorkspace({
  activeConvId,
  onConversationCreated,
  onConversationsRefresh,
  selectedProvider,
  selectedModel,
  prefillPrompt,
  onClearPrefill,
}) {
  const { user } = useAuth();
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [streamingMeta, setStreamingMeta] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [editingMsgId, setEditingMsgId] = useState(null);
  const [editDraft, setEditDraft] = useState('');
  const [copiedId, setCopiedId] = useState(null);
  const [speakingId, setSpeakingId] = useState(null);
  const [recording, setRecording] = useState(false);
  const [mode, setMode] = useState('chat'); // chat | concise | deep

  const endRef = useRef(null);
  const textareaRef = useRef(null);
  const abortRef = useRef(null);
  const fileInputRef = useRef(null);
  const recognitionRef = useRef(null);
  const skipNextLoadRef = useRef(null);

  const greeting = useMemo(() => getGreeting(user?.name || user?.email?.split('@')[0]), [user]);

  useEffect(() => {
    if (prefillPrompt) {
      setText(prefillPrompt);
      onClearPrefill?.();
    }
  }, [prefillPrompt, onClearPrefill]);

  useEffect(() => {
    if (!activeConvId) {
      setMessages([]);
      setError('');
      return;
    }
    if (skipNextLoadRef.current === activeConvId) {
      skipNextLoadRef.current = null;
      return;
    }
    api(`conversations/${activeConvId}/`)
      .then((data) => {
        setMessages(data);
        setError('');
      })
      .catch((e) => setError(e.message));
  }, [activeConvId]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streamingText, busy]);

  const autoResize = () => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  };

  const sendPrompt = async (promptOverride = null) => {
    const raw = (promptOverride ?? text).trim();
    if (!raw || busy) return;
    const finalPrompt =
      mode === 'concise'
        ? `[Respond concisely]\n${raw}`
        : mode === 'deep'
        ? `[Provide deep step-by-step reasoning]\n${raw}`
        : raw;

    setBusy(true);
    setError('');
    setNotice('');
    setStreamingText('');
    setStreamingMeta(null);

    let convId = activeConvId;
    try {
      if (!convId) {
        const created = await api('conversations/', 'POST', {
          provider: selectedProvider,
          model_id: selectedModel,
        });
        convId = created.id;
        skipNextLoadRef.current = convId;
        onConversationCreated(convId);
        await onConversationsRefresh();
      }

      if (!promptOverride) setText('');
      const optimisticUser = { id: `tmp-${Date.now()}`, role: 'user', content: raw };
      setMessages((prev) => [...prev, optimisticUser]);

      const controller = new AbortController();
      abortRef.current = controller;

      let acc = '';
      await streamConversationMessage(
        convId,
        { message: finalPrompt, provider: selectedProvider, model_id: selectedModel },
        {
          onMeta: (m) => setStreamingMeta(m),
          onDelta: (delta) => {
            acc += delta;
            setStreamingText(acc);
          },
          onDone: (evt) => {
            setMessages((prev) => [
              ...prev.filter((x) => x.id !== optimisticUser.id),
              evt.user_message,
              evt.assistant_message,
            ]);
            setStreamingText('');
          },
        },
        controller.signal
      );
      await onConversationsRefresh();
    } catch (e) {
      if (e.name === 'AbortError') {
        setNotice('Generation stopped.');
      } else {
        setError(e.message);
      }
      setStreamingText('');
    } finally {
      abortRef.current = null;
      setBusy(false);
    }
  };

  const handleStop = () => {
    abortRef.current?.abort();
  };

  const handleFileAttach = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setNotice('');
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('external_ai_consent', 'false');
      const doc = await uploadFile('knowledge/documents/', fd);
      setNotice(`Uploaded "${doc.filename}" (${doc.chunk_count} chunks) to Knowledge Base. Enable consent in Knowledge Base to query with AI.`);
    } catch (err) {
      setError(err.message);
    } finally {
      e.target.value = '';
    }
  };

  const toggleVoiceInput = () => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      setError('Speech recognition is not supported in this browser.');
      return;
    }
    if (recording) {
      recognitionRef.current?.stop();
      setRecording(false);
      return;
    }
    setNotice('Browser speech recognition may send audio to your browser vendor speech service.');
    const rec = new SR();
    rec.lang = 'en-US';
    rec.interimResults = true;
    rec.onresult = (event) => {
      const transcript = Array.from(event.results)
        .map((r) => r[0].transcript)
        .join(' ');
      setText(transcript);
    };
    rec.onerror = () => setRecording(false);
    rec.onend = () => setRecording(false);
    recognitionRef.current = rec;
    rec.start();
    setRecording(true);
  };

  const toggleSpeak = (msg) => {
    if (!window.speechSynthesis) return;
    if (speakingId === msg.id) {
      window.speechSynthesis.cancel();
      setSpeakingId(null);
      return;
    }
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(msg.content);
    utter.onend = () => setSpeakingId(null);
    setSpeakingId(msg.id);
    window.speechSynthesis.speak(utter);
  };

  const handleFeedback = async (msg, val) => {
    if (!activeConvId || typeof msg.id !== 'number') return;
    try {
      const updated = await api(`conversations/${activeConvId}/messages/${msg.id}/`, 'PATCH', {
        feedback: msg.feedback === val ? 0 : val,
      });
      setMessages((prev) => prev.map((m) => (m.id === msg.id ? updated : m)));
    } catch (e) {
      setError(e.message);
    }
  };

  const handleRegenerate = async (msg) => {
    if (!activeConvId || typeof msg.id !== 'number' || busy) return;
    setBusy(true);
    setError('');
    try {
      const newMsg = await api(`conversations/${activeConvId}/messages/${msg.id}/`, 'POST', {
        provider: selectedProvider,
        model_id: selectedModel,
      });
      const reloaded = await api(`conversations/${activeConvId}/`);
      setMessages(reloaded.length ? reloaded : [newMsg]);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveEdit = async (msg) => {
    if (!activeConvId || typeof msg.id !== 'number') return;
    setBusy(true);
    setError('');
    try {
      await api(`conversations/${activeConvId}/messages/${msg.id}/`, 'PATCH', { content: editDraft });
      setEditingMsgId(null);
      const newMsg = await api(`conversations/${activeConvId}/messages/${msg.id}/`, 'POST', {
        provider: selectedProvider,
        model_id: selectedModel,
      });
      const reloaded = await api(`conversations/${activeConvId}/`);
      setMessages(reloaded.length ? reloaded : [newMsg]);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveResponse = async (msg) => {
    try {
      await api('saved-responses/', 'POST', {
        conversation_id: activeConvId,
        title: msg.content.slice(0, 60) || 'Saved AI response',
        content: msg.content,
        model: msg.model || '',
      });
      setNotice('Response saved to Saved Responses.');
    } catch (e) {
      setError(e.message);
    }
  };

  const handleExportMarkdown = () => {
    const md = messages
      .map((m) => `### ${m.role === 'user' ? 'You' : `Nexus AI (${m.model || ''})`}\n\n${m.content}\n`)
      .join('\n---\n\n');
    const blob = new Blob([md], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nexus-chat-${activeConvId || 'draft'}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex-1 flex flex-col min-h-0">
      <div className="flex-1 overflow-y-auto px-4 sm:px-8 py-6">
        <div className="max-w-3xl mx-auto space-y-5">
          {messages.length === 0 && !streamingText ? (
            <motion.div
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              className="py-10 text-center space-y-8"
            >
              <div className="w-16 h-16 mx-auto rounded-2xl bg-gradient-to-br from-violet-500/25 to-cyan-500/20 border border-violet-500/30 flex items-center justify-center text-violet-400 shadow-xl shadow-violet-500/15 animate-nexus-float">
                <Sparkles className="w-8 h-8" />
              </div>
              <div className="space-y-2">
                <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">{greeting}</h1>
                <p className="text-sm nexus-muted">
                  Choose a verified free model or let Auto Select route your request automatically.
                </p>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-left">
                {SUGGESTIONS.map((s) => {
                  const Icon = s.icon;
                  return (
                    <button
                      key={s.text}
                      type="button"
                      onClick={() => {
                        setText(s.text);
                        textareaRef.current?.focus();
                      }}
                      className="p-3.5 rounded-2xl nexus-card border hover:border-violet-500/60 hover:-translate-y-0.5 transition space-y-2"
                    >
                      <Icon className="w-4 h-4 text-violet-400" />
                      <div className="text-xs font-medium">{s.text}</div>
                    </button>
                  );
                })}
              </div>
            </motion.div>
          ) : (
            <>
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={handleExportMarkdown}
                  className="text-xs nexus-muted hover:text-violet-400 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-[var(--border-color)]"
                >
                  <Download className="w-3.5 h-3.5" /> Export Markdown
                </button>
              </div>

              {messages.map((m) => (
                <article
                  key={m.id}
                  className={`rounded-2xl p-4 sm:p-5 border ${
                    m.role === 'user'
                      ? 'ml-6 sm:ml-16 bg-violet-500/10 border-violet-500/25'
                      : 'mr-2 sm:mr-8 nexus-card'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-2 text-[11px] nexus-muted">
                    <span className="font-semibold uppercase tracking-wider">
                      {m.role === 'user' ? 'You' : `Nexus AI · ${m.model || 'Free'}`}
                    </span>
                    {m.routing_info?.reason && (
                      <span className="px-2 py-0.5 rounded-full bg-cyan-500/10 text-cyan-400 border border-cyan-500/20 truncate max-w-[260px]" title={m.routing_info.reason}>
                        Routed: {m.routing_info.category}
                      </span>
                    )}
                  </div>

                  {editingMsgId === m.id ? (
                    <div className="space-y-2">
                      <textarea
                        value={editDraft}
                        onChange={(e) => setEditDraft(e.target.value)}
                        rows={3}
                        className="w-full p-2.5 rounded-xl nexus-surface border text-sm"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => handleSaveEdit(m)}
                          className="px-3 py-1.5 rounded-lg bg-violet-600 text-white text-xs font-medium"
                        >
                          Save & Regenerate
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingMsgId(null)}
                          className="px-3 py-1.5 rounded-lg border border-[var(--border-color)] text-xs"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <MarkdownView content={m.content} />
                  )}

                  <div className="flex flex-wrap items-center gap-2 mt-3 pt-2 border-t border-[var(--border-color)]/60 text-xs nexus-muted">
                    <button
                      type="button"
                      onClick={async () => {
                        await navigator.clipboard.writeText(m.content);
                        setCopiedId(m.id);
                        setTimeout(() => setCopiedId(null), 1500);
                      }}
                      className="inline-flex items-center gap-1 hover:text-violet-400"
                    >
                      {copiedId === m.id ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                      Copy
                    </button>

                    {m.role === 'user' && typeof m.id === 'number' && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingMsgId(m.id);
                          setEditDraft(m.content);
                        }}
                        className="inline-flex items-center gap-1 hover:text-violet-400"
                      >
                        <Edit3 className="w-3.5 h-3.5" /> Edit
                      </button>
                    )}

                    {m.role === 'assistant' && typeof m.id === 'number' && (
                      <>
                        <button type="button" onClick={() => handleRegenerate(m)} className="inline-flex items-center gap-1 hover:text-violet-400">
                          <RefreshCw className="w-3.5 h-3.5" /> Regenerate
                        </button>
                        <button
                          type="button"
                          onClick={() => handleFeedback(m, 1)}
                          className={`inline-flex items-center gap-1 ${m.feedback === 1 ? 'text-emerald-400' : 'hover:text-emerald-400'}`}
                        >
                          <ThumbsUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleFeedback(m, -1)}
                          className={`inline-flex items-center gap-1 ${m.feedback === -1 ? 'text-rose-400' : 'hover:text-rose-400'}`}
                        >
                          <ThumbsDown className="w-3.5 h-3.5" />
                        </button>
                        <button type="button" onClick={() => handleSaveResponse(m)} className="inline-flex items-center gap-1 hover:text-violet-400">
                          <Bookmark className="w-3.5 h-3.5" /> Save
                        </button>
                        <button type="button" onClick={() => toggleSpeak(m)} className="inline-flex items-center gap-1 hover:text-cyan-400">
                          {speakingId === m.id ? <VolumeX className="w-3.5 h-3.5 text-cyan-400" /> : <Volume2 className="w-3.5 h-3.5" />}
                          {speakingId === m.id ? 'Stop' : 'Speak'}
                        </button>
                      </>
                    )}
                  </div>
                </article>
              ))}

              {(busy || streamingText) && (
                <article className="mr-2 sm:mr-8 rounded-2xl p-4 sm:p-5 nexus-card border border-violet-500/40">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-violet-400 mb-2">
                    Nexus AI · {streamingMeta ? `${streamingMeta.provider} · ${streamingMeta.model}` : 'Thinking…'}
                  </div>
                  {streamingText ? (
                    <MarkdownView content={streamingText} />
                  ) : (
                    <div className="space-y-2 animate-pulse">
                      <div className="h-3 bg-violet-500/20 rounded w-3/4" />
                      <div className="h-3 bg-violet-500/15 rounded w-1/2" />
                    </div>
                  )}
                </article>
              )}
            </>
          )}
          <div ref={endRef} />
        </div>
      </div>

      {/* Composer */}
      <div className="px-4 sm:px-8 pb-4 pt-2">
        <div className="max-w-3xl mx-auto space-y-2">
          {error && (
            <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs flex items-center justify-between gap-3">
              <span>{error}</span>
              <button
                type="button"
                onClick={() => sendPrompt(messages[messages.length - 1]?.role === 'user' ? messages[messages.length - 1].content : null)}
                className="px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-white shrink-0"
              >
                Retry
              </button>
            </div>
          )}
          {notice && (
            <div className="p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs">
              {notice}
            </div>
          )}

          <div className="rounded-2xl nexus-card border border-[var(--border-color)] focus-within:border-violet-500 p-2.5 shadow-xl">
            <textarea
              ref={textareaRef}
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                autoResize();
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  sendPrompt();
                }
              }}
              placeholder="Ask Nexus anything… (Enter to send, Shift+Enter for new line)"
              rows={2}
              className="w-full bg-transparent resize-none focus:outline-none text-sm px-2 py-1 max-h-44"
            />

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--border-color)]/60">
              <div className="flex items-center gap-1.5">
                <input ref={fileInputRef} type="file" accept=".pdf,.txt,.docx,.csv,.json,.md" className="hidden" onChange={handleFileAttach} />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="p-2 rounded-xl hover:bg-violet-500/10 nexus-muted hover:text-violet-400 transition"
                  title="Attach document to Knowledge Base"
                  aria-label="Attach file"
                >
                  <Paperclip className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={toggleVoiceInput}
                  className={`p-2 rounded-xl transition ${recording ? 'bg-rose-500/20 text-rose-400' : 'hover:bg-violet-500/10 nexus-muted hover:text-violet-400'}`}
                  title="Voice input"
                  aria-label="Voice input"
                >
                  {recording ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                </button>
                {recording && (
                  <div className="flex items-center gap-0.5 px-2" aria-label="Recording waveform">
                    {[0, 1, 2, 3].map((b) => (
                      <span
                        key={b}
                        className="w-1 h-4 rounded-full bg-rose-400"
                        style={{ animation: `nexus-pulse-bar 0.7s ease-in-out ${b * 0.12}s infinite` }}
                      />
                    ))}
                  </div>
                )}
                <select
                  value={mode}
                  onChange={(e) => setMode(e.target.value)}
                  className="text-xs px-2 py-1 rounded-lg nexus-surface border"
                  aria-label="AI response mode"
                >
                  <option value="chat">Standard</option>
                  <option value="concise">Concise</option>
                  <option value="deep">Deep Reasoning</option>
                </select>
              </div>

              {busy ? (
                <button
                  type="button"
                  onClick={handleStop}
                  className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-medium inline-flex items-center gap-1.5"
                >
                  <Square className="w-3.5 h-3.5" /> Stop
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!text.trim()}
                  onClick={() => sendPrompt()}
                  className="p-2.5 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 text-white disabled:opacity-40 transition"
                  aria-label="Send message"
                >
                  <ArrowUp className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          <p className="text-[11px] text-center nexus-muted">
            Zero-cost strict policy active. Free provider rate limits apply; Nexus never switches to paid models automatically.
          </p>
        </div>
      </div>
    </div>
  );
}
