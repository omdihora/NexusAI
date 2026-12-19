import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { NavLink } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Archive,
  Bookmark,
  Bot,
  BookOpen,
  CalendarCheck2,
  Check,
  Database,
  Edit3,
  Globe,
  LogOut,
  MessageSquare,
  Pin,
  Plus,
  Radio,
  Search,
  Settings,
  Share2,
  ShieldCheck,
  Swords,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import { NexusLogo } from './Brand';

function groupConversations(convs) {
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startYesterday = startToday - 86400000;
  const startWeek = startToday - 7 * 86400000;

  const groups = {
    Pinned: [],
    Today: [],
    Yesterday: [],
    'Previous 7 days': [],
    Older: [],
  };

  for (const c of convs) {
    if (c.is_pinned) {
      groups.Pinned.push(c);
      continue;
    }
    const ts = new Date(c.updated_at || c.created).getTime();
    if (ts >= startToday) groups.Today.push(c);
    else if (ts >= startYesterday) groups.Yesterday.push(c);
    else if (ts >= startWeek) groups['Previous 7 days'].push(c);
    else groups.Older.push(c);
  }
  return Object.entries(groups).filter(([, list]) => list.length > 0);
}

export default function Sidebar({
  open,
  onClose,
  user,
  conversations,
  activeConvId,
  onNewChat,
  onSelectConv,
  onDeleteConv,
  onPatchConv,
  searchQuery,
  onSearchChange,
  showArchived,
  onToggleArchived,
  onLogout,
}) {
  const { t } = useTranslation();
  const [editingId, setEditingId] = useState(null);
  const [draftTitle, setDraftTitle] = useState('');

  const grouped = useMemo(() => groupConversations(conversations), [conversations]);

  const isAdmin = Boolean(
    user && (user.is_admin || user.is_staff || ['moderator', 'admin', 'superadmin'].includes(user.role))
  );

  const navGroups = [
    {
      label: 'Workspace',
      items: [
        { to: '/app/chat', label: t('nav.aiChat', 'AI Chat'), icon: MessageSquare },
        { to: '/interview', label: t('nav.interviewStudio', 'Interview Studio'), icon: Video },
        { to: '/live', label: t('nav.nexusLive', 'Nexus Live'), icon: Radio },
        { to: '/app/assistant', label: t('nav.lifeAssistant', 'Life Assistant'), icon: CalendarCheck2 },
        { to: '/app/agents', label: t('nav.aiAgents', 'AI Agents'), icon: Bot },
      ],
    },
    {
      label: 'Intelligence',
      items: [
        { to: '/app/arena', label: t('nav.modelArena', 'Model Arena'), icon: Swords },
        { to: '/app/research', label: t('nav.research', 'Research'), icon: Globe },
        { to: '/app/knowledge', label: t('nav.knowledgeBase', 'Knowledge Base'), icon: Database },
        { to: '/app/prompts', label: t('nav.promptLibrary', 'Prompt Library'), icon: BookOpen },
        { to: '/app/saved', label: t('nav.savedResponses', 'Saved Responses'), icon: Bookmark },
      ],
    },
    {
      label: 'System',
      items: [
        ...(isAdmin ? [{ to: '/admin', label: t('nav.adminConsole', 'Admin Console'), icon: ShieldCheck }] : []),
        { to: '/app/settings', label: t('nav.settings', 'Settings'), icon: Settings },
      ],
    },
  ];

  return (
    <>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            className="fixed inset-0 bg-black/60 backdrop-blur-sm z-30 lg:hidden"
            onClick={onClose}
            aria-hidden="true"
          />
        )}
      </AnimatePresence>

      <aside
        className={`fixed lg:static inset-y-0 left-0 z-40 w-[272px] shrink-0 bg-[#101014] border-r border-white/[0.07] flex flex-col transition-transform duration-200 ease-out ${
          open ? 'translate-x-0' : '-translate-x-full lg:hidden'
        }`}
      >
        <div className="px-4 h-14 flex items-center justify-between border-b border-white/[0.06]">
          <NexusLogo size={25} />
          <button
            type="button"
            onClick={onClose}
            className="lg:hidden p-2 rounded-lg text-[#9393A8] hover:text-[#F4F4F8] hover:bg-white/[0.06] transition"
            aria-label={t('sidebar.closeSidebar', 'Close sidebar')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3 space-y-2.5">
          <motion.button
            whileHover={{ scale: 1.01 }}
            whileTap={{ scale: 0.98 }}
            type="button"
            onClick={() => {
              onNewChat();
              if (window.innerWidth < 1024) onClose();
            }}
            className="w-full py-2.5 px-3.5 rounded-xl text-white font-medium text-[13px] flex items-center justify-center gap-2 transition shadow-aurora-sm"
            style={{ background: 'linear-gradient(135deg, #9D5CFF 0%, #5367FF 72%, #42D9FF 130%)' }}
          >
            <Plus className="w-4 h-4" /> {t('sidebar.newChat', 'New Chat')}
          </motion.button>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#9393A8] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              id="sidebar-conv-search"
              name="search"
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder={t('sidebar.searchConversations', 'Search conversations…')}
              className="w-full pl-8 pr-3 py-1.5 rounded-xl text-xs bg-[#17171F] border border-white/[0.08] text-[#F4F4F8] placeholder:text-[#6E6E85] focus:outline-none focus:border-[#9D5CFF]/60 transition"
            />
          </div>
        </div>

        <nav className="px-2.5 space-y-3 overflow-y-auto max-h-[46vh]" aria-label="Workspace navigation">
          {navGroups.map((group) => (
            <div key={group.label} className="space-y-0.5">
              <div className="px-2.5 pb-0.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-[#6E6E85]">
                {group.label}
              </div>
              {group.items.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    title={item.label}
                    onClick={() => {
                      if (window.innerWidth < 1024) onClose();
                    }}
                    className={({ isActive }) =>
                      `group flex items-center gap-2.5 px-3 py-1.5 rounded-xl text-[13px] transition min-h-[36px] border ${
                        isActive
                          ? 'bg-[#9D5CFF]/[0.14] text-[#F4F4F8] font-medium border-[#9D5CFF]/30 shadow-[0_0_16px_-6px_rgba(157,92,255,0.45)]'
                          : 'border-transparent text-[#9393A8] hover:text-[#F4F4F8] hover:bg-white/[0.05]'
                      }`
                    }
                  >
                    <Icon className="w-4 h-4 shrink-0 opacity-90 group-hover:text-[#B484FF] transition-colors" />
                    <span className="truncate">{item.label}</span>
                  </NavLink>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="px-3.5 pt-4 pb-1.5 flex items-center justify-between text-[10px] font-semibold uppercase tracking-[0.12em] text-[#6E6E85]">
          <span>{showArchived ? t('sidebar.archivedChats', 'Archived') : t('sidebar.chatHistory', 'Recent Chats')}</span>
          <button
            type="button"
            onClick={onToggleArchived}
            className="hover:text-[#42D9FF] inline-flex items-center gap-1 transition normal-case tracking-normal text-[11px]"
            title={t('sidebar.toggleArchived', 'Toggle archived conversations')}
          >
            <Archive className="w-3 h-3" />
            {showArchived ? t('common.active', 'Active') : t('common.archived', 'Archived')}
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-2.5 pb-3 space-y-3">
          {grouped.length === 0 ? (
            <p className="text-xs text-[#6E6E85] px-2.5 py-2">{t('sidebar.noConversations', 'No conversations yet.')}</p>
          ) : (
            grouped.map(([label, list]) => (
              <div key={label} className="space-y-0.5">
                <div className="px-2 py-0.5 text-[10px] font-medium text-[#6E6E85]">{t(`sidebar.groups.${label}`, label)}</div>
                {list.map((c) => (
                  <div
                    key={c.id}
                    className={`group flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs transition border ${
                      activeConvId === c.id
                        ? 'bg-[#1B1B24] text-[#F4F4F8] font-medium border-[#9D5CFF]/30'
                        : 'border-transparent text-[#9393A8] hover:text-[#F4F4F8] hover:bg-white/[0.04]'
                    }`}
                  >
                    {editingId === c.id ? (
                      <form
                        className="flex-1 flex items-center gap-1"
                        onSubmit={(e) => {
                          e.preventDefault();
                          onPatchConv(c.id, { title: draftTitle });
                          setEditingId(null);
                        }}
                      >
                        <input
                          value={draftTitle}
                          onChange={(e) => setDraftTitle(e.target.value)}
                          autoFocus
                          className="flex-1 min-w-0 px-2 py-1 rounded-lg bg-[#0B0B10] border border-[#9D5CFF]/60 text-xs text-[#F4F4F8] focus:outline-none"
                        />
                        <button type="submit" aria-label="Save title" className="p-1 text-emerald-400">
                          <Check className="w-3.5 h-3.5" />
                        </button>
                      </form>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            onSelectConv(c.id);
                            if (window.innerWidth < 1024) onClose();
                          }}
                          className="flex-1 min-w-0 text-left truncate flex items-center gap-1.5 py-0.5"
                          title={c.title}
                        >
                          {c.is_pinned && <Pin className="w-3 h-3 text-[#9D5CFF] shrink-0" />}
                          <span className="truncate">{c.title}</span>
                        </button>
                        <div className="hidden group-hover:flex items-center gap-0.5 shrink-0 text-[#9393A8]">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(c.id);
                              setDraftTitle(c.title);
                            }}
                            aria-label={t('sidebar.rename', 'Rename')}
                            title={t('sidebar.rename', 'Rename')}
                            className="p-1 rounded hover:text-[#F4F4F8] hover:bg-white/10"
                          >
                            <Edit3 className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onPatchConv(c.id, { is_pinned: !c.is_pinned })}
                            aria-label={t('sidebar.pin', 'Pin')}
                            title={t('sidebar.pin', 'Pin')}
                            className="p-1 rounded hover:text-[#9D5CFF] hover:bg-[#9D5CFF]/15"
                          >
                            <Pin className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onPatchConv(c.id, { is_archived: !c.is_archived })}
                            aria-label={t('sidebar.archive', 'Archive')}
                            title={t('sidebar.archive', 'Archive')}
                            className="p-1 rounded hover:text-[#F4F4F8] hover:bg-white/10"
                          >
                            <Archive className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onPatchConv(c.id, { shared_with_admin: !c.shared_with_admin })}
                            aria-label={t('sidebar.shareSupport', 'Share with Support')}
                            title={c.shared_with_admin ? t('sidebar.stopSharing', 'Stop sharing') : t('sidebar.shareSupport', 'Share with Admin Support')}
                            className={`p-1 rounded ${c.shared_with_admin ? 'text-emerald-400' : 'hover:text-emerald-400 hover:bg-emerald-500/15'}`}
                          >
                            <Share2 className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteConv(c.id)}
                            aria-label={t('sidebar.deleteConv', 'Delete')}
                            title={t('sidebar.deleteConv', 'Delete')}
                            className="p-1 rounded hover:text-rose-400 hover:bg-rose-500/15"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                ))}
              </div>
            ))
          )}
        </div>

        <div className="p-3 border-t border-white/[0.06] bg-[#0B0B0F] space-y-2 safe-pb">
          <div className="flex items-center gap-2.5 px-1">
            <div
              className="w-8 h-8 rounded-full border border-[#9D5CFF]/40 flex items-center justify-center text-[#F4F4F8] text-xs font-semibold shrink-0"
              style={{ background: 'linear-gradient(135deg, rgba(157,92,255,0.32), rgba(83,103,255,0.28))' }}
            >
              {(user?.name || user?.email || 'N')[0].toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-medium text-[#F4F4F8] truncate">{user?.name || 'Nexus User'}</div>
              <div className="text-[11px] text-[#9393A8] truncate">{user?.email}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="w-full py-1.5 px-3 rounded-xl border border-white/[0.08] bg-[#17171F] hover:bg-rose-500/15 hover:border-rose-500/35 text-[#C8C8D8] hover:text-rose-300 text-xs font-medium flex items-center justify-center gap-2 transition"
          >
            <LogOut className="w-3.5 h-3.5" /> {t('nav.logout', 'Sign out')}
          </button>
        </div>
      </aside>
    </>
  );
}
