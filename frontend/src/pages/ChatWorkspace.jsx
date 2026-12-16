import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowUp,
  BarChart3,
  Bookmark,
  BookOpen,
  Bot,
  Brain,
  Check,
  Code2,
  Copy,
  Download,
  Edit3,
  Eye,
  FileCode2,
  FileSpreadsheet,
  FileText,
  FolderKanban,
  Globe,
  Image as ImageIcon,
  Languages,
  Loader2,
  Mic,
  MicOff,
  Paperclip,
  PenLine,
  Presentation,
  RefreshCw,
  ScanText,
  Sparkles,
  Square,
  ThumbsDown,
  ThumbsUp,
  UploadCloud,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import LanguageSelector from '../components/LanguageSelector';
import MarkdownView from '../components/MarkdownView';
import WebSearchResults from '../components/WebSearchResults';
import { useAuth } from '../context/AuthContext';
import { api, resolveApiUrl, streamConversationMessage, uploadFile } from '../services/api';
import { detectSpeechLang, getLanguageInfo } from '../utils/languages';

const ACCEPTED_EXTENSIONS = new Set([
  'jpg', 'jpeg', 'png', 'webp', 'heic', 'gif',
  'pdf', 'docx', 'pptx', 'xlsx', 'csv', 'txt', 'json', 'md',
  'py', 'js', 'jsx', 'ts', 'tsx', 'java', 'c', 'cpp', 'h', 'hpp', 'cs',
  'go', 'rs', 'rb', 'php', 'sql', 'html', 'htm', 'css', 'scss', 'yaml',
  'yml', 'xml', 'sh', 'bash', 'ps1', 'r', 'kt', 'swift', 'dart', 'toml', 'ini',
]);

const ACCEPT_ATTR = Array.from(ACCEPTED_EXTENSIONS).map((e) => `.${e}`).join(',');

function formatBytes(n = 0) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

function attachmentIcon(kind) {
  if (kind === 'image') return ImageIcon;
  if (kind === 'spreadsheet') return FileSpreadsheet;
  if (kind === 'presentation') return Presentation;
  if (kind === 'code') return FileCode2;
  return FileText;
}

const SUGGESTIONS = [
  { icon: PenLine, key: 'creative', text: 'Write something creative' },
  { icon: Brain, key: 'explain', text: 'Explain a complex topic' },
  { icon: Code2, key: 'python', text: 'Generate Python code' },
  { icon: FileText, key: 'document', text: 'Analyze a document' },
  { icon: Globe, key: 'research', text: 'Research a topic' },
  { icon: FolderKanban, key: 'project', text: 'Build a project' },
  { icon: Bot, key: 'agent', text: 'Create an AI agent' },
  { icon: BookOpen, key: 'study', text: 'Help me study' },
];

