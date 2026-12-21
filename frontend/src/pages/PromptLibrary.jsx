import {useAgentPage,field,choice,toggle,button,text} from '../features/voice-agent/registry';
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { BookOpen, Check, Copy, Edit3, Heart, Play, Plus, Search, Trash2 } from 'lucide-react';
import { PageTransition } from '../components/ui/Primitives';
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

  const request=React.useRef(0);
  const [loaded,setLoaded]=useState(null);
  const filter=JSON.stringify([q,category,favOnly]);
  const load = async () => {
    const id=++request.current;
    const params = new URLSearchParams();
    if (q) params.set('q', q);
    if (category && category !== 'All') params.set('category', category);
    if (favOnly) params.set('favorites', 'true');
    const res = await api(`prompts/?${params.toString()}`);
    if(id!==request.current) return;
    setLoaded(filter);
    setData(res);
  };

  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, [q, category, favOnly]);

  const handleSave = async (e) => {
    e?.preventDefault();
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
      return true;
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

  useAgentPage('prompts',{ready:loaded===filter,fields:{search:field(q,setQ,text.catch('')),
    favorites:toggle(favOnly,setFavOnly),category:choice(category,setCategory,['All',...data.categories]),
    ...(showForm?{title:field(form.title,title=>setForm(old=>({...old,title}))),content:field(form.content,content=>setForm(old=>({...old,content})))}:{})},
    actions:{
      create:button('New prompt form opened',()=>{setEditingId(null);setForm({title:'',category:'Programming',description:'',content:''});setShowForm(true);return true},{enabled:!showForm}),
      edit:button('Editing the first prompt',()=>{const p=data.prompts[0];setEditingId(p.id);setForm({title:p.title,category:p.category,description:p.description,content:p.content});setShowForm(true);return true},{enabled:!!data.prompts[0]&&!data.prompts[0].is_system&&!showForm}),
      close:button('Closed prompt form',()=>{setShowForm(false);return true},{enabled:showForm}),
      save:button('Save prompt',()=>handleSave(),{confirm:true,enabled:showForm&&!!form.title.trim()&&!!form.content.trim()}),
      first:button('Loaded the first prompt in chat',()=>{onUsePrompt(data.prompts[0].content);navigate('/app/chat');return true},{enabled:!!data.prompts.length&&!showForm})}
  });

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-white text-[#111827]">
      <PageTransition className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2.5 text-[#111827]">
              <BookOpen className="w-6 h-6 text-[#7C3AED]" /> {t('prompts.title', 'Prompt Library')}
            </h1>
            <p className="text-xs text-[#6B7280] mt-1">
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
            className="px-4 py-2 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-nexus-xs transition"
          >
            <Plus className="w-4 h-4" /> {showForm ? t('common.close', 'Close') : t('prompts.newCustom', 'New Custom Prompt')}
          </button>
        </div>

        {error && <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs">{error}</div>}

        {showForm && (
          <form onSubmit={handleSave} className="p-5 rounded-2xl bg-[#F8F9FC] border border-[#E5E7EB] space-y-3">
            <h2 className="font-semibold text-sm text-[#111827]">{editingId ? t('prompts.editTitle', 'Edit Custom Prompt') : t('prompts.createTitle', 'Create Custom Prompt')}</h2>
            <div className="grid sm:grid-cols-2 gap-3">
              <input
                required
                placeholder={t('prompts.titlePlaceholder', 'Prompt title')}
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                className="px-3 py-2 rounded-xl bg-white border border-[#E5E7EB] text-sm"
              />
              <select
                value={form.category}
                onChange={(e) => setForm({ ...form, category: e.target.value })}
                className="px-3 py-2 rounded-xl bg-white border border-[#E5E7EB] text-sm"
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
              className="w-full px-3 py-2 rounded-xl bg-white border border-[#E5E7EB] text-sm"
            />
            <textarea
              required
              rows={4}
              placeholder={t('prompts.contentPlaceholder', 'Prompt template content…')}
              value={form.content}
              onChange={(e) => setForm({ ...form, content: e.target.value })}
              className="w-full px-3 py-2 rounded-xl bg-white border border-[#E5E7EB] text-sm"
            />
            <button type="submit" className="px-4 py-2 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white text-xs font-semibold">
              {t('common.save', 'Save')}
            </button>
          </form>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-4 h-4 text-[#6B7280] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              data-agent-field="prompts.search" value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={t('prompts.searchPlaceholder', 'Search prompts…')}
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] focus:bg-white text-sm text-[#111827] focus:outline-none focus:border-[#7C3AED]"
            />
          </div>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="px-3 py-2 rounded-xl bg-white border border-[#E5E7EB] text-sm text-[#111827]"
          >
            <option value="All">{t('common.all', 'All')}</option>
            {data.categories.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => setFavOnly((v) => !v)}
            className={`px-3.5 py-2 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 transition ${
              favOnly ? 'bg-rose-50 border-rose-200 text-rose-700' : 'bg-white border-[#E5E7EB] text-[#374151] hover:bg-[#F8F9FC]'
            }`}
          >
            <Heart className="w-3.5 h-3.5" /> {t('prompts.favoritesOnly', 'Favorites')}
          </button>
        </div>

        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
          {data.prompts.map((p) => (
            <div key={p.id} className="p-4 rounded-2xl bg-white border border-[#E5E7EB] hover:border-[#D1D5DB] shadow-nexus-xs flex flex-col justify-between gap-3 transition">
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[#F5F3FF] text-[#6D28D9] border border-[#DDD6FE]">
                    {p.category}
                  </span>
                  <button type="button" onClick={() => toggleFav(p.id)} aria-label="Favorite prompt">
                    <Heart className={`w-4 h-4 ${p.is_favorite ? 'fill-rose-500 text-rose-500' : 'text-[#9CA3AF] hover:text-rose-500'}`} />
                  </button>
                </div>
                <h3 className="font-semibold text-sm text-[#111827]">{p.title}</h3>
                {p.description && <p className="text-xs text-[#6B7280]">{p.description}</p>}
                <pre className="p-2.5 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] text-[11px] text-[#4B5563] whitespace-pre-wrap max-h-28 overflow-hidden font-mono">
                  {p.content}
                </pre>
              </div>

              <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#E5E7EB] text-xs">
                <button
                  type="button"
                  onClick={() => {
                    onUsePrompt(p.content);
                    navigate('/app/chat');
                  }}
                  className="px-3 py-1.5 rounded-lg bg-[#7C3AED] hover:bg-[#6D28D9] text-white font-medium inline-flex items-center gap-1 transition"
                >
                  <Play className="w-3 h-3" /> {t('prompts.useInChat', 'Use in Chat')}
                </button>
                <div className="flex items-center gap-2 text-[#6B7280]">
                  <button
                    type="button"
                    onClick={async () => {
                      await navigator.clipboard.writeText(p.content);
                      setCopiedId(p.id);
                      setTimeout(() => setCopiedId(null), 1400);
                    }}
                    className="hover:text-[#7C3AED] inline-flex items-center gap-1"
                    aria-label="Copy prompt"
                  >
                    {copiedId === p.id ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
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
                        className="hover:text-[#7C3AED]"
                        aria-label="Edit prompt"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      <button type="button" onClick={() => deletePrompt(p.id)} className="hover:text-rose-600" aria-label="Delete prompt">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      </PageTransition>
    </div>
  );
}
