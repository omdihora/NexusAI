import {useAgentPage,field,choice,toggle,button,text} from '../features/voice-agent/registry';
import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Award, Check, Copy, Play, Swords, Trash2 } from 'lucide-react';
import MarkdownView from '../components/MarkdownView';
import { PageTransition } from '../components/ui/Primitives';
import { api } from '../services/api';

export default function ModelArena({ modelsCatalog, responseLanguage = 'auto' }) {
  const { t } = useTranslation();
  const availableModels = useMemo(
    () => (modelsCatalog?.models || []).filter((m) => m.available),
    [modelsCatalog]
  );
  const [selected, setSelected] = useState([]);
  const [prompt, setPrompt] = useState('');
  const [comparisons, setComparisons] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copiedKey, setCopiedKey] = useState('');

  useEffect(() => {
    const validKeys = new Set(availableModels.map((m) => `${m.provider}::${m.id}`));
    setSelected((prev) => {
      const kept = prev.filter((k) => validKeys.has(k));
      if (kept.length >= 2) return kept;
      return availableModels.slice(0, 2).map((m) => `${m.provider}::${m.id}`);
    });
  }, [availableModels]);

  useEffect(() => {
    api('arena/')
      .then(setComparisons)
      .catch((e) => setError(e.message));
  }, []);

  const toggleModel = (key) => {
    setSelected((prev) => {
      if (prev.includes(key)) return prev.filter((x) => x !== key);
      if (prev.length >= 3) return [...prev.slice(1), key];
      return [...prev, key];
    });
  };

  const runArena = async (e) => {
    e?.preventDefault();
    if (!prompt.trim() || selected.length < 2) {
      setError('Select 2 or 3 configured models and enter a prompt.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const targets = selected.map((s) => {
        const [provider, model_id] = s.split('::');
        return { provider, model_id };
      });
      const res = await api('arena/', 'POST', { prompt, targets, target_language: responseLanguage });
      setComparisons((prev) => [res, ...prev]);
      setPrompt('');
      return Array.isArray(res?.results) && res.results.length>=2;
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const vote = async (compId, label) => {
    try {
      const updated = await api(`arena/${compId}/`, 'PATCH', { preferred_model: label });
      setComparisons((prev) => prev.map((c) => (c.id === compId ? updated : c)));
    } catch (err) {
      setError(err.message);
    }
  };

  const removeComp = async (compId) => {
    try {
      await api(`arena/${compId}/`, 'DELETE');
      setComparisons((prev) => prev.filter((c) => c.id !== compId));
    } catch (err) {
      setError(err.message);
    }
  };

  useAgentPage('arena',{busy,
    options:availableModels.map(m=>({value:m.provider+'::'+m.id,names:[m.id,m.name,m.label,m.provider]})),
    fields:{prompt:field(prompt,setPrompt),selected:field(selected,setSelected,
      text.array().min(2).max(3).refine(keys=>new Set(keys).size===keys.length && keys.every(k=>availableModels.some(m=>m.provider+'::'+m.id===k))))},
    actions:{run:button('Comparison completed',()=>runArena(),{enabled:!!prompt.trim()&&selected.length>=2})}
  });

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-white text-[#111827]">
      <PageTransition className="max-w-6xl mx-auto space-y-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2.5 text-[#111827]">
            <Swords className="w-6 h-6 text-[#7C3AED]" /> {t('arena.title', 'Model Arena')}
          </h1>
          <p className="text-xs text-[#6B7280] mt-1">
            {t('arena.subtitle', 'Compare 2 or 3 configured models side-by-side, inspect latency and token counts, and vote for the clearest answer.')}
          </p>
        </div>

        {error && <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs">{error}</div>}

        <form onSubmit={runArena} className="p-5 rounded-2xl bg-white border border-[#E5E7EB] shadow-nexus-xs space-y-4">
          <div className="space-y-2">
            <div className="text-xs font-semibold text-[#111827]">
              {t('arena.selectModels', 'Select 2–3 configured models ({{count}}/3 selected)', { count: selected.length })}
            </div>
            {availableModels.length === 0 ? (
              <p className="text-xs text-[#6B7280]">
                {t('arena.noActiveModels', 'No models are currently active. Add an API key in backend/.env.')}
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {availableModels.map((m) => {
                  const key = `${m.provider}::${m.id}`;
                  const active = selected.includes(key);
                  return (
                    <button
                      key={key}
                      type="button"
                      aria-pressed={active} onClick={() => toggleModel(key)}
                      className={`px-3 py-1.5 rounded-xl text-xs border transition ${
                        active
                          ? 'bg-[#F5F3FF] border-[#7C3AED] text-[#6D28D9] font-semibold'
                          : 'bg-[#F8F9FC] border-[#E5E7EB] hover:border-[#D1D5DB] text-[#6B7280]'
                      }`}
                    >
                      {m.name}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <textarea
            rows={3}
            required
            data-agent-field="arena.prompt" value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder={t('arena.promptPlaceholder', 'Enter a shared prompt to benchmark across selected models…')}
            className="w-full p-3 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] focus:bg-white text-sm text-[#111827] focus:outline-none focus:border-[#7C3AED]"
          />

          <button
            type="submit"
            disabled={busy || selected.length < 2 || !prompt.trim()}
            className="px-5 py-2.5 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs font-semibold inline-flex items-center gap-2 disabled:opacity-50 transition"
          >
            <Play className="w-4 h-4" /> {busy ? t('arena.running', 'Comparing models…') : t('arena.runComparison', 'Run Comparison')}
          </button>
        </form>

        <div className="space-y-6">
          {comparisons.map((comp) => (
            <div key={comp.id} className="p-5 rounded-2xl bg-white border border-[#E5E7EB] shadow-nexus-xs space-y-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-[11px] uppercase tracking-wider text-[#6B7280] font-semibold">Prompt</div>
                  <div className="font-semibold text-sm text-[#111827] mt-0.5">{comp.prompt}</div>
                </div>
                <button
                  type="button"
                  onClick={() => removeComp(comp.id)}
                  className="p-1.5 rounded-lg hover:bg-rose-50 text-rose-600 transition"
                  aria-label="Delete comparison"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>

              <div className={`grid gap-4 ${comp.results.length === 3 ? 'lg:grid-cols-3' : 'lg:grid-cols-2'}`}>
                {comp.results.map((res, idx) => {
                  const isWinner = comp.preferred_model === res.label;
                  const cKey = `${comp.id}-${idx}`;
                  return (
                    <div
                      key={cKey}
                      className={`p-4 rounded-2xl bg-[#F8F9FC] border flex flex-col justify-between gap-3 ${
                        isWinner ? 'border-emerald-400 ring-2 ring-emerald-100' : 'border-[#E5E7EB]'
                      }`}
                    >
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-[#6D28D9] truncate">{res.label}</span>
                          <span className="text-[#6B7280] shrink-0 font-mono text-[11px]">
                            {res.duration_ms ? `${res.duration_ms}ms` : ''} {res.token_count ? `· ${res.token_count} tok` : ''}
                          </span>
                        </div>
                        {res.ok ? (
                          <div className="text-xs leading-relaxed">
                            <MarkdownView content={res.content} />
                          </div>
                        ) : (
                          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs">
                            {res.error}
                          </div>
                        )}
                      </div>

                      {res.ok && (
                        <div className="flex items-center justify-between pt-2 border-t border-[#E5E7EB] text-xs">
                          <button
                            type="button"
                            onClick={async () => {
                              await navigator.clipboard.writeText(res.content);
                              setCopiedKey(cKey);
                              setTimeout(() => setCopiedKey(''), 1500);
                            }}
                            className="inline-flex items-center gap-1 text-[#6B7280] hover:text-[#7C3AED] transition"
                          >
                            {copiedKey === cKey ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                            Copy
                          </button>
                          <button
                            type="button"
                            onClick={() => vote(comp.id, res.label)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border transition font-medium ${
                              isWinner
                                ? 'bg-emerald-50 border-emerald-300 text-emerald-700'
                                : 'bg-white border-[#E5E7EB] hover:border-[#7C3AED] text-[#374151]'
                            }`}
                          >
                            <Award className="w-3.5 h-3.5" /> {isWinner ? 'Preferred' : 'Vote Best'}
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </PageTransition>
    </div>
  );
}
