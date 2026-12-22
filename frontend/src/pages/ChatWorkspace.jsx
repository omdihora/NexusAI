import {useAgentPage,field,choice,button} from '../features/voice-agent/registry';
import {useVoiceAssistant} from '../VoiceAssistant';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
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
  Search,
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
import DocumentExportMenu, { detectRequestedDocFormat } from '../components/DocumentExportMenu';
import LanguageSelector from '../components/LanguageSelector';
import { NexusMark } from '../components/Brand';
import ChatAntigravityBackground from '../components/antigravity/ChatAntigravityBackground';
import NexusAnimatedLogo from '../components/antigravity/NexusAnimatedLogo';
import '../components/antigravity/ChatAntigravityWorkspace.css';
import {
  ensureOnDemandLocation,
  getBrowserPositionOnce,
  queryGeolocationPermission,
} from '../components/LoginLocationDialog';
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
  { icon: PenLine, key: 'creative', label: 'Creative writing', text: 'Write something creative' },
  { icon: Code2, key: 'coding', label: 'Coding', text: 'Generate clean Python code' },
  { icon: Globe, key: 'research', label: 'Research', text: 'Research a topic in depth' },
  { icon: FileText, key: 'document', label: 'Document analysis', text: 'Analyze a document or PDF' },
  { icon: FolderKanban, key: 'project', label: 'Project building', text: 'Help me architect and build a project' },
  { icon: BookOpen, key: 'study', label: 'Studying', text: 'Help me study a complex concept' },
  { icon: Bot, key: 'agent', label: 'AI agents', text: 'Create a custom AI agent workflow' },
  { icon: Brain, key: 'planning', label: 'Daily planning', text: 'Plan my day and prioritize my tasks' },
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
  const { user, setUser, showLoginSplash, completeLoginSplash } = useAuth();
  const [enablingLocationMsgId, setEnablingLocationMsgId] = useState(null);
  const hour = new Date().getHours();
  const timeWord = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const rawName = (user?.first_name || user?.name || user?.email?.split('@')[0] || 'there').trim();
  const shortName = rawName.split(/\s+/)[0] || 'there';
  const greeting = `${timeWord}, ${shortName}.`;
  const [messages, setMessages] = useState([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [streamingMeta, setStreamingMeta] = useState(null);
  const [searchStatus, setSearchStatus] = useState(null);
  const [searchMode, setSearchMode] = useState(() => localStorage.getItem('nexus_search_mode') || 'auto');
  const [temporaryChat, setTemporaryChat] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [editingMsgId, setEditingMsgId] = useState(null);
  const [editDraft, setEditDraft] = useState('');
  const [copiedId, setCopiedId] = useState(null);
  const [speakingId, setSpeakingId] = useState(null);
  const {controls,recording,dictate}=useVoiceAssistant();
  useEffect(()=>{
    dictate.current=chunk=>setText(previous=>previous ? previous+' '+chunk : chunk);
    return ()=>{dictate.current=null};
  },[dictate]);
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
      is_temporary: temporaryChat,
    });
    skipNextLoadRef.current = created.id;
    onConversationCreated(created.id);
    if (!temporaryChat) {
      await onConversationsRefresh();
    }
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

  const sendPrompt = async (promptOverride = null, attachmentOverride = null) => {
    const raw = (promptOverride ?? text).trim();
    const attachmentIds = Array.isArray(attachmentOverride)
      ? attachmentOverride
      : promptOverride
      ? []
      : readyStaged.map((a) => a.serverId);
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

      const locationPerm = await ensureOnDemandLocation(raw, user, setUser);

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
          location_permission: locationPerm,
          is_temporary: temporaryChat,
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
            const ri = evt.assistant_message?.routing_info || {};
            if (Array.isArray(ri.memories_saved) && ri.memories_saved.length > 0) {
              setNotice(`Memory updated (${ri.memories_saved.length} saved & verified).`);
            } else if (ri.memory_update_status === 'failed') {
              setNotice('Warning: could not verify memory persistence for this turn.');
            }
            setStreamingText('');
            setSearchStatus(null);
          },
        },
        controller.signal
      );
      await onConversationsRefresh();
      lastFailedPromptRef.current = null;
      return true;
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

  const toggleVoiceInput = () => controls.current?.toggle();

  const toggleSpeak = (msg) => {
    if (!window.speechSynthesis) return;
    if (speakingId === msg.id) {
      controls.current?.stop();
      setSpeakingId(null);
      return;
    }

    const translated = translationsByMsg[msg.id];
    const spokenText = translated?.active ? translated.text : msg.content;
    const langCode = translated?.active
      ? translated.langCode
      : msg.routing_info?.target_language || responseLanguage;
    const bcp47 = detectSpeechLang(spokenText, langCode, user?.preferences?.language || 'en');

    const voices = window.speechSynthesis.getVoices?.() || [];
    const prefix = bcp47.split('-')[0].toLowerCase();
    const match = voices.find((v) => v.lang?.toLowerCase() === bcp47.toLowerCase())
      || voices.find((v) => v.lang?.toLowerCase().startsWith(prefix));
    controls.current?.read(spokenText,{lang:bcp47,...(match?{voice:match}:{})},()=>setSpeakingId(null));
    setSpeakingId(msg.id);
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
      return true;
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
      return true;
    } catch (e) {
      setError(e.message);
    }
  };

  const handleRefreshLiveCard = async (assistantMsg) => {
    if (!assistantMsg?.id) return;
    try {
      const locationPerm = await queryGeolocationPermission();
      const data = await api('live/refresh/', 'POST', {
        conversation_id: activeConvId,
        message_id: assistantMsg.id,
        query: assistantMsg.routing_info?.corrected_query || '',
        location_permission: locationPerm,
      });
      if (Array.isArray(data?.rich_cards) && data.rich_cards.length > 0) {
        setMessages((prev) =>
          prev.map((item) =>
            item.id === assistantMsg.id
              ? {
                  ...item,
                  routing_info: {
                    ...(item.routing_info || {}),
                    rich_cards: data.rich_cards,
                    last_refreshed_at: data.retrieved_at,
                  },
                }
              : item
          )
        );
      }
    } catch (e) {
      setError(e.message || 'Could not refresh live card right now.');
    }
  };

  const handleEnableLocationForCard = async (assistantMsg, permCard) => {
    if (!assistantMsg?.id || enablingLocationMsgId) return;
    setEnablingLocationMsgId(assistantMsg.id);
    setError('');
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
      const coords = await getBrowserPositionOnce();
      const res = await api('auth/location/', 'POST', {
        consent_status: 'granted',
        permission_state: 'granted',
        latitude: coords.latitude,
        longitude: coords.longitude,
        accuracy_meters: coords.accuracy_meters,
        captured_at: coords.captured_at,
        timezone: tz,
        refresh: true,
      });
      try {
        sessionStorage.setItem('nexus_loc_last_refresh', String(Date.now()));
      } catch {
        // ignore
      }
      if (typeof setUser === 'function') {
        setUser((prev) =>
          prev
            ? {
                ...prev,
                location_consent_status: res?.location_consent_status || 'granted',
                retain_precise_coordinates: Boolean(res?.retain_precise_coordinates),
              }
            : prev
        );
      }
      const origQuery = String(permCard?.requested_query || '').trim();
      if (origQuery) {
        await sendPrompt(origQuery);
      } else {
        await handleRefreshLiveCard(assistantMsg);
      }
    } catch (err) {
      if (err?.kind === 'denied') {
        await api('auth/location/', 'POST', {
          consent_status: 'denied',
          permission_state: 'denied',
        }).catch(() => {});
        setError('Browser location permission is blocked. Enable location in browser site settings or type your city name directly.');
      } else {
        setError(err?.message || 'Unable to access device location right now.');
      }
    } finally {
      setEnablingLocationMsgId(null);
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

  const isEmptyWelcome = messages.length === 0 && !streamingText;

  const latestResponse=messages.filter(m=>m.role==='assistant').at(-1);
  useAgentPage('chat',{busy:busy||uploadingAny,fields:{draft:field(text,setText),mode:choice(mode,setMode,['chat','concise','deep'])},
    actions:{
      send:button('Message sent',()=>sendPrompt(),{enabled:!!text.trim()&&!stagedFiles.length,confirm:true}),
      retry:button('Regenerated response',()=>handleRegenerate(latestResponse),{enabled:!!latestResponse&&!!activeConvId}),
      save:button('Response saved',()=>handleSaveResponse(latestResponse),{enabled:!!latestResponse}),
    }
  });

  const composerElement = (
    <div className="w-full max-w-3xl mx-auto space-y-2">
      {error && (
        <div className="p-3 rounded-xl bg-rose-500/12 border border-rose-500/30 text-rose-300 text-xs flex items-center justify-between gap-3">
          <span>{error}</span>
          <button
            type="button"
            onClick={handleRetry}
            className="px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 font-medium shrink-0"
          >
            Retry
          </button>
        </div>
      )}
      {notice && (
        <div className="p-2.5 rounded-xl bg-emerald-500/12 border border-emerald-500/25 text-emerald-300 text-xs">
          {notice}
        </div>
      )}

      {convAttachments.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 px-1 text-[11px] text-[#9393A8]">
          <span className="text-[#B484FF] font-semibold">Context Files:</span>
          {convAttachments.slice(0, 5).map((att) => (
            <button
              key={att.id}
              type="button"
              onClick={() => openInspector(att)}
              className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#1B1B24]/80 border border-white/10 hover:border-[#9D5CFF]/50 text-[#F4F4F8] transition max-w-[180px]"
              title="Inspect file preview, OCR text, or spreadsheet stats"
            >
              <Eye className="w-3 h-3 text-[#9D5CFF] shrink-0" />
              <span className="truncate">{att.filename}</span>
            </button>
          ))}
          {convAttachments.length > 5 && <span>+{convAttachments.length - 5} more</span>}
        </div>
      )}

      <div className="nexus-chat-composer">
          {stagedFiles.length > 0 && (
            <div className="flex flex-wrap gap-2 px-1 pb-2.5 mb-2 border-b border-white/[0.08]">
              {stagedFiles.map((item) => {
                const Icon = attachmentIcon(item.kind);
                const previewSrc = item.localPreview || resolveApiUrl(item.preview_url);
                return (
                  <div
                    key={item.tempId}
                    className="relative flex items-center gap-2.5 p-2 pr-7 rounded-xl bg-[#101014] border border-white/10 max-w-[260px]"
                  >
                    {previewSrc ? (
                      <img
                        src={previewSrc}
                        alt={item.filename}
                        className="w-10 h-10 rounded-lg object-cover border border-white/10 shrink-0"
                      />
                    ) : (
                      <div className="w-9 h-9 rounded-lg bg-[#9D5CFF]/15 text-[#B484FF] flex items-center justify-center shrink-0">
                        <Icon className="w-4 h-4" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-medium text-[#F4F4F8] truncate">{item.filename}</div>
                      <div className="text-[10px] text-[#9393A8] flex items-center gap-1.5">
                        {item.status === 'uploading' && <span>Uploading {item.progress}%…</span>}
                        {item.status === 'processing' && (
                          <span className="inline-flex items-center gap-1 text-[#B484FF]">
                            <Loader2 className="w-2.5 h-2.5 animate-spin" /> OCR &amp; Indexing…
                          </span>
                        )}
                        {item.status === 'ready' && (
                          <span className="text-emerald-300">
                            Ready · {item.page_count > 1 ? `${item.page_count}p` : formatBytes(item.file_size)}
                            {item.is_scanned ? ' · OCR' : ''}
                          </span>
                        )}
                      </div>
                      {(item.status === 'uploading' || item.status === 'processing') && (
                        <div className="mt-1 h-1 rounded-full bg-white/10 overflow-hidden">
                          <div
                            className="h-full bg-gradient-to-r from-[#9D5CFF] to-[#42D9FF] transition-all"
                            style={{ width: `${item.progress || 15}%` }}
                          />
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveStaged(item)}
                      className="absolute top-1.5 right-1.5 p-0.5 rounded-md hover:bg-rose-500/20 text-[#9393A8] hover:text-rose-300"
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
                : t('chat.promptPlaceholder', 'Ask NexusAI anything, paste screenshots, or drop files…')
            }
            rows={isEmptyWelcome ? 2 : 1}
            className="w-full bg-transparent resize-none focus:outline-none text-sm text-[#F4F4F8] placeholder:text-[#6E6E85] px-2.5 py-1.5 max-h-44"
          />

          <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.06]">
            <div className="flex items-center gap-1 flex-wrap">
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
                className="p-2 rounded-xl hover:bg-white/[0.07] text-[#9393A8] hover:text-[#F4F4F8] transition"
                title={t('chat.attachTooltip', 'Attach images, PDFs, Word, PowerPoint, Excel, CSV, or code files')}
                aria-label={t('chat.attachTooltip', 'Attach files')}
              >
                <Paperclip className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={toggleVoiceInput}
                className={`p-2 rounded-xl transition ${recording ? 'bg-rose-500/20 text-rose-300' : 'hover:bg-white/[0.07] text-[#9393A8] hover:text-[#F4F4F8]'}`}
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
                className="text-[11px] h-7 px-2 rounded-lg bg-[#101014] border border-white/[0.08] text-[#C8C8D8] font-medium focus:outline-none focus:border-[#9D5CFF]/60"
                aria-label="Live internet search mode"
              >
                <option value="auto">Auto Search</option>
                <option value="always">Always Search</option>
                <option value="off">Search Off</option>
              </select>
              <button
                type="button"
                onClick={() => setTemporaryChat((v) => !v)}
                title="Temporary Chat: does not save persistent memories or appear in regular history"
                className={`text-[11px] h-7 px-2.5 rounded-lg border font-medium transition ${
                  temporaryChat
                    ? 'bg-amber-500/15 border-amber-400/40 text-amber-200'
                    : 'bg-[#101014] border-white/[0.08] text-[#C8C8D8] hover:border-[#9D5CFF]/40'
                }`}
              >
                {temporaryChat ? 'Temp: ON' : 'Temp Chat'}
              </button>
              <select
                id="chat-response-mode"
                name="mode"
                value={mode}
                onChange={(e) => setMode(e.target.value)}
                className="text-[11px] h-7 px-2 rounded-lg bg-[#101014] border border-white/[0.08] text-[#C8C8D8] font-medium focus:outline-none focus:border-[#9D5CFF]/60 hidden sm:block"
                aria-label="AI response mode"
              >
                <option value="chat">{t('chat.modes.chat', 'Standard')}</option>
                <option value="concise">{t('chat.modes.concise', 'Concise')}</option>
                <option value="deep">{t('chat.modes.deep', 'Deep Reasoning')}</option>
              </select>
              {onChangeResponseLanguage && (
                <div className="hidden md:block">
                  <LanguageSelector
                    compact
                    variant="ai"
                    value={responseLanguage}
                    onChange={onChangeResponseLanguage}
                    label={t('language.aiLanguageLabel', 'AI response language')}
                  />
                </div>
              )}
            </div>

            {busy ? (
              <button
                type="button"
                onClick={handleStop}
                className="px-3.5 py-2 rounded-full bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition"
              >
                <Square className="w-3.5 h-3.5" /> {t('common.stop', 'Stop')}
              </button>
            ) : (
              <motion.button
                whileHover={{ scale: 1.05 }}
                whileTap={{ scale: 0.93 }}
                type="button"
                disabled={(!text.trim() && readyStaged.length === 0) || uploadingAny}
                onClick={() => sendPrompt()}
                className="nexus-send-button shrink-0"
                aria-label={t('chat.sendAria', 'Send message')}
              >
                <ArrowUp className="w-4 h-4" />
              </motion.button>
            )}
          </div>
      </div>
    </div>
  );

  return (
    <main
      className="nexus-chat-workspace"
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
        <div className="absolute inset-3 z-40 rounded-3xl border-2 border-dashed border-[#7C3AED] bg-white/90 backdrop-blur-md flex flex-col items-center justify-center text-center p-6 pointer-events-none shadow-nexus-lg">
          <UploadCloud className="w-12 h-12 text-[#7C3AED] mb-3 animate-bounce" />
          <div className="text-lg font-semibold text-[#111827]">{t('chat.dropTitle', 'Drop files to analyze with NexusAI Multimodal')}</div>
          <div className="text-xs text-[#6B7280] mt-1 max-w-md">
            {t('chat.dropSubtitle', 'Images (JPG, PNG, WEBP, HEIC, GIF), PDFs (including scanned), Word, PowerPoint, Excel, CSV, JSON, and Code files.')}
          </div>
        </div>
      )}

      <ChatAntigravityBackground hasMessages={!isEmptyWelcome} />

      <div className="nexus-chat-content">
      <div className={`nexus-chat-scroll px-3 sm:px-6 lg:px-8 ${isEmptyWelcome ? 'flex flex-col justify-center py-4 sm:py-8' : 'py-6'}`}>
        <div className={`${isEmptyWelcome ? 'nexus-welcome' : 'max-w-3xl mx-auto space-y-5'}`}>
          {isEmptyWelcome ? (
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
              className="w-full text-center flex flex-col items-center"
            >
              <NexusAnimatedLogo shouldPlay={false} />

              <h1 className="nexus-welcome-title">
                {greeting}
              </h1>
              <p className="nexus-welcome-subtitle">
                {t('chat.welcomeSub', 'Your ideas. Infinite possibilities.')}
              </p>

              {/* Floating Glass Composer directly below the welcome heading */}
              <div className="w-full text-left">
                {composerElement}
              </div>

              {/* Compact Interactive Glass Suggestion Chips */}
              <div className="flex flex-wrap items-center justify-center gap-2 pt-5 max-w-2xl mx-auto">
                {SUGGESTIONS.map((s) => {
                  const Icon = s.icon;
                  return (
                    <motion.button
                      key={s.key}
                      whileTap={{ scale: 0.97 }}
                      type="button"
                      onClick={() => {
                        setText(s.text);
                        textareaRef.current?.focus();
                      }}
                      className="nexus-suggestion-card inline-flex items-center gap-1.5 text-xs font-medium cursor-pointer"
                    >
                      <Icon className="w-3.5 h-3.5 text-[#8B5CF6]" />
                      <span>{s.label}</span>
                    </motion.button>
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
                  className="text-xs text-[#6B7280] hover:text-[#111827] bg-white hover:bg-[#F8F9FC] inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#E5E7EB] transition"
                >
                  <Download className="w-3.5 h-3.5" /> {t('chat.exportMarkdown', 'Export Markdown')}
                </button>
              </div>

              {messages.map((m) => (
                <motion.article
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.2 }}
                  key={m.id}
                  className={`rounded-2xl p-4 sm:p-5 border transition ${
                    m.role === 'user'
                      ? 'ml-4 sm:ml-14 bg-[#9D5CFF]/[0.11] border-[#9D5CFF]/25 text-[#F4F4F8] backdrop-blur-md'
                      : 'mr-1 sm:mr-6 bg-[#14141C]/80 border-white/[0.08] shadow-nexus-sm text-[#F4F4F8] backdrop-blur-md'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-2.5 text-[11px] text-[#6B7280]">
                    <span className="font-semibold uppercase tracking-wider inline-flex items-center gap-1.5 text-[#374151]">
                      {m.role !== 'user' && <NexusMark size={15} />}
                      {m.role === 'user' ? t('chat.you', 'You') : `NexusAI · ${m.model || 'Auto'}`}
                    </span>
                    <div className="flex items-center gap-1.5 flex-wrap justify-end">
                      {m.routing_info?.fallback_used && (
                        <span
                          className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 font-medium"
                          title={m.routing_info?.fallback_reason || 'Fallback free model used'}
                        >
                          Fallback: {m.routing_info?.model_id || m.model}
                        </span>
                      )}
                      {m.routing_info?.target_language_name && m.routing_info?.target_language !== 'en' && (
                        <span className="px-2 py-0.5 rounded-full bg-[#F5F3FF] text-[#6D28D9] border border-[#DDD6FE] font-medium">
                          {m.routing_info.target_language_name}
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
                        className="w-full p-2.5 rounded-xl bg-white border border-[#E5E7EB] focus:border-[#7C3AED] text-sm text-[#111827] focus:outline-none"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => handleSaveEdit(m)}
                          className="px-3 py-1.5 rounded-lg bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs font-medium"
                        >
                          Save &amp; Regenerate
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingMsgId(null)}
                          className="px-3 py-1.5 rounded-lg border border-[#E5E7EB] bg-white text-xs text-[#374151]"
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
                                className="group flex items-center gap-2.5 p-2 rounded-xl border border-[#E5E7EB] bg-[#F8F9FC] hover:border-[#7C3AED]/50 transition text-left max-w-[260px]"
                              >
                                {imgSrc ? (
                                  <img
                                    src={imgSrc}
                                    alt={att.filename}
                                    className="w-11 h-11 rounded-lg object-cover border border-[#E5E7EB] shrink-0"
                                  />
                                ) : (
                                  <div className="w-10 h-10 rounded-lg bg-[#F5F3FF] text-[#7C3AED] flex items-center justify-center shrink-0">
                                    <Icon className="w-5 h-5" />
                                  </div>
                                )}
                                <div className="min-w-0">
                                  <div className="text-xs font-medium text-[#111827] truncate">{att.filename}</div>
                                  <div className="text-[10px] text-[#6B7280] flex items-center gap-1.5 mt-0.5">
                                    <span>{formatBytes(att.file_size)}</span>
                                    {att.is_scanned && <span className="text-[#7C3AED]">· Scanned OCR</span>}
                                    {att.kind === 'spreadsheet' && <span className="text-emerald-700">· Data</span>}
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
                              <div className="mb-2.5 flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-[#F5F3FF] border border-[#DDD6FE] text-[11px] text-[#6D28D9]">
                                <span>Translated into {tr.langName}</span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setTranslationsByMsg((prev) => ({
                                      ...prev,
                                      [m.id]: { ...prev[m.id], active: false },
                                    }))
                                  }
                                  className="underline font-medium hover:text-[#111827]"
                                >
                                  Show original
                                </button>
                              </div>
                            )}
                            <WebSearchResults
                              citations={[]}
                              routingInfo={m.routing_info}
                              cardMode="data"
                              showSources={false}
                              onRefreshCard={m.role === 'assistant' ? () => handleRefreshLiveCard(m) : null}
                              onEnableLocation={m.role === 'assistant' ? (card) => handleEnableLocationForCard(m, card) : null}
                              enablingLocation={enablingLocationMsgId === m.id}
                            />
                            {m.role === 'assistant' && Array.isArray(m.routing_info?.memories_saved) && m.routing_info.memories_saved.length > 0 && (
                              <div className="mb-2 flex flex-wrap items-center gap-1.5">
                                <Link
                                  to="/app/assistant?tab=memory"
                                  className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-[11px] font-medium text-emerald-700 hover:border-emerald-400 transition"
                                >
                                  <Check className="w-3 h-3" /> Memory updated ({m.routing_info.memories_saved.length})
                                </Link>
                              </div>
                            )}
                            {m.role === 'assistant' && Array.isArray(m.routing_info?.assistant_actions) && m.routing_info.assistant_actions.length > 0 && (
                              <div className="mb-2 flex flex-wrap items-center gap-1.5">
                                {m.routing_info.assistant_actions.map((act, aIdx) => (
                                  <Link
                                    key={`${act.tool}-${aIdx}`}
                                    to={act.path || '/app/assistant'}
                                    className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#F5F3FF] border border-[#DDD6FE] text-[11px] font-medium text-[#6D28D9] hover:border-[#7C3AED] transition"
                                  >
                                    <Check className="w-3 h-3" /> {act.label}
                                  </Link>
                                ))}
                              </div>
                            )}
                            {m.role === 'assistant' && m.routing_info?.assistant_confirmation?.action === 'wipe_all_memories' && (
                              <div className="mb-2.5 p-3 rounded-xl bg-rose-50 border border-rose-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                                <span className="text-rose-800 font-medium">Confirm permanent deletion of all saved memories &amp; summaries:</span>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await api('assistant/memories/', 'DELETE', { confirm: true });
                                    setNotice('All memories permanently deleted.');
                                  }}
                                  className="px-3 py-1 rounded-lg bg-rose-600 text-white font-semibold hover:bg-rose-700"
                                >
                                  Confirm Wipe Memories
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
                      <WebSearchResults
                        citations={m.citations}
                        routingInfo={m.routing_info}
                        cardMode="media"
                        showSources={false}
                        onFindSimilar={
                          m.role === 'assistant'
                            ? (img, idx) =>
                                sendPrompt(
                                  `Find similar images like #${idx + 1}${img?.title ? ` (${img.title.slice(0, 60)})` : ''}`
                                )
                            : null
                        }
                      />
                    </>
                  )}

                  <div className="flex flex-wrap items-center gap-3 mt-3 pt-2.5 border-t border-[#E5E7EB]/80 text-xs text-[#6B7280]">
                    <button
                      type="button"
                      onClick={async () => {
                        await navigator.clipboard.writeText(m.content);
                        setCopiedId(m.id);
                        setTimeout(() => setCopiedId(null), 1500);
                      }}
                      className="inline-flex items-center gap-1 hover:text-[#7C3AED] transition"
                    >
                      {copiedId === m.id ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                      {copiedId === m.id ? t('common.copied', 'Copied') : t('common.copy', 'Copy')}
                    </button>

                    {m.role === 'user' && typeof m.id === 'number' && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingMsgId(m.id);
                          setEditDraft(m.content);
                        }}
                        className="inline-flex items-center gap-1 hover:text-[#7C3AED] transition"
                      >
                        <Edit3 className="w-3.5 h-3.5" /> {t('common.edit', 'Edit')}
                      </button>
                    )}

                    {m.role === 'assistant' && typeof m.id === 'number' && (
                      <>
                        <button type="button" onClick={() => handleRegenerate(m)} className="inline-flex items-center gap-1 hover:text-[#7C3AED] transition">
                          <RefreshCw className="w-3.5 h-3.5" /> {t('chat.regenerate', 'Regenerate')}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleFeedback(m, 1)}
                          aria-label="Helpful"
                          className={`inline-flex items-center gap-1 transition ${m.feedback === 1 ? 'text-emerald-600' : 'hover:text-emerald-600'}`}
                        >
                          <ThumbsUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleFeedback(m, -1)}
                          aria-label="Not helpful"
                          className={`inline-flex items-center gap-1 transition ${m.feedback === -1 ? 'text-rose-600' : 'hover:text-rose-600'}`}
                        >
                          <ThumbsDown className="w-3.5 h-3.5" />
                        </button>
                        <button type="button" onClick={() => handleSaveResponse(m)} className="inline-flex items-center gap-1 hover:text-[#7C3AED] transition">
                          <Bookmark className="w-3.5 h-3.5" /> {t('common.save', 'Save')}
                        </button>
                        <button type="button" onClick={() => toggleSpeak(m)} className="inline-flex items-center gap-1 hover:text-[#7C3AED] transition">
                          {speakingId === m.id ? <VolumeX className="w-3.5 h-3.5 text-[#7C3AED]" /> : <Volume2 className="w-3.5 h-3.5" />}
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
                              className="inline-flex items-center gap-1 text-[#7C3AED] font-medium hover:underline"
                            >
                              <Languages className="w-3.5 h-3.5" /> {t('chat.viewTranslation', 'View {{lang}}', { lang: translationsByMsg[m.id].langName })}
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={translatingId === m.id}
                              onClick={() => setTranslatePickerId((prev) => (prev === m.id ? null : m.id))}
                              className="inline-flex items-center gap-1 hover:text-[#7C3AED] disabled:opacity-50 transition"
                            >
                              {translatingId === m.id ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#7C3AED]" />
                              ) : (
                                <Languages className="w-3.5 h-3.5" />
                              )}
                              {translatingId === m.id ? t('chat.translating', 'Translating…') : t('chat.translate', 'Translate')}
                            </button>
                          )}
                          {translatePickerId === m.id && (
                            <div className="absolute bottom-full left-0 mb-2 z-50 w-72 p-3 rounded-2xl bg-white border border-[#E5E7EB] shadow-nexus-lg space-y-2.5 text-[#111827]">
                              <div className="text-[11px] font-semibold">{t('chat.translateTo', 'Translate response to:')}</div>
                              <div className="flex flex-wrap gap-1.5">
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
                                    className="px-2 py-1 rounded-lg bg-[#F8F9FC] border border-[#E5E7EB] hover:border-[#7C3AED] text-[11px]"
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
                        <DocumentExportMenu
                          content={translationsByMsg[m.id]?.active ? translationsByMsg[m.id].text : m.content}
                          suggestedFormat={(() => {
                            const idx = messages.findIndex((x) => x.id === m.id);
                            for (let k = idx - 1; k >= 0; k--) {
                              if (messages[k].role === 'user') return detectRequestedDocFormat(messages[k].content);
                            }
                            return null;
                          })()}
                          onNotice={(msg) => setNotice(msg)}
                          onError={(err) => setError(err)}
                        />
                      </>
                    )}
                  </div>
                </motion.article>
              ))}

              {(busy || streamingText) && (
                <article className="mr-1 sm:mr-6 rounded-2xl p-4 sm:p-5 bg-white border border-[#DDD6FE] shadow-nexus-xs">
                  <div className="flex items-center justify-between gap-2 mb-2 text-[11px] font-semibold uppercase tracking-wider text-[#7C3AED]">
                    <span className="flex items-center gap-2">
                      <NexusMark size={15} />
                      {searchStatus?.phase && (
                        <span className="inline-flex items-center gap-1 text-[#6D28D9]">
                          <Loader2 className="w-3 h-3 animate-spin" /> {searchStatus.phase}
                        </span>
                      )}
                      <span>{streamingMeta ? `${streamingMeta.provider} · ${streamingMeta.model}` : 'NexusAI'}</span>
                    </span>
                    {streamingMeta?.language?.target?.code && streamingMeta.language.target.code !== 'en' && (
                      <span className="px-2 py-0.5 rounded-full bg-[#F5F3FF] text-[#6D28D9] border border-[#DDD6FE] normal-case font-medium">
                        {streamingMeta.language.target.name}
                      </span>
                    )}
                  </div>
                  {searchStatus?.phase && !streamingText && (
                    <div className="mb-2 text-xs text-[#6D28D9] flex items-center gap-1.5">
                      <Globe className="w-3.5 h-3.5 shrink-0" />
                      <span>{searchStatus.phase}…</span>
                    </div>
                  )}
                  {(searchStatus?.rich_cards?.length > 0 || streamingMeta?.routing_info?.rich_cards?.length > 0) && (
                    <WebSearchResults
                      citations={[]}
                      routingInfo={{
                        rich_cards: searchStatus?.rich_cards || streamingMeta?.routing_info?.rich_cards || [],
                      }}
                      cardMode="data"
                      showSources={false}
                    />
                  )}
                  {(streamingText ? (
                    <MarkdownView
                      content={streamingText}
                      dir={streamingMeta?.language?.rtl ? 'rtl' : ''}
                      lang={streamingMeta?.language?.target?.code || ''}
                    />
                  ) : (
                    <div className="space-y-2.5 animate-pulse py-1">
                      <div className="h-3 bg-[#F3F4F6] rounded-full w-3/4" />
                      <div className="h-3 bg-[#F3F4F6] rounded-full w-1/2" />
                    </div>
                  ))}
                  {(searchStatus?.rich_cards?.length > 0 || streamingMeta?.routing_info?.rich_cards?.length > 0) && (
                    <WebSearchResults
                      citations={searchStatus?.citations || streamingMeta?.citations || []}
                      routingInfo={{
                        rich_cards: searchStatus?.rich_cards || streamingMeta?.routing_info?.rich_cards || [],
                      }}
                      cardMode="media"
                      showSources={false}
                    />
                  )}
                </article>
              )}
            </>
          )}
          <div ref={endRef} />
        </div>
      </div>

      {/* Bottom Composer (smoothly shown once a conversation starts) */}
      {!isEmptyWelcome && (
        <div className="nexus-composer-container">
          {composerElement}
          <p className="text-[11px] text-center text-[#6E6E85] hidden sm:block mt-2">
            {t('chat.footerNote', 'Multilingual AI (30+ languages) & Multimodal Vision/OCR · Zero-cost verified models.')}
          </p>
        </div>
      )}
      </div>

      <AnimatePresence>
        {inspectAtt && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-black/30 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={() => setInspectAtt(null)}
          >
            <motion.div
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-3xl max-h-[85vh] flex flex-col rounded-3xl bg-white border border-[#E5E7EB] shadow-nexus-lg overflow-hidden text-[#111827]"
            >
              <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#E5E7EB] bg-[#F8F9FC]">
                <div className="min-w-0">
                  <div className="text-sm font-semibold truncate">{inspectAtt.filename}</div>
                  <div className="text-[11px] text-[#6B7280] flex flex-wrap items-center gap-2">
                    <span>{inspectAtt.kind?.toUpperCase()}</span>
                    <span>· {formatBytes(inspectAtt.file_size)}</span>
                    {inspectAtt.page_count > 0 && <span>· {inspectAtt.page_count} page(s)/sheet(s)</span>}
                    {inspectAtt.ocr_languages && (
                      <span className="inline-flex items-center gap-1 text-[#7C3AED] font-medium">
                        <ScanText className="w-3 h-3" /> {inspectAtt.ocr_languages}
                      </span>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setInspectAtt(null)}
                  className="p-1.5 rounded-lg hover:bg-[#E5E7EB]/60 text-[#6B7280] hover:text-[#111827] transition"
                  aria-label="Close inspector"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 overflow-y-auto space-y-4">
                {inspectAtt.preview_url && (
                  <div className="space-y-2">
                    <div className="rounded-2xl overflow-hidden border border-[#E5E7EB] bg-[#F8F9FC] flex justify-center">
                      <img
                        src={resolveApiUrl(inspectAtt.preview_url)}
                        alt={inspectAtt.filename}
                        className="max-h-96 object-contain"
                      />
                    </div>
                    {inspectAtt.kind === 'image' && inspectAtt.id && (
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={() => {
                            const targetId = inspectAtt.id;
                            setInspectAtt(null);
                            sendPrompt('Find visually similar images based on this uploaded reference image.', [targetId]);
                          }}
                          className="px-3.5 py-1.5 rounded-xl bg-[#F5F3FF] hover:bg-[#EDE9FE] border border-[#DDD6FE] text-[#6D28D9] text-xs font-semibold inline-flex items-center gap-1.5 transition"
                        >
                          <Search className="w-3.5 h-3.5" /> Find similar images
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {inspectAtt.metadata?.chart_preview?.data?.length > 0 && (
                  <div className="p-4 rounded-2xl bg-[#F8F9FC] border border-[#E5E7EB] space-y-2">
                    <div className="text-xs font-semibold flex items-center gap-1.5 text-emerald-700">
                      <BarChart3 className="w-4 h-4" />
                      Spreadsheet Visualization · {inspectAtt.metadata.chart_preview.title}
                    </div>
                    <div className="w-full h-56">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={inspectAtt.metadata.chart_preview.data}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#E5E7EB" />
                          <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#6B7280' }} />
                          <YAxis tick={{ fontSize: 11, fill: '#6B7280' }} />
                          <Tooltip contentStyle={{ backgroundColor: '#FFFFFF', borderColor: '#E5E7EB', borderRadius: 12 }} />
                          <Legend />
                          {(inspectAtt.metadata.chart_preview.series || []).map((s, i) => (
                            <Bar key={s} dataKey={s} fill={['#7C3AED', '#0EA5E9', '#10B981'][i % 3]} radius={[6, 6, 0, 0]} />
                          ))}
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                )}

                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-[#6B7280] uppercase tracking-wider">
                    Extracted Content &amp; Grounded Stats
                  </div>
                  {inspectLoading ? (
                    <div className="text-xs text-[#6B7280] flex items-center gap-2 py-4">
                      <Loader2 className="w-4 h-4 animate-spin text-[#7C3AED]" /> Loading extracted content…
                    </div>
                  ) : (
                    <pre className="p-3.5 rounded-2xl bg-[#F8F9FC] border border-[#E5E7EB] text-xs text-[#111827] whitespace-pre-wrap break-words max-h-72 overflow-y-auto font-mono">
                      {inspectFull?.extracted_text || inspectAtt.extracted_preview || '(Visual image attachment — analyzed directly by Gemini Vision.)'}
                    </pre>
                  )}
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </main>
  );
}