export default function ChatWorkspace({
  activeConvId,
  onConversationCreated,
  onConversationsRefresh,
  selectedProvider,
  selectedModel,
  responseLanguage = 'auto',
  onChangeResponseLanguage,
  prefillPrompt,
  onClearPrefill,
}) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const hour = new Date().getHours();
  const greetingKey = hour < 12 ? 'chat.greetingMorning' : hour < 18 ? 'chat.greetingAfternoon' : 'chat.greetingEvening';
  const greeting = t(greetingKey, {
    name: user?.name || user?.email?.split('@')[0] || t('chat.defaultName', 'there'),
  });
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [streamingMeta, setStreamingMeta] = useState(null);
  const [searchStatus, setSearchStatus] = useState(null);
  const [searchMode, setSearchMode] = useState(() => localStorage.getItem('nexus_search_mode') || 'auto');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [editingMsgId, setEditingMsgId] = useState(null);
  const [editDraft, setEditDraft] = useState('');
  const [copiedId, setCopiedId] = useState(null);
  const [speakingId, setSpeakingId] = useState(null);
  const [recording, setRecording] = useState(false);
  const [mode, setMode] = useState('chat'); // chat | concise | deep
  const [stagedFiles, setStagedFiles] = useState([]);
  const [convAttachments, setConvAttachments] = useState([]);
  const [dragActive, setDragActive] = useState(false);
  const [inspectAtt, setInspectAtt] = useState(null);
  const [inspectFull, setInspectFull] = useState(null);
  const [inspectLoading, setInspectLoading] = useState(false);
  const [translationsByMsg, setTranslationsByMsg] = useState({});
  const [translatingId, setTranslatingId] = useState(null);
  const [translatePickerId, setTranslatePickerId] = useState(null);

  const endRef = useRef(null);
  const textareaRef = useRef(null);
  const abortRef = useRef(null);
  const fileInputRef = useRef(null);
  const recognitionRef = useRef(null);
  const skipNextLoadRef = useRef(null);
  const dragDepthRef = useRef(0);
  const lastFailedFilesRef = useRef(null);
  const lastFailedPromptRef = useRef(null);

  useEffect(() => {
    if (prefillPrompt) {
      setText(prefillPrompt);
      onClearPrefill?.();
    }
  }, [prefillPrompt, onClearPrefill]);

  useEffect(() => {
    if (!activeConvId) {
      setMessages([]);
      setConvAttachments([]);
      setStagedFiles([]);
      setError('');
      return;
    }
    if (skipNextLoadRef.current === activeConvId) {
      skipNextLoadRef.current = null;
      return;
    }
    Promise.all([
      api(`conversations/${activeConvId}/`),
      api(`conversations/${activeConvId}/attachments/`).catch(() => []),
    ])
      .then(([data, atts]) => {
        setMessages(data);
        setConvAttachments(Array.isArray(atts) ? atts : []);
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

  const readyStaged = stagedFiles.filter((f) => f.status === 'ready' && f.serverId);
  const uploadingAny = stagedFiles.some((f) => f.status === 'uploading' || f.status === 'processing');

  const ensureConversation = async () => {
    if (activeConvId) return activeConvId;
    const created = await api('conversations/', 'POST', {
      provider: selectedProvider,
      model_id: selectedModel,
    });
    skipNextLoadRef.current = created.id;
    onConversationCreated(created.id);
    await onConversationsRefresh();
    return created.id;
  };

  const processFilesBatch = async (fileList) => {
    const incoming = Array.from(fileList || []);
    if (!incoming.length) return;
    setError('');
    setNotice('');

    const validFiles = [];
    for (const file of incoming) {
      const ext = (file.name.split('.').pop() || '').toLowerCase();
      if (!ACCEPTED_EXTENSIONS.has(ext)) {
        setError(
          `Unsupported format ".${ext || 'unknown'}" for "${file.name}". Supported: JPG, JPEG, PNG, WEBP, HEIC, GIF, PDF, DOCX, PPTX, XLSX, CSV, TXT, JSON, and code files.`
        );
        return;
      }
      validFiles.push(file);
    }

    let convId;
    try {
      convId = await ensureConversation();
    } catch (e) {
      setError(e.message);
      return;
    }

    for (const file of validFiles) {
      const tempId = `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const isImg = file.type.startsWith('image/') || /\.(jpg|jpeg|png|webp|gif|heic)$/i.test(file.name);
      const localPreview = isImg && !/\.heic$/i.test(file.name) ? URL.createObjectURL(file) : null;

      setStagedFiles((prev) => [
        ...prev,
        {
          tempId,
          filename: file.name,
          file_size: file.size,
          kind: isImg ? 'image' : 'document',
          localPreview,
          progress: 0,
          status: 'uploading',
        },
      ]);

      try {
        const fd = new FormData();
        fd.append('files', file);
        const uploadedList = await uploadFile(`conversations/${convId}/attachments/`, fd, (pct) => {
          setStagedFiles((prev) =>
            prev.map((item) =>
              item.tempId === tempId
                ? {
                    ...item,
                    progress: pct,
                    status: pct >= 100 ? 'processing' : 'uploading',
                  }
                : item
            )
          );
        });
        const serverAtt = Array.isArray(uploadedList) ? uploadedList[0] : uploadedList;
        setStagedFiles((prev) =>
          prev.map((item) =>
            item.tempId === tempId
              ? {
                  ...item,
                  ...serverAtt,
                  serverId: serverAtt.id,
                  progress: 100,
                  status: 'ready',
                }
              : item
          )
        );
        setConvAttachments((prev) => [...prev.filter((a) => a.id !== serverAtt.id), serverAtt]);
        lastFailedFilesRef.current = null;
      } catch (err) {
        lastFailedFilesRef.current = [file];
        setStagedFiles((prev) => prev.filter((item) => item.tempId !== tempId));
        if (localPreview) URL.revokeObjectURL(localPreview);
        setError(err.message);
      }
    }
  };

  const handleRemoveStaged = async (item) => {
    setStagedFiles((prev) => prev.filter((x) => x.tempId !== item.tempId));
    if (item.localPreview) URL.revokeObjectURL(item.localPreview);
    if (item.serverId && activeConvId) {
      try {
        await api(`conversations/${activeConvId}/attachments/${item.serverId}/`, 'DELETE');
        setConvAttachments((prev) => prev.filter((a) => a.id !== item.serverId));
      } catch {
        // ignore if already deleted
      }
    }
  };

  const openInspector = async (att) => {
    setInspectAtt(att);
    setInspectFull(null);
    const convId = activeConvId;
    if (!convId || !att?.id) return;
    setInspectLoading(true);
    try {
      const detail = await api(`conversations/${convId}/attachments/${att.id}/`);
      setInspectFull(detail);
    } catch {
      // show summary metadata if fetch fails
    } finally {
      setInspectLoading(false);
    }
  };

  const sendPrompt = async (promptOverride = null) => {
    const raw = (promptOverride ?? text).trim();
    const attachmentIds = promptOverride ? [] : readyStaged.map((a) => a.serverId);
    if ((!raw && attachmentIds.length === 0) || busy || uploadingAny) return;
    const finalPrompt = !raw
      ? ''
      : mode === 'concise'
      ? `[Respond concisely]\n${raw}`
      : mode === 'deep'
      ? `[Provide deep step-by-step reasoning]\n${raw}`
      : raw;

    setBusy(true);
    setError('');
    setNotice('');
    setStreamingText('');
    setStreamingMeta(null);
    setSearchStatus(null);

    let convId = activeConvId;
    try {
      if (!convId) {
        convId = await ensureConversation();
      }

      const sentAttachmentsSnapshot = promptOverride ? [] : [...readyStaged];
      if (!promptOverride) {
        setText('');
        setStagedFiles([]);
      }
      const optimisticUser = {
        id: `tmp-${Date.now()}`,
        role: 'user',
        content: raw || `Analyze ${sentAttachmentsSnapshot.length} attached file(s).`,
        attachments: sentAttachmentsSnapshot,
      };
      setMessages((prev) => [...prev, optimisticUser]);

      const controller = new AbortController();
      abortRef.current = controller;

      let acc = '';
      await streamConversationMessage(
        convId,
        {
          message: finalPrompt,
          attachment_ids: attachmentIds,
          provider: selectedProvider,
          model_id: selectedModel,
          target_language: responseLanguage,
          search_mode: searchMode,
        },
        {
          onStatus: (st) => setSearchStatus(st),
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
            setSearchStatus(null);
          },
        },
        controller.signal
      );
      await onConversationsRefresh();
      lastFailedPromptRef.current = null;
    } catch (e) {
      if (e.name === 'AbortError') {
        setNotice('Generation stopped.');
      } else {
        lastFailedPromptRef.current = raw;
        setError(e.message);
      }
      setStreamingText('');
      setSearchStatus(null);
    } finally {
      abortRef.current = null;
      setBusy(false);
    }
  };

  const handleRetry = async () => {
    setError('');
    if (lastFailedFilesRef.current?.length) {
      const files = lastFailedFilesRef.current;
      lastFailedFilesRef.current = null;
      await processFilesBatch(files);
      return;
    }
    if (lastFailedPromptRef.current !== null) {
      const p = lastFailedPromptRef.current;
      lastFailedPromptRef.current = null;
      await sendPrompt(p);
      return;
    }
    if (text.trim() || readyStaged.length > 0) {
      await sendPrompt();
      return;
    }
    if (activeConvId) {
      try {
        const [data, atts] = await Promise.all([
          api(`conversations/${activeConvId}/`),
          api(`conversations/${activeConvId}/attachments/`).catch(() => []),
        ]);
        setMessages(data);
        setConvAttachments(Array.isArray(atts) ? atts : []);
      } catch (e) {
        setError(e.message);
      }
      return;
    }
    try {
      await api('auth/bootstrap/');
      await onConversationsRefresh();
    } catch (e) {
      setError(e.message);
    }
  };

  const handleStop = () => {
    abortRef.current?.abort();
  };

  const handleFileAttach = async (e) => {
    const files = e.target.files;
    if (files?.length) {
      await processFilesBatch(files);
    }
    e.target.value = '';
  };

  const handlePaste = async (e) => {
    const items = Array.from(e.clipboardData?.items || []);
    const imageFiles = [];
    for (const item of items) {
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const blob = item.getAsFile();
        if (blob) {
          const ext = (blob.type.split('/')[1] || 'png').replace('jpeg', 'jpg');
          imageFiles.push(new File([blob], `clipboard-${Date.now()}.${ext}`, { type: blob.type }));
        }
      }
    }
    if (imageFiles.length) {
      e.preventDefault();
      await processFilesBatch(imageFiles);
    }
  };

  const toggleVoiceInput = () => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      setError(t('chat.voiceUnsupported', 'Speech recognition is not supported in this browser.'));
      return;
    }
    if (recording) {
      recognitionRef.current?.stop();
      setRecording(false);
      return;
    }
    setNotice(t('chat.voiceNotice', 'Browser speech recognition may send audio to your browser vendor speech service.'));
    const rec = new SR();
    const detectedRecLang = detectSpeechLang(text, responseLanguage, user?.preferences?.language || 'en');
    rec.lang = detectedRecLang;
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
    const translated = translationsByMsg[msg.id];
    const spokenText = translated?.active ? translated.text : msg.content;
    const langCode = translated?.active
      ? translated.langCode
      : msg.routing_info?.target_language || responseLanguage;
    const bcp47 = detectSpeechLang(spokenText, langCode, user?.preferences?.language || 'en');
    const utter = new SpeechSynthesisUtterance(spokenText);
    utter.lang = bcp47;
    const voices = window.speechSynthesis.getVoices?.() || [];
    const prefix = bcp47.split('-')[0].toLowerCase();
    const match = voices.find((v) => v.lang?.toLowerCase() === bcp47.toLowerCase())
      || voices.find((v) => v.lang?.toLowerCase().startsWith(prefix));
    if (match) utter.voice = match;
    utter.onend = () => setSpeakingId(null);
    setSpeakingId(msg.id);
    window.speechSynthesis.speak(utter);
  };

  const handleTranslateMessage = async (msg, targetCode) => {
    if (!targetCode || targetCode === 'auto' || !msg?.content) return;
    setTranslatingId(msg.id);
    setTranslatePickerId(null);
    setError('');
    try {
      const res = await api('translate/', 'POST', {
        text: msg.content,
        target_language: targetCode,
        provider: selectedProvider,
        model_id: selectedModel,
      });
      setTranslationsByMsg((prev) => ({
        ...prev,
        [msg.id]: {
          text: res.translated_text,
          langCode: res.target_language?.code || targetCode,
          langName: res.target_language?.name || getLanguageInfo(targetCode).name,
          rtl: Boolean(res.rtl),
          active: true,
        },
      }));
    } catch (err) {
      setError(err.message);
    } finally {
      setTranslatingId(null);
    }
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
        target_language: responseLanguage,
        search_mode: searchMode,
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
        target_language: responseLanguage,
        search_mode: searchMode,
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
      setNotice(t('chat.savedNotice', 'Response saved to Saved Responses.'));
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
    <div
      className="flex-1 flex flex-col min-h-0 relative"
      onDragEnter={(e) => {
        e.preventDefault();
        dragDepthRef.current += 1;
        setDragActive(true);
      }}
      onDragOver={(e) => {
        e.preventDefault();
      }}
      onDragLeave={(e) => {
        e.preventDefault();
        dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
        if (dragDepthRef.current === 0) setDragActive(false);
      }}
      onDrop={async (e) => {
        e.preventDefault();
        dragDepthRef.current = 0;
        setDragActive(false);
        if (e.dataTransfer?.files?.length) {
          await processFilesBatch(e.dataTransfer.files);
        }
      }}
    >
      {dragActive && (
        <div className="absolute inset-3 z-40 rounded-3xl border-2 border-dashed border-violet-400 bg-violet-950/75 backdrop-blur-md flex flex-col items-center justify-center text-center p-6 pointer-events-none">
          <UploadCloud className="w-12 h-12 text-cyan-300 mb-3 animate-bounce" />
          <div className="text-lg font-semibold text-white">{t('chat.dropTitle', 'Drop files to analyze with Nexus Multimodal AI')}</div>
          <div className="text-xs text-slate-300 mt-1 max-w-md">
            {t('chat.dropSubtitle', 'Images (JPG, PNG, WEBP, HEIC, GIF), PDFs (including scanned), Word, PowerPoint, Excel, CSV, JSON, and Code files.')}
          </div>
        </div>
      )}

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
                  {t('chat.welcomeSub', 'Choose a verified free model or let Auto Select route your request automatically.')}
                </p>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-left">
                {SUGGESTIONS.map((s) => {
                  const Icon = s.icon;
                  const labelText = t(`chat.suggestions.${s.key}`, s.text);
                  return (
                    <button
                      key={s.key}
                      type="button"
                      onClick={() => {
                        setText(labelText);
                        textareaRef.current?.focus();
                      }}
                      className="p-3.5 rounded-2xl nexus-card border hover:border-violet-500/60 hover:-translate-y-0.5 transition space-y-2"
                    >
                      <Icon className="w-4 h-4 text-violet-400" />
                      <div className="text-xs font-medium">{labelText}</div>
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
                  <Download className="w-3.5 h-3.5" /> {t('chat.exportMarkdown', 'Export Markdown')}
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
                      {m.role === 'user' ? t('chat.you', 'You') : `Nexus AI · ${m.model || 'Free'}`}
                    </span>
                    <div className="flex items-center gap-1.5 flex-wrap justify-end">
                      {m.routing_info?.target_language_name && m.routing_info?.target_language !== 'en' && (
                        <span className="px-2 py-0.5 rounded-full bg-violet-500/15 text-violet-300 border border-violet-500/25">
                          {m.routing_info.target_language_name}
                        </span>
                      )}
                      {m.role === 'assistant' && m.routing_info?.web_search_used && (
                        <span
                          className={`px-2 py-0.5 rounded-full border inline-flex items-center gap-1 ${
                            (m.citations || []).some((c) => c.type === 'web' || c.url)
                              ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                              : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                          }`}
                          title={
                            (m.routing_info.search_queries || []).length
                              ? `Queries: ${m.routing_info.search_queries.join(' | ')}`
                              : 'Live internet search'
                          }
                        >
                          <span className={`w-1.5 h-1.5 rounded-full ${(m.citations || []).some((c) => c.type === 'web' || c.url) ? 'bg-emerald-400' : 'bg-amber-400'}`} />
                          {(m.citations || []).filter((c) => c.type === 'web' || c.url).length > 0
                            ? `${m.routing_info.search_cache_hit ? 'Cached Web' : 'Live Web'} · ${(m.routing_info.search_providers || ['web']).join('+')}`
                            : 'Web Search: 0 results'}
                        </span>
                      )}
                      {m.routing_info?.reason && (
                        <span className="px-2 py-0.5 rounded-full bg-cyan-500/10 text-cyan-400 border border-cyan-500/20 truncate max-w-[260px]" title={m.routing_info.reason}>
                          {t('chat.routed', 'Routed: {{category}}', { category: m.routing_info.category })}
                        </span>
                      )}
                    </div>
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
                    <>
                      {Array.isArray(m.attachments) && m.attachments.length > 0 && (
                        <div className="flex flex-wrap gap-2 mb-3">
                          {m.attachments.map((att) => {
                            const Icon = attachmentIcon(att.kind);
                            const imgSrc = att.localPreview || resolveApiUrl(att.preview_url);
                            return (
                              <button
                                key={att.id || att.tempId || att.filename}
                                type="button"
                                onClick={() => att.id && openInspector(att)}
                                className="group flex items-center gap-2.5 p-2 rounded-xl border border-[var(--border-color)] nexus-surface hover:border-violet-500/60 transition text-left max-w-[260px]"
                              >
                                {imgSrc ? (
                                  <img
                                    src={imgSrc}
                                    alt={att.filename}
                                    className="w-11 h-11 rounded-lg object-cover border border-[var(--border-color)] shrink-0"
                                  />
                                ) : (
                                  <div className="w-10 h-10 rounded-lg bg-violet-500/15 text-violet-400 flex items-center justify-center shrink-0">
                                    <Icon className="w-5 h-5" />
                                  </div>
                                )}
                                <div className="min-w-0">
                                  <div className="text-xs font-medium truncate">{att.filename}</div>
                                  <div className="text-[10px] nexus-muted flex items-center gap-1.5 mt-0.5">
                                    <span>{formatBytes(att.file_size)}</span>
                                    {att.is_scanned && <span className="text-cyan-400">· Scanned OCR</span>}
                                    {att.kind === 'spreadsheet' && <span className="text-emerald-400">· Data</span>}
                                  </div>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      )}
                      {(() => {
                        const tr = translationsByMsg[m.id];
                        const showingTranslation = Boolean(tr?.active);
                        return (
                          <>
                            {showingTranslation && (
                              <div className="mb-2 flex items-center justify-between gap-2 px-2.5 py-1 rounded-lg bg-cyan-500/10 border border-cyan-500/25 text-[11px] text-cyan-300">
                                <span>Translated into {tr.langName}</span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setTranslationsByMsg((prev) => ({
                                      ...prev,
                                      [m.id]: { ...prev[m.id], active: false },
                                    }))
                                  }
                                  className="underline hover:text-white"
                                >
                                  Show original
                                </button>
                              </div>
                            )}
                            <MarkdownView
                              content={showingTranslation ? tr.text : m.content}
                              dir={showingTranslation ? (tr.rtl ? 'rtl' : 'ltr') : ''}
                              lang={showingTranslation ? tr.langCode : (m.routing_info?.target_language || '')}
                            />
                          </>
                        );
                      })()}
                      <WebSearchResults citations={m.citations} routingInfo={m.routing_info} />
                    </>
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
                      {copiedId === m.id ? t('common.copied', 'Copied') : t('common.copy', 'Copy')}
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
                        <Edit3 className="w-3.5 h-3.5" /> {t('common.edit', 'Edit')}
                      </button>
                    )}

                    {m.role === 'assistant' && typeof m.id === 'number' && (
                      <>
                        <button type="button" onClick={() => handleRegenerate(m)} className="inline-flex items-center gap-1 hover:text-violet-400">
                          <RefreshCw className="w-3.5 h-3.5" /> {t('chat.regenerate', 'Regenerate')}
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
                          <Bookmark className="w-3.5 h-3.5" /> {t('common.save', 'Save')}
                        </button>
                        <button type="button" onClick={() => toggleSpeak(m)} className="inline-flex items-center gap-1 hover:text-cyan-400">
                          {speakingId === m.id ? <VolumeX className="w-3.5 h-3.5 text-cyan-400" /> : <Volume2 className="w-3.5 h-3.5" />}
                          {speakingId === m.id ? t('common.stop', 'Stop') : t('chat.speak', 'Speak')}
                        </button>
                        <div className="relative inline-flex items-center gap-1">
                          {translationsByMsg[m.id] && !translationsByMsg[m.id].active ? (
                            <button
                              type="button"
                              onClick={() =>
                                setTranslationsByMsg((prev) => ({
                                  ...prev,
                                  [m.id]: { ...prev[m.id], active: true },
                                }))
                              }
                              className="inline-flex items-center gap-1 text-cyan-400 hover:underline"
                            >
                              <Languages className="w-3.5 h-3.5" /> {t('chat.viewTranslation', 'View {{lang}}', { lang: translationsByMsg[m.id].langName })}
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={translatingId === m.id}
                              onClick={() => setTranslatePickerId((prev) => (prev === m.id ? null : m.id))}
                              className="inline-flex items-center gap-1 hover:text-cyan-400 disabled:opacity-50"
                            >
                              {translatingId === m.id ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-400" />
                              ) : (
                                <Languages className="w-3.5 h-3.5" />
                              )}
                              {translatingId === m.id ? t('chat.translating', 'Translating…') : t('chat.translate', 'Translate')}
                            </button>
                          )}
                          {translatePickerId === m.id && (
                            <div className="absolute bottom-full left-0 mb-2 z-50 w-72 p-2.5 rounded-2xl nexus-card border border-[var(--border-color)] shadow-2xl space-y-2">
                              <div className="text-[11px] font-semibold">{t('chat.translateTo', 'Translate response to:')}</div>
                              <div className="flex flex-wrap gap-1">
                                {[
                                  ['hi', 'हिन्दी'],
                                  ['gu', 'ગુજરાતી'],
                                  ['en', 'English'],
                                  ['ar', 'العربية'],
                                  ['es', 'Español'],
                                  ['fr', 'Français'],
                                ].map(([code, lbl]) => (
                                  <button
                                    key={code}
                                    type="button"
                                    onClick={() => handleTranslateMessage(m, code)}
                                    className="px-2 py-1 rounded-lg nexus-surface border border-[var(--border-color)] hover:border-violet-500 text-[11px]"
                                  >
                                    {lbl}
                                  </button>
                                ))}
                              </div>
                              <LanguageSelector
                                includeAuto={false}
                                value="en"
                                onChange={(code) => handleTranslateMessage(m, code)}
                                label="Choose any target language"
                              />
                            </div>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                </article>
              ))}

              {(busy || streamingText) && (
                <article className="mr-2 sm:mr-8 rounded-2xl p-4 sm:p-5 nexus-card border border-violet-500/40">
                  <div className="flex items-center justify-between gap-2 mb-2 text-[11px] font-semibold uppercase tracking-wider text-violet-400">
                    <span className="flex items-center gap-2">
                      {searchStatus?.phase && (
                        <span className="inline-flex items-center gap-1 text-cyan-300">
                          <Loader2 className="w-3 h-3 animate-spin" /> {searchStatus.phase}
                        </span>
                      )}
                      <span>· {streamingMeta ? `${streamingMeta.provider} · ${streamingMeta.model}` : 'Nexus AI'}</span>
                    </span>
                    {streamingMeta?.language?.target?.code && streamingMeta.language.target.code !== 'en' && (
                      <span className="px-2 py-0.5 rounded-full bg-cyan-500/10 text-cyan-400 border border-cyan-500/20 normal-case font-medium">
                        {streamingMeta.language.target.name}
                      </span>
                    )}
                  </div>
                  {searchStatus?.queries?.length > 0 && !streamingText && (
                    <div className="mb-2 text-[11px] text-cyan-300/90 flex items-center gap-1.5 flex-wrap">
                      <Globe className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{searchStatus.queries.join(' · ')}</span>
                    </div>
                  )}
                  {(streamingMeta?.citations?.length > 0 || searchStatus?.citations?.length > 0) && (
                    <div className="mb-2 flex flex-wrap gap-1">
                      {(streamingMeta?.citations || searchStatus?.citations || []).slice(0, 4).map((c, idx) => (
                        <span key={idx} className="text-[10px] px-2 py-0.5 rounded-full bg-cyan-500/10 text-cyan-300 border border-cyan-500/20">
                          [{c.index || idx + 1}] {c.domain || c.filename}
                        </span>
                      ))}
                    </div>
                  )}
                  {streamingText ? (
                    <MarkdownView
                      content={streamingText}
                      dir={streamingMeta?.language?.rtl ? 'rtl' : ''}
                      lang={streamingMeta?.language?.target?.code || ''}
                    />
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
                onClick={handleRetry}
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

          {convAttachments.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 px-1 text-[11px] nexus-muted">
              <span className="text-cyan-400 font-medium">Conversation Memory:</span>
              {convAttachments.slice(0, 5).map((att) => (
                <button
                  key={att.id}
                  type="button"
                  onClick={() => openInspector(att)}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full nexus-card border hover:border-violet-500/50 transition max-w-[180px]"
                  title="Inspect file preview, OCR text, or spreadsheet stats"
                >
                  <Eye className="w-3 h-3 text-violet-400 shrink-0" />
                  <span className="truncate">{att.filename}</span>
                </button>
              ))}
              {convAttachments.length > 5 && <span>+{convAttachments.length - 5} more</span>}
            </div>
          )}

          <div className="rounded-2xl nexus-card border border-[var(--border-color)] focus-within:border-violet-500 p-2.5 shadow-xl">
            {stagedFiles.length > 0 && (
              <div className="flex flex-wrap gap-2 px-1 pb-2.5 mb-2 border-b border-[var(--border-color)]/60">
                {stagedFiles.map((item) => {
                  const Icon = attachmentIcon(item.kind);
                  const previewSrc = item.localPreview || resolveApiUrl(item.preview_url);
                  return (
                    <div
                      key={item.tempId}
                      className="relative flex items-center gap-2.5 p-2 pr-7 rounded-xl nexus-surface border border-[var(--border-color)] max-w-[260px]"
                    >
                      {previewSrc ? (
                        <img
                          src={previewSrc}
                          alt={item.filename}
                          className="w-10 h-10 rounded-lg object-cover border border-[var(--border-color)] shrink-0"
                        />
                      ) : (
                        <div className="w-9 h-9 rounded-lg bg-violet-500/15 text-violet-400 flex items-center justify-center shrink-0">
                          <Icon className="w-4 h-4" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-medium truncate">{item.filename}</div>
                        <div className="text-[10px] nexus-muted flex items-center gap-1.5">
                          {item.status === 'uploading' && <span>Uploading {item.progress}%…</span>}
                          {item.status === 'processing' && (
                            <span className="inline-flex items-center gap-1 text-cyan-400">
                              <Loader2 className="w-2.5 h-2.5 animate-spin" /> OCR & Indexing…
                            </span>
                          )}
                          {item.status === 'ready' && (
                            <span className="text-emerald-400">
                              Ready · {item.page_count > 1 ? `${item.page_count}p` : formatBytes(item.file_size)}
                              {item.is_scanned ? ' · Scanned OCR' : ''}
                            </span>
                          )}
                        </div>
                        {(item.status === 'uploading' || item.status === 'processing') && (
                          <div className="mt-1 h-1 rounded-full bg-slate-700/40 overflow-hidden">
                            <div
                              className="h-full bg-gradient-to-r from-violet-500 to-cyan-400 transition-all"
                              style={{ width: `${item.progress || 15}%` }}
                            />
                          </div>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemoveStaged(item)}
                        className="absolute top-1.5 right-1.5 p-0.5 rounded-md hover:bg-rose-500/20 text-slate-400 hover:text-rose-300"
                        aria-label={`Remove ${item.filename}`}
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            <textarea
              id="chat-prompt-input"
              name="prompt"
              ref={textareaRef}
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                autoResize();
              }}
              onPaste={handlePaste}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  sendPrompt();
                }
              }}
              placeholder={
                readyStaged.length > 0
                  ? t('chat.promptAttachedPlaceholder', 'Ask about your attached file(s) or press Enter for automatic full analysis…')
                  : t('chat.promptPlaceholder', 'Ask Nexus anything, paste screenshots, or drop files… (Enter to send, Shift+Enter for new line)')
              }
              rows={2}
              className="w-full bg-transparent resize-none focus:outline-none text-sm px-2 py-1 max-h-44"
            />

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--border-color)]/60">
              <div className="flex items-center gap-1.5 flex-wrap">
                <input
                  id="chat-file-upload"
                  name="files"
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept={ACCEPT_ATTR}
                  className="hidden"
                  onChange={handleFileAttach}
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="p-2 rounded-xl hover:bg-violet-500/10 nexus-muted hover:text-violet-400 transition"
                  title={t('chat.attachTooltip', 'Attach images, PDFs, Word, PowerPoint, Excel, CSV, or code files')}
                  aria-label={t('chat.attachTooltip', 'Attach files')}
                >
                  <Paperclip className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={toggleVoiceInput}
                  className={`p-2 rounded-xl transition ${recording ? 'bg-rose-500/20 text-rose-400' : 'hover:bg-violet-500/10 nexus-muted hover:text-violet-400'}`}
                  title={t('chat.voiceTooltip', 'Voice input')}
                  aria-label={t('chat.voiceTooltip', 'Voice input')}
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
                  id="chat-search-mode"
                  name="search_mode"
                  value={searchMode}
                  onChange={(e) => {
                    setSearchMode(e.target.value);
                    localStorage.setItem('nexus_search_mode', e.target.value);
                  }}
                  className="text-xs px-2 py-1 rounded-lg nexus-surface border text-cyan-300"
                  aria-label="Live internet search mode"
                  title="Web Search Mode: Auto Search checks live sources automatically whenever current info or URLs are detected"
                >
                  <option value="auto">🌐 Auto Search</option>
                  <option value="always">🔍 Always Search</option>
                  <option value="off">🚫 Search Off</option>
                </select>
                <select
                  id="chat-response-mode"
                  name="mode"
                  value={mode}
                  onChange={(e) => setMode(e.target.value)}
                  className="text-xs px-2 py-1 rounded-lg nexus-surface border"
                  aria-label="AI response mode"
                >
                  <option value="chat">{t('chat.modes.chat', 'Standard')}</option>
                  <option value="concise">{t('chat.modes.concise', 'Concise')}</option>
                  <option value="deep">{t('chat.modes.deep', 'Deep Reasoning')}</option>
                </select>
                {onChangeResponseLanguage && (
                  <LanguageSelector
                    compact
                    variant="ai"
                    value={responseLanguage}
                    onChange={onChangeResponseLanguage}
                    label={t('language.aiLanguageLabel', 'AI response language')}
                  />
                )}
              </div>

              {busy ? (
                <button
                  type="button"
                  onClick={handleStop}
                  className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-medium inline-flex items-center gap-1.5"
                >
                  <Square className="w-3.5 h-3.5" /> {t('common.stop', 'Stop')}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={(!text.trim() && readyStaged.length === 0) || uploadingAny}
                  onClick={() => sendPrompt()}
                  className="p-2.5 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 text-white disabled:opacity-40 transition"
                  aria-label={t('chat.sendAria', 'Send message')}
                >
                  <ArrowUp className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>

          <p className="text-[11px] text-center nexus-muted">
            {t('chat.footerNote', 'Universal Multilingual AI (30+ languages · Indic · RTL · Hinglish) & Multimodal Vision/OCR · Zero-cost strict policy active.')}
          </p>
        </div>
      </div>

      <AnimatePresence>
        {inspectAtt && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={() => setInspectAtt(null)}
          >
            <motion.div
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-3xl max-h-[85vh] flex flex-col rounded-3xl nexus-card border border-[var(--border-color)] shadow-2xl overflow-hidden"
            >
              <div className="flex items-center justify-between px-5 py-3.5 border-b border-[var(--border-color)]">
                <div className="min-w-0">
                  <div className="text-sm font-semibold truncate">{inspectAtt.filename}</div>
                  <div className="text-[11px] nexus-muted flex flex-wrap items-center gap-2">
                    <span>{inspectAtt.kind?.toUpperCase()}</span>
                    <span>· {formatBytes(inspectAtt.file_size)}</span>
                    {inspectAtt.page_count > 0 && <span>· {inspectAtt.page_count} page(s)/sheet(s)</span>}
                    {inspectAtt.ocr_languages && (
                      <span className="inline-flex items-center gap-1 text-cyan-400">
                        <ScanText className="w-3 h-3" /> {inspectAtt.ocr_languages}
                      </span>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setInspectAtt(null)}
                  className="p-1.5 rounded-lg hover:bg-violet-500/15 nexus-muted hover:text-white"
                  aria-label="Close inspector"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 overflow-y-auto space-y-4">
                {inspectAtt.preview_url && (
                  <div className="rounded-2xl overflow-hidden border border-[var(--border-color)] bg-black/30 flex justify-center">
                    <img
                      src={resolveApiUrl(inspectAtt.preview_url)}
                      alt={inspectAtt.filename}
                      className="max-h-96 object-contain"
                    />
                  </div>
                )}

                {inspectAtt.metadata?.chart_preview?.data?.length > 0 && (
                  <div className="p-4 rounded-2xl nexus-surface border border-[var(--border-color)] space-y-2">
                    <div className="text-xs font-semibold flex items-center gap-1.5 text-emerald-400">
                      <BarChart3 className="w-4 h-4" />
                      Spreadsheet Visualization · {inspectAtt.metadata.chart_preview.title}
                    </div>
                    <div className="w-full h-56">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={inspectAtt.metadata.chart_preview.data}>
                          <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" />
                          <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                          <YAxis tick={{ fontSize: 11 }} />
                          <Tooltip />
                          <Legend />
                          {(inspectAtt.metadata.chart_preview.series || []).map((s, i) => (
                            <Bar key={s} dataKey={s} fill={['#8B5CF6', '#22D3EE', '#10B981'][i % 3]} radius={[6, 6, 0, 0]} />
                          ))}
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                )}

                <div className="space-y-1.5">
                  <div className="text-xs font-semibold nexus-muted uppercase tracking-wider">
                    Extracted Content & Grounded Stats
                  </div>
                  {inspectLoading ? (
                    <div className="text-xs nexus-muted flex items-center gap-2 py-4">
                      <Loader2 className="w-4 h-4 animate-spin" /> Loading extracted content…
                    </div>
                  ) : (
                    <pre className="p-3.5 rounded-2xl nexus-surface border border-[var(--border-color)] text-xs whitespace-pre-wrap break-words max-h-72 overflow-y-auto font-mono">
                      {inspectFull?.extracted_text || inspectAtt.extracted_preview || '(Visual image attachment — analyzed directly by Gemini Vision.)'}
                    </pre>
                  )}
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
