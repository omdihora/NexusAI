import {useAgentPage,field,choice,toggle,button,text} from '../features/voice-agent/registry';
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Bookmark, Check, Copy, Trash2 } from 'lucide-react';
import MarkdownView from '../components/MarkdownView';
import { PageTransition } from '../components/ui/Primitives';
import { api } from '../services/api';

export default function SavedResponses() {
  const { t } = useTranslation();
  const [loaded,setLoaded]=useState(false);
  const [items, setItems] = useState([]);
  const [copiedId, setCopiedId] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api('saved-responses/')
      .then(rows=>{setItems(rows);setLoaded(true)})
      .catch((e) => setError(e.message));
  }, []);

  const handleDelete = async (id) => {
    try {
      await api(`saved-responses/${id}/`, 'DELETE');
      setItems((prev) => prev.filter((x) => x.id !== id));
      return true;
    } catch (e) {
      setError(e.message);
    }
  };

  const [search,setSearch]=useState('');
  const visible=items.filter(item=>(item.title+' '+item.content).toLowerCase().includes(search.toLowerCase()));
  useAgentPage('saved',{ready:loaded,fields:{search:field(search,setSearch,text.catch(''))},
    actions:{first:button('Opened the first saved response',()=>{const el=document.getElementById('saved-'+visible[0].id);el?.scrollIntoView();return !!el},{enabled:!!visible.length}),
      remove:button('Remove the first visible saved response',()=>handleDelete(visible[0].id),{enabled:!!visible.length,confirm:true})}
  });

  return (
    <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-white text-[#111827]">
      <PageTransition className="max-w-4xl mx-auto space-y-6">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2.5 text-[#111827]">
            <Bookmark className="w-6 h-6 text-[#7C3AED]" /> {t('saved.title', 'Saved Responses')}
          </h1>
          <p className="text-xs text-[#6B7280] mt-1">{t('saved.subtitle', 'Your bookmarked AI outputs stored in the database.')}</p>
        </div>

        {error && <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs">{error}</div>}

        <input aria-label="Search saved responses" data-agent-field="saved.search" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Search saved responses" className="w-full rounded-lg bg-transparent border p-2"/>
        {visible.length === 0 ? (
          <div className="p-8 rounded-2xl bg-[#F8F9FC] border border-[#E5E7EB] text-center text-sm text-[#6B7280]">
            {t('saved.empty', 'No saved responses yet. Click "Save" on any assistant message in AI Chat.')}
          </div>
        ) : (
          <div className="space-y-4">
            {visible.map((item) => (
              <div id={"saved-"+item.id} key={item.id} className="p-5 rounded-2xl bg-white border border-[#E5E7EB] shadow-nexus-xs space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="font-semibold text-sm text-[#111827]">{item.title}</h2>
                    <span className="text-[11px] text-[#6B7280]">{item.model || 'NexusAI'}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        await navigator.clipboard.writeText(item.content);
                        setCopiedId(item.id);
                        setTimeout(() => setCopiedId(null), 1500);
                      }}
                      className="p-1.5 rounded-lg border border-[#E5E7EB] hover:border-[#7C3AED] text-[#6B7280] hover:text-[#111827] transition"
                      aria-label="Copy saved response"
                    >
                      {copiedId === item.id ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(item.id)}
                      className="p-1.5 rounded-lg border border-[#E5E7EB] hover:border-rose-300 hover:bg-rose-50 text-rose-600 transition"
                      aria-label="Delete saved response"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <div className="text-sm">
                  <MarkdownView content={item.content} />
                </div>
              </div>
            ))}
          </div>
        )}
      </PageTransition>
    </div>
  );
}
