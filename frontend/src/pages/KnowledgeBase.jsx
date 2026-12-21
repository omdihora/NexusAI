import {useAgentPage,field,choice,toggle,button,text} from '../features/voice-agent/registry';
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Database, FileText, Search, ShieldAlert, Trash2, Upload } from 'lucide-react';
import MarkdownView from '../components/MarkdownView';
import { PageTransition } from '../components/ui/Primitives';
import { api, uploadFile } from '../services/api';

export default function KnowledgeBase({ selectedProvider, selectedModel, responseLanguage = 'auto' }) {
  const { t } = useTranslation();
  const [docs, setDocs] = useState([]);
  const [consentOnUpload, setConsentOnUpload] = useState(false);
  const [query, setQuery] = useState('');
  const [generateAnswer, setGenerateAnswer] = useState(true);
  const [ragResult, setRagResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadDocs = async () => {
    const data = await api('knowledge/documents/');
    setDocs(data);
  };

  useEffect(() => {
    loadDocs().catch((e) => setError(e.message));
  }, []);

  const handleUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('external_ai_consent', String(consentOnUpload));
      const created = await uploadFile('knowledge/documents/', fd);
      setDocs((prev) => [created, ...prev]);
      setNotice(`Indexed "${created.filename}" into ${created.chunk_count} chunks.`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  };

  const toggleConsent = async (doc) => {
    try {
      const updated = await api(`knowledge/documents/${doc.id}/`, 'PATCH', {
        external_ai_consent: !doc.external_ai_consent,
      });
      setDocs((prev) => prev.map((d) => (d.id === doc.id ? updated : d)));
    } catch (err) {
      setError(err.message);
    }
  };

  const deleteDoc = async (id) => {
    try {
      await api(`knowledge/documents/${id}/`, 'DELETE');
      setDocs((prev) => prev.filter((d) => d.id !== id));
    } catch (err) {
      setError(err.message);
    }
  };

  const runQuery = async (e) => {
    e?.preventDefault();
    if (!query.trim()) return;
    setBusy(true);
    setError('');
    try {
      const res = await api('knowledge/query/', 'POST', {
        query,
        generate_answer: generateAnswer,
        provider: selectedProvider,
        model_id: selectedModel,
        target_language: responseLanguage,
      });
      setRagResult(res);
      return Boolean(res);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  useAgentPage('knowledge',{busy,fields:{query:field(query,setQuery),answer:toggle(generateAnswer,setGenerateAnswer)},
    actions:{run:button('Knowledge search completed',()=>runQuery(),{enabled:!!query.trim()})}
  });

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-white text-[#111827]">
      <PageTransition className="max-w-6xl mx-auto space-y-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2.5 text-[#111827]">
            <Database className="w-6 h-6 text-[#7C3AED]" /> {t('knowledge.title', 'Knowledge Base & RAG')}
          </h1>
          <p className="text-xs text-[#6B7280] mt-1">
            {t('knowledge.subtitle', 'Upload PDF, DOCX, TXT, CSV, JSON, or Markdown files. Strict per-user isolation and untrusted-document prompt protection enabled.')}
          </p>
        </div>

        <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2.5">
          <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <span>
            {t('knowledge.securityBanner', 'Uploaded documents are stored per user, treated as untrusted data (not system instructions), and never sent to external AI APIs without your consent toggle.')}
          </span>
        </div>

        {error && <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs">{error}</div>}
        {notice && <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs">{notice}</div>}

        <div className="grid lg:grid-cols-3 gap-6">
          <div className="space-y-4">
            <div className="p-5 rounded-2xl bg-white border border-[#E5E7EB] shadow-nexus-xs space-y-3">
              <h2 className="font-semibold text-sm text-[#111827]">{t('knowledge.uploadLabel', 'Upload Document')}</h2>
              <label className="flex items-start gap-2 text-xs text-[#6B7280] cursor-pointer">
                <input
                  type="checkbox"
                  checked={consentOnUpload}
                  onChange={(e) => setConsentOnUpload(e.target.checked)}
                  className="mt-0.5 accent-[#7C3AED]"
                />
                <span>{t('knowledge.consentCheckbox', 'Allow external AI synthesis on uploaded document')}</span>
              </label>
              <label className="block border-2 border-dashed border-[#D1D5DB] hover:border-[#7C3AED] bg-[#F8F9FC] rounded-2xl p-6 text-center cursor-pointer transition">
                <Upload className="w-6 h-6 mx-auto text-[#7C3AED] mb-2" />
                <div className="text-xs font-medium text-[#111827]">Choose PDF, DOCX, TXT, CSV, JSON, or MD</div>
                <div className="text-[11px] text-[#6B7280] mt-1">Max 5 MB per file</div>
                <input type="file" accept=".pdf,.txt,.docx,.csv,.json,.md" onChange={handleUpload} className="hidden" disabled={busy} />
              </label>
            </div>

            <div className="p-4 rounded-2xl bg-white border border-[#E5E7EB] shadow-nexus-xs space-y-2.5">
              <h3 className="font-semibold text-xs uppercase tracking-wider text-[#6B7280]">Your Indexed Documents ({docs.length})</h3>
              {docs.length === 0 ? (
                <p className="text-xs text-[#6B7280]">{t('knowledge.noDocs', 'No documents uploaded yet.')}</p>
              ) : (
                docs.map((d) => (
                  <div key={d.id} className="p-3 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-[#111827] truncate flex items-center gap-1.5">
                        <FileText className="w-3.5 h-3.5 text-[#7C3AED] shrink-0" />
                        {d.filename}
                      </span>
                      <button type="button" onClick={() => deleteDoc(d.id)} className="text-rose-600 hover:bg-rose-50 p-1 rounded" aria-label="Delete document">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-[#6B7280]">
                      <span>{d.file_type.toUpperCase()} · {d.chunk_count} chunks</span>
                      <button
                        type="button"
                        onClick={() => toggleConsent(d)}
                        className={`px-2 py-0.5 rounded-full border font-medium ${
                          d.external_ai_consent
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                            : 'bg-white border-[#E5E7EB] text-[#6B7280]'
                        }`}
                      >
                        {d.external_ai_consent ? 'AI Consent: On' : 'Local Only'}
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="lg:col-span-2 space-y-4">
            <form onSubmit={runQuery} className="p-5 rounded-2xl bg-white border border-[#E5E7EB] shadow-nexus-xs space-y-3">
              <h2 className="font-semibold text-sm text-[#111827]">{t('knowledge.askTitle', 'Ask Your Documents')}</h2>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  required
                  data-agent-field="knowledge.query" value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={t('knowledge.queryPlaceholder', 'Ask a question across your uploaded Knowledge Base…')}
                  className="flex-1 px-3.5 py-2.5 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] focus:bg-white text-sm text-[#111827] focus:outline-none focus:border-[#7C3AED]"
                />
                <button
                  type="submit"
                  disabled={busy || !query.trim()}
                  className="px-4 py-2.5 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50 transition"
                >
                  <Search className="w-4 h-4" /> {t('common.search', 'Search')}
                </button>
              </div>
              <label className="inline-flex items-center gap-2 text-xs text-[#6B7280] cursor-pointer">
                <input
                  type="checkbox"
                  checked={generateAnswer}
                  onChange={(e) => setGenerateAnswer(e.target.checked)}
                  className="accent-[#7C3AED]"
                />
                Synthesize grounded AI answer (requires External AI Consent on matched documents)
              </label>
            </form>

            {ragResult && (
              <div className="space-y-4">
                {ragResult.notice && (
                  <div className="p-3 rounded-xl bg-[#F5F3FF] border border-[#DDD6FE] text-[#4C1D95] text-xs">
                    {ragResult.notice}
                  </div>
                )}

                {ragResult.answer && (
                  <div className="p-5 rounded-2xl bg-white border border-[#E5E7EB] shadow-nexus-xs space-y-2">
                    <div className="text-xs font-semibold text-[#7C3AED]">
                      Grounded Answer · {ragResult.provider} · {ragResult.model}
                    </div>
                    <MarkdownView content={ragResult.answer} />
                  </div>
                )}

                <div className="space-y-2.5">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[#6B7280]">
                    Retrieved Citations ({ragResult.excerpts?.length || 0})
                  </h3>
                  {(ragResult.excerpts || []).map((ex, i) => (
                    <div key={`${ex.document_id}-${ex.chunk_index}`} className="p-4 rounded-2xl bg-[#F8F9FC] border border-[#E5E7EB] space-y-1.5 text-xs">
                      <div className="flex items-center justify-between text-[#6D28D9] font-semibold">
                        <span>[Source {i + 1}] {ex.filename} · Chunk #{ex.chunk_index}</span>
                        <span>Score: {ex.score}</span>
                      </div>
                      <p className="text-[#4B5563] whitespace-pre-wrap leading-relaxed">{ex.excerpt}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </PageTransition>
    </div>
  );
}
