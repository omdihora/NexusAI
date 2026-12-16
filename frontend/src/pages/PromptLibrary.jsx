import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { BookOpen, Check, Copy, Edit3, Heart, Play, Plus, Search, Trash2 } from 'lucide-react';
import { api } from '../services/api';

export default function PromptLibrary({ onUsePrompt }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [data, setData] = useState({ categories: [], prompts: [] });
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('All');
  const [favOnly, setFavOnly] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState({ title: '', category: 'Programming', description: '', content: '' });
  const [copiedId, setCopiedId] = useState(null);
  const [error, setError] = useState('');

  const load = async () => {
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (category && category !== 'All') params.set('category', category);
    if (favOnly) params.set('favorites', 'true');
    const res = await api(`prompts/?${params.toString()}`);
    setData(res);
  };

  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, [q, category, favOnly]);

  const handleSave = async (e) => {
    e.preventDefault();
    setError('');
    try {
      if (editingId) {
        await api(`prompts/${editingId}/`, 'PATCH', form);
      } else {
        await api('prompts/', 'POST', form);
      }
      setShowForm(false);
      setEditingId(null);
      setForm({ title: '', category: 'Programming', description: '', content: '' });
      await load();
    } catch (err) {
      setError(err.message);
    }
  };

  const toggleFav = async (id) => {
    try {
      await api(`prompts/${id}/favorite/`, 'POST', {});
      await load();
    } catch (err) {
      setError(err.message);
    }
  };

  const deletePrompt = async (id) => {
    try {
      await api(`prompts/${id}/`, 'DELETE');
      await load();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold flex items-center gap-2">
              <BookOpen className="w-6 h-6 text-violet-400" /> {t('prompts.title', 'Prompt Library')}
            </h1>
            <p className="text-xs nexus-muted mt-1">
              {t('prompts.subtitle', 'Searchable prompt templates across 11 categories. Favorite, customize, copy, or launch directly in Chat.')}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setShowForm((v) => !v);
              setEditingId(null);
              setForm({ title: '', category: 'Programming', description: '', content: '' });
            }}
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 text-white text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" /> {showForm ? t('common.close', 'Close') : t('prompts.newCustom', 'New Custom Prompt')}
          </button>
        </div>

        {error && <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs">{error}</div>}

        {showForm && (
          <form onSubmit={handleSave} className="p-5 rounded-2xl nexus-card border space-y-3">
            <h2 className="font-semibold text-sm">{editingId ? t('prompts.editTitle', 'Edit Custom Prompt') : t('prompts.createTitle', 'Create Custom Prompt')}</h2>
            <div className="grid sm:grid-cols-2 gap-3">
              <input
                required
                placeholder={t('prompts.titlePlaceholder', 'Prompt title')}
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                className="px-3 py-2 rounded-xl nexus-surface border text-sm"
              />
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                className="px-3 py-2 rounded-xl nexus-surface border text-sm"
              >
                {(data.categories.length ? data.categories : ['Programming']).map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>
            <input
              placeholder={t('prompts.descPlaceholder', 'Short description')}
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
              className="w-full px-3 py-2 rounded-xl nexus-surface border text-sm"
            />
            <textarea
              required
              rows={4}
              placeholder={t('prompts.contentPlaceholder', 'Prompt template content…')}
              value={form.content}
              onChange={(e) => setForm({ ...form, content: e.target.value })}
              className="w-full px-3 py-2 rounded-xl nexus-surface border text-sm"
            />
            <button type="submit" className="px-4 py-2 rounded-xl bg-violet-600 text-white text-xs font-semibold">
              {t('common.save', 'Save')}
            </button>
          </form>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 nexus-muted absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={t('prompts.searchPlaceholder', 'Search prompts…')}
              className="w-full pl-9 pr-3 py-2 rounded-xl nexus-card border text-sm focus:outline-none focus:border-violet-500"
            />
          </div>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="px-3 py-2 rounded-xl nexus-card border text-sm"
          >
            <option value="All">{t('common.all', 'All')}</option>
            {data.categories.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setFavOnly((v) => !v)}
            className={`px-3.5 py-2 rounded-xl border text-xs inline-flex items-center gap-1.5 ${
              favOnly ? 'bg-rose-500/15 border-rose-500/40 text-rose-300' : 'nexus-card'
            }`}
          >
            <Heart className="w-3.5 h-3.5" /> {t('prompts.favoritesOnly', 'Favorites')}
          </button>
        </div>

        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
          {data.prompts.map((p) => (
            <div key={p.id} className="p-4 rounded-2xl nexus-card border flex flex-col justify-between gap-3">
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-violet-500/15 text-violet-300">
                    {p.category}
                  </span>
                  <button type="button" onClick={() => toggleFav(p.id)} aria-label="Favorite prompt">
                    <Heart className={`w-4 h-4 ${p.is_favorite ? 'fill-rose-500 text-rose-500' : 'nexus-muted'}`} />
                  </button>
                </div>
                <h3 className="font-semibold text-sm">{p.title}</h3>
                {p.description && <p className="text-xs nexus-muted">{p.description}</p>}
                <pre className="p-2.5 rounded-xl nexus-surface border text-[11px] nexus-muted whitespace-pre-wrap max-h-28 overflow-hidden">
                  {p.content}
                </pre>
              </div>

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--border-color)] text-xs">
                <button
                  type="button"
                  onClick={() => {
                    onUsePrompt(p.content);
                    navigate('/app/chat');
                  }}
                  className="px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white font-medium inline-flex items-center gap-1"
                >
                  <Play className="w-3 h-3" /> {t('prompts.useInChat', 'Use in Chat')}
                </button>
                <div className="flex items-center gap-2 nexus-muted">
                  <button
                    type="button"
                    onClick={async () => {
                      await navigator.clipboard.writeText(p.content);
                      setCopiedId(p.id);
                      setTimeout(() => setCopiedId(null), 1400);
                    }}
                    className="hover:text-violet-400 inline-flex items-center gap-1"
                  >
                    {copiedId === p.id ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                  {!p.is_system && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(p.id);
                          setForm({ title: p.title, category: p.category, description: p.description, content: p.content });
                          setShowForm(true);
                        }}
                        className="hover:text-violet-400"
                        aria-label="Edit prompt"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button type="button" onClick={() => deletePrompt(p.id)} className="hover:text-rose-400" aria-label="Delete prompt">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
