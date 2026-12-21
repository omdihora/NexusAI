import {useAgentPage,field,choice,toggle,button,text} from '../features/voice-agent/registry';
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { motion } from 'framer-motion';
import { Bot, CheckCircle2, Clock, Play, Plus, ShieldCheck, Trash2, XCircle } from 'lucide-react';
import MarkdownView from '../components/MarkdownView';
import WebSearchResults from '../components/WebSearchResults';
import { PageTransition } from '../components/ui/Primitives';
import { api } from '../services/api';

export default function AgentsWorkspace({ selectedProvider, selectedModel, responseLanguage = 'auto' }) {
  const { t } = useTranslation();
  const [agents, setAgents] = useState({ predefined: [], custom: [] });
  const [executions, setExecutions] = useState([]);
  const [selectedSlug, setSelectedSlug] = useState('coding-agent');
  const [objective, setObjective] = useState('');
  const [useRag, setUseRag] = useState(false);
  const [searchMode, setSearchMode] = useState('auto');
  const [requireConfirm, setRequireConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [showBuilder, setShowBuilder] = useState(false);
  const [form, setForm] = useState({
    name: '',
    description: '',
    system_prompt: '',
    instructions: '',
    temperature: 0.5,
    max_tokens: 1024,
  });

  const loadAll = async () => {
    const [aData, eData] = await Promise.all([api('agents/'), api('agents/executions/')]);
    setAgents(aData);
    setExecutions(eData);
  };

  useEffect(() => {
    loadAll().catch((e) => setError(e.message));
  }, []);

  const allAgents = [...agents.predefined, ...agents.custom];
  const currentAgent = allAgents.find((a) => a.slug === selectedSlug) || allAgents[0];

  const handleRun = async (e) => {
    e?.preventDefault();
    if (!objective.trim() || !currentAgent) return;
    setBusy(true);
    setError('');
    try {
      const ex = await api('agents/executions/', 'POST', {
        agent_slug: currentAgent.slug,
        objective,
        provider: selectedProvider,
        model_id: selectedModel,
        use_rag: useRag,
        search_mode: searchMode,
        require_confirmation: requireConfirm,
        target_language: responseLanguage,
      });
      setExecutions((prev) => [ex, ...prev]);
      setObjective('');
      return Boolean(ex);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleConfirm = async (id) => {
    setBusy(true);
    setError('');
    try {
      const updated = await api(`agents/executions/${id}/confirm/`, 'POST', {
        provider: selectedProvider,
        model_id: selectedModel,
        target_language: responseLanguage,
      });
      setExecutions((prev) => prev.map((x) => (x.id === id ? updated : x)));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleCreateCustom = async (e) => {
    e.preventDefault();
    setError('');
    try {
      const created = await api('agents/', 'POST', form);
      setAgents((prev) => ({ ...prev, custom: [created, ...prev.custom] }));
      setSelectedSlug(created.slug);
      setShowBuilder(false);
      setForm({ name: '', description: '', system_prompt: '', instructions: '', temperature: 0.5, max_tokens: 1024 });
    } catch (err) {
      setError(err.message);
    }
  };

  const handleDeleteCustom = async (id) => {
    try {
      await api(`agents/${id}/`, 'DELETE');
      setAgents((prev) => ({ ...prev, custom: prev.custom.filter((c) => c.id !== id) }));
    } catch (err) {
      setError(err.message);
    }
  };

  useAgentPage('agents',{busy,options:allAgents.map(a=>({value:a.slug,names:[a.name,a.slug]})),
    fields:{agent:choice(selectedSlug,setSelectedSlug,allAgents.map(a=>a.slug)),objective:field(objective,setObjective),rag:toggle(useRag,setUseRag)},
    actions:{run:button('Agent request submitted',()=>handleRun(),{enabled:!!currentAgent&&!!objective.trim(),confirm:true}),
      builder:button('Opened agent builder',()=>{setShowBuilder(true);return true})}
  });

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-white text-[#111827]">
      <PageTransition className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2.5 text-[#111827]">
              <Bot className="w-6 h-6 text-[#7C3AED]" /> {t('agents.title', 'AI Agents Workspace')}
            </h1>
            <p className="text-xs text-[#6B7280] mt-1">
              {t('agents.subtitle', '10 specialized predefined agents plus custom database-persisted agents with controlled multi-step workflows.')}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowBuilder((v) => !v)}
            className="px-4 py-2 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-nexus-xs transition"
          >
            <Plus className="w-4 h-4" /> {showBuilder ? t('agents.closeBuilder', 'Close Builder') : t('agents.createCustom', 'Create Custom Agent')}
          </button>
        </div>

        {error && <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs">{error}</div>}

        {showBuilder && (
          <motion.form
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            onSubmit={handleCreateCustom}
            className="p-5 rounded-2xl bg-[#F8F9FC] border border-[#E5E7EB] space-y-4"
          >
            <h2 className="font-semibold text-sm text-[#111827]">{t('agents.builderTitle', 'Custom Agent Builder')}</h2>
            <div className="grid sm:grid-cols-2 gap-3">
              <input
                required
                placeholder={t('agents.agentNamePlaceholder', 'Agent name')}
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="px-3 py-2 rounded-xl bg-white border border-[#E5E7EB] focus:border-[#7C3AED] focus:outline-none text-sm"
              />
              <input
                placeholder={t('agents.descPlaceholder', 'Short description')}
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                className="px-3 py-2 rounded-xl bg-white border border-[#E5E7EB] focus:border-[#7C3AED] focus:outline-none text-sm"
              />
            </div>
            <textarea
              required
              rows={3}
              placeholder={t('agents.sysPromptPlaceholder', 'System prompt (role, expertise, safety rules)')}
              value={form.system_prompt}
              onChange={(e) => setForm({ ...form, system_prompt: e.target.value })}
              className="w-full px-3 py-2 rounded-xl bg-white border border-[#E5E7EB] focus:border-[#7C3AED] focus:outline-none text-sm"
            />
            <textarea
              rows={2}
              placeholder={t('agents.instructionsPlaceholder', 'Additional instructions (optional)')}
              value={form.instructions}
              onChange={(e) => setForm({ ...form, instructions: e.target.value })}
              className="w-full px-3 py-2 rounded-xl bg-white border border-[#E5E7EB] focus:border-[#7C3AED] focus:outline-none text-sm"
            />
            <div className="flex flex-wrap gap-4 text-xs text-[#374151]">
              <label className="flex items-center gap-2">
                Temperature
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  max="1.5"
                  value={form.temperature}
                  onChange={(e) => setForm({ ...form, temperature: e.target.value })}
                  className="w-20 px-2 py-1 rounded-lg bg-white border border-[#E5E7EB]"
                />
              </label>
              <label className="flex items-center gap-2">
                Max Tokens
                <input
                  type="number"
                  min="128"
                  max="4096"
                  value={form.max_tokens}
                  onChange={(e) => setForm({ ...form, max_tokens: e.target.value })}
                  className="w-24 px-2 py-1 rounded-lg bg-white border border-[#E5E7EB]"
                />
              </label>
            </div>
            <button type="submit" className="px-4 py-2 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs font-semibold">
              {t('agents.createAgentBtn', 'Create Agent')}
            </button>
          </motion.form>
        )}

        <div className="grid lg:grid-cols-3 gap-6">
          <div className="space-y-2 max-h-[540px] overflow-y-auto pr-1">
            {allAgents.map((a) => (
              <div
                key={a.slug}
                onClick={() => setSelectedSlug(a.slug)}
                className={`p-3.5 rounded-2xl border cursor-pointer transition flex items-start justify-between gap-2 ${
                  currentAgent?.slug === a.slug
                    ? 'bg-[#F5F3FF] border-[#7C3AED]/50 shadow-nexus-xs'
                    : 'bg-white border-[#E5E7EB] hover:border-[#D1D5DB] hover:bg-[#F8F9FC]'
                }`}
              >
                <div className="space-y-1 min-w-0">
                  <div className="font-semibold text-sm text-[#111827] flex items-center gap-2 flex-wrap">
                    <span className="truncate">{a.name}</span>
                    {a.is_custom && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#F5F3FF] text-[#6D28D9] border border-[#DDD6FE]">Custom</span>
                    )}
                  </div>
                  <p className="text-xs text-[#6B7280] line-clamp-2">{a.description}</p>
                </div>
                {a.is_custom && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteCustom(a.id);
                    }}
                    className="p-1 text-rose-600 hover:bg-rose-50 rounded"
                    aria-label="Delete custom agent"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>

          <div className="lg:col-span-2 space-y-5">
            {currentAgent && (
              <form onSubmit={handleRun} className="p-5 rounded-2xl bg-white border border-[#E5E7EB] shadow-nexus-xs space-y-4">
                <div>
                  <h2 className="font-bold text-lg text-[#111827]">{currentAgent.name}</h2>
                  <p className="text-xs text-[#6B7280] mt-0.5">{currentAgent.description}</p>
                </div>
                <textarea
                  rows={3}
                  required
                  data-agent-field="agents.objective" value={objective}
                  onChange={(e) => setObjective(e.target.value)}
                  placeholder={t('agents.objectivePlaceholder', 'Describe the task objective for this agent…')}
                  className="w-full p-3 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] focus:bg-white text-sm text-[#111827] focus:outline-none focus:border-[#7C3AED]"
                />
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap gap-4 text-xs text-[#6B7280]">
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input type="checkbox" checked={useRag} onChange={(e) => setUseRag(e.target.checked)} className="accent-[#7C3AED]" />
                      {t('agents.useRagLabel', 'Ground with Knowledge Base (RAG)')}
                    </label>
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input type="checkbox" checked={requireConfirm} onChange={(e) => setRequireConfirm(e.target.checked)} className="accent-[#7C3AED]" />
                      {t('agents.requireConfirmLabel', 'Require manual confirmation')}
                    </label>
                    <label className="inline-flex items-center gap-2">
                      <span>Web Search:</span>
                      <select
                        value={searchMode}
                        onChange={(e) => setSearchMode(e.target.value)}
                        className="px-2 py-1 rounded-lg bg-[#F8F9FC] border border-[#E5E7EB] text-xs text-[#111827]"
                      >
                        <option value="auto">Auto Search</option>
                        <option value="always">Always Search</option>
                        <option value="off">Search Off</option>
                      </select>
                    </label>
                  </div>
                  <button
                    type="submit"
                    disabled={busy || !objective.trim()}
                    className="px-4 py-2 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 transition"
                  >
                    <Play className="w-3.5 h-3.5" /> {busy ? t('agents.running', 'Running…') : t('agents.runAgent', 'Run Agent')}
                  </button>
                </div>
              </form>
            )}

            <div className="space-y-4">
              {executions.map((ex) => (
                <div key={ex.id} className="p-5 rounded-2xl bg-white border border-[#E5E7EB] shadow-nexus-xs space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-semibold text-sm text-[#111827]">{ex.objective}</div>
                    <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-[#F5F3FF] text-[#6D28D9] border border-[#DDD6FE] font-medium">
                      {ex.agent_slug} · {ex.status} {ex.duration_ms ? `· ${ex.duration_ms}ms` : ''}
                    </span>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-2">
                    {ex.steps.map((st) => (
                      <div key={st.step_number} className="p-2.5 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] text-xs flex items-center gap-2">
                        {st.status === 'completed' ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        ) : st.status === 'failed' ? (
                          <XCircle className="w-4 h-4 text-rose-600 shrink-0" />
                        ) : (
                          <Clock className="w-4 h-4 text-amber-600 shrink-0" />
                        )}
                        <div className="min-w-0">
                          <div className="font-medium text-[#111827] truncate">
                            {st.step_number}. {st.title}
                          </div>
                          <div className="text-[11px] text-[#6B7280]">{st.tool_name}</div>
                        </div>
                      </div>
                    ))}
                  </div>

                  {ex.status === 'awaiting_confirmation' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleConfirm(ex.id)}
                      className="px-4 py-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 hover:bg-amber-100 text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <ShieldCheck className="w-4 h-4" /> {t('agents.approveConfirm', 'Approve & Execute Step')}
                    </button>
                  )}

                  {ex.error_message && (
                    <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs">
                      {ex.error_message}
                    </div>
                  )}

                  {ex.final_response && (
                    <div className="p-4 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] text-sm space-y-2">
                      <MarkdownView content={ex.final_response} />
                      {(() => {
                        const s2 = ex.steps?.find((st) => st.step_number === 2)?.output_data;
                        if (!s2?.citations?.length && !s2?.rich_cards?.length) return null;
                        return (
                          <WebSearchResults
                            citations={s2.citations || []}
                            routingInfo={{ rich_cards: s2.rich_cards || [], search_queries: s2.queries || [] }}
                          />
                        );
                      })()}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      </PageTransition>
    </div>
  );
}
