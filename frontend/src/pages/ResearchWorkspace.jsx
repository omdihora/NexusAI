import {useAgentPage,field,choice,toggle,button,text} from '../features/voice-agent/registry';
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Globe, Info, Plus, Search, Trash2 } from 'lucide-react';
import MarkdownView from '../components/MarkdownView';
import WebSearchResults from '../components/WebSearchResults';
import { PageTransition } from '../components/ui/Primitives';
import { api } from '../services/api';

export default function ResearchWorkspace({ selectedProvider, selectedModel, responseLanguage = 'auto' }) {
  const { t } = useTranslation();
  const [topic, setTopic] = useState('');
  const [sources, setSources] = useState([{ title: '', url: '', notes: '' }]);
  const [useKb, setUseKb] = useState(true);
  const [searchMode, setSearchMode] = useState('always');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');

  const addSource = () => setSources((prev) => [...prev, { title: '', url: '', notes: '' }]);
  const updateSource = (i, field, val) =>
    setSources((prev) => prev.map((s, idx) => (idx === i ? { ...s, [field]: val } : s)));
  const removeSource = (i) => setSources((prev) => prev.filter((_, idx) => idx !== i));

  const runResearch = async (e) => {
    e?.preventDefault();
    if (!topic.trim()) return;
    setBusy(true);
    setError('');
    try {
      const data = await api('research/', 'POST', {
        topic,
        sources: sources.filter((s) => s.title || s.url || s.notes),
        use_knowledge_base: useKb,
        search_mode: searchMode,
        provider: selectedProvider,
        model_id: selectedModel,
        target_language: responseLanguage,
      });
      setResult(data);
      return !!data?.report;
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  useAgentPage('research',{busy,fields:{
    topic:field(topic,setTopic),useKb:toggle(useKb,setUseKb),
    searchMode:choice(searchMode,setSearchMode,['auto','always','off'])},
    actions:{run:button('Research completed',()=>runResearch(),{enabled:!!topic.trim()}),
      source:button('Added a source field',()=>{addSource();return true}),
      report:button('Research report',()=>{document.querySelector('[data-agent-report]')?.scrollIntoView();return !!result},{enabled:!!result})}
  });

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-white text-[#111827]">
      <PageTransition className="max-w-5xl mx-auto space-y-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2.5 text-[#111827]">
            <Globe className="w-6 h-6 text-[#7C3AED]" /> {t('research.title', 'Research Workspace')}
          </h1>
          <p className="text-xs text-[#6B7280] mt-1">
            {t('research.subtitle', 'Structured topic synthesis grounded strictly in live verified sources and your Knowledge Base.')}
          </p>
        </div>

        <div className="p-3.5 rounded-2xl bg-[#F5F3FF] border border-[#DDD6FE] text-[#4C1D95] text-xs flex items-start gap-2.5">
          <Info className="w-4 h-4 text-[#7C3AED] shrink-0 mt-0.5" />
          <span>
            {t('research.liveNoticeActive', 'Real-time internet search, URL extraction, and Google Search Grounding are active. NexusAI verifies claims across multiple sources and attaches clickable citations without fabricating URLs.')}
          </span>
        </div>

        {error && <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs">{error}</div>}

        <form onSubmit={runResearch} className="p-5 rounded-2xl bg-white border border-[#E5E7EB] shadow-nexus-xs space-y-4">
          <label className="block space-y-1.5 text-xs font-medium text-[#374151]">
            <span>{t('research.topicLabel', 'Research question or topic')}</span>
            <input
              required
              data-agent-field="research.topic" value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder={t('research.topicPlaceholder', 'e.g. Compare WebAuthn passkeys vs OAuth2 session flows for web apps')}
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] focus:bg-white text-sm text-[#111827] focus:outline-none focus:border-[#7C3AED]"
            />
          </label>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#111827]">{t('research.sourcesHeading', 'Provided Sources & Notes')}</span>
              <button type="button" onClick={addSource} className="text-xs font-medium text-[#7C3AED] hover:underline inline-flex items-center gap-1">
                <Plus className="w-3.5 h-3.5" /> {t('research.addSource', 'Add source')}
              </button>
            </div>
            {sources.map((s, idx) => (
              <div key={idx} className="p-3 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] space-y-2">
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    placeholder={t('research.sourceTitle', 'Source title')}
                    value={s.title}
                    onChange={(e) => updateSource(idx, 'title', e.target.value)}
                    className="flex-1 px-2.5 py-1.5 rounded-lg bg-white border border-[#E5E7EB] text-xs"
                  />
                  <input
                    placeholder={t('research.sourceUrl', 'Reference URL (optional)')}
                    value={s.url}
                    onChange={(e) => updateSource(idx, 'url', e.target.value)}
                    className="flex-1 px-2.5 py-1.5 rounded-lg bg-white border border-[#E5E7EB] text-xs"
                  />
                  {sources.length > 1 && (
                    <button type="button" onClick={() => removeSource(idx)} className="p-1.5 text-rose-600 self-end sm:self-center">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
                <textarea
                  rows={2}
                  placeholder={t('research.sourceNotes', 'Source excerpt or notes')}
                  value={s.notes}
                  onChange={(e) => updateSource(idx, 'notes', e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-white border border-[#E5E7EB] text-xs"
                />
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-4">
              <label className="inline-flex items-center gap-2 text-xs text-[#6B7280] cursor-pointer">
                <input type="checkbox" checked={useKb} onChange={(e) => setUseKb(e.target.checked)} className="accent-[#7C3AED]" />
                {t('research.useKb', 'Include Knowledge Base RAG retrieval')}
              </label>
              <label className="inline-flex items-center gap-2 text-xs text-[#6B7280]">
                <span>Web Search:</span>
                <select
                  value={searchMode}
                  onChange={(e) => setSearchMode(e.target.value)}
                  className="px-2 py-1 rounded-lg bg-[#F8F9FC] border border-[#E5E7EB] text-xs text-[#111827]"
                >
                  <option value="always">Always Search</option>
                  <option value="auto">Auto Search</option>
                  <option value="off">Search Off</option>
                </select>
              </label>
            </div>
            <button
              type="submit"
              disabled={busy || !topic.trim()}
              className="px-5 py-2.5 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs font-semibold inline-flex items-center gap-2 disabled:opacity-50 transition"
            >
              <Search className="w-4 h-4" /> {busy ? t('research.generating', 'Synthesizing…') : t('research.generateReport', 'Generate Research Report')}
            </button>
          </div>
        </form>

        {result && (
          <div data-agent-report className="p-6 rounded-2xl bg-white border border-[#E5E7EB] shadow-nexus-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#6B7280] border-b border-[#E5E7EB] pb-3">
              <span className="font-medium text-[#111827]">Model: {result.provider} · {result.model}</span>
              <span className="font-mono">{result.duration_ms}ms</span>
            </div>
            <MarkdownView content={result.report} />
            <WebSearchResults
              citations={result.citations}
              routingInfo={{
                rich_cards: result.rich_cards,
                search_queries: result.queries_run,
                search_providers: result.providers_used,
                web_search_used: result.live_web_search_enabled,
              }}
            />
          </div>
        )}
      </PageTransition>
    </div>
  );
}
