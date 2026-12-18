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
  Search,
  Settings,
  Share2,
  ShieldCheck,
  Swords,
  Trash2,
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

  const navItems = [
    { to: '/app/chat', label: t('nav.aiChat', 'AI Chat'), icon: MessageSquare },
    { to: '/app/assistant', label: t('nav.lifeAssistant', 'Life Assistant'), icon: CalendarCheck2 },
    { to: '/app/agents', label: t('nav.aiAgents', 'AI Agents'), icon: Bot },
    { to: '/app/arena', label: t('nav.modelArena', 'Model Arena'), icon: Swords },
    { to: '/app/research', label: t('nav.research', 'Research'), icon: Globe },
    { to: '/app/knowledge', label: t('nav.knowledgeBase', 'Knowledge Base'), icon: Database },
    { to: '/app/prompts', label: t('nav.promptLibrary', 'Prompt Library'), icon: BookOpen },
    { to: '/app/saved', label: t('nav.savedResponses', 'Saved Responses'), icon: Bookmark },
    ...(isAdmin ? [{ to: '/admin', label: t('nav.adminConsole', 'Admin Console'), icon: ShieldCheck }] : []),
    { to: '/app/settings', label: t('nav.settings', 'Settings'), icon: Settings },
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
            className="fixed inset-0 bg-black/25 backdrop-blur-[1px] z-30 lg:hidden"
            onClick={onClose}
            aria-hidden="true"
          />
        )}
      </AnimatePresence>

      <aside
        className={`fixed lg:static inset-y-0 left-0 z-40 w-[276px] shrink-0 bg-[#F8F9FC] border-r border-[#E5E7EB] flex flex-col transition-transform duration-200 ease-out ${
          open ? 'translate-x-0' : '-translate-x-full lg:hidden'
        }`}
      >
        <div className="px-4 h-14 flex items-center justify-between border-b border-[#E5E7EB] bg-white/80 backdrop-blur-sm">
          <NexusLogo size={26} />
          <button
            type="button"
            onClick={onClose}
            className="lg:hidden p-2 rounded-lg text-[#6B7280] hover:text-[#111827] hover:bg-[#F3F4F6] transition"
            aria-label={t('sidebar.closeSidebar', 'Close sidebar')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3 space-y-2.5">
          <motion.button
            whileTap={{ scale: 0.98 }}
            type="button"
            onClick={() => {
              onNewChat();
              if (window.innerWidth < 1024) onClose();
            }}
            className="w-full py-2.5 px-3.5 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white font-medium text-sm flex items-center justify-center gap-2 shadow-nexus-xs transition"
          >
            <Plus className="w-4 h-4" /> {t('sidebar.newChat', 'New Chat')}
          </motion.button>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#6B7280] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              id="sidebar-conv-search"
              name="search"
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder={t('sidebar.searchConversations', 'Search conversations…')}
              className="w-full pl-8 pr-3 py-1.5 rounded-xl text-xs bg-white border border-[#E5E7EB] text-[#111827] placeholder:text-[#9CA3AF] focus:outline-none focus:border-[#7C3AED] transition"
            />
          </div>
        </div>

        <nav className="px-2.5 space-y-0.5" aria-label="Workspace navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={() => {
                  if (window.innerWidth < 1024) onClose();
                }}
                className={({ isActive }) =>
                  `flex items-center gap-2.5 px-3 py-2 rounded-xl text-[13px] transition min-h-[38px] ${
                    isActive
                      ? 'bg-[#F5F3FF] text-[#6D28D9] font-semibold border border-[#DDD6FE]/70'
                      : 'text-[#4B5563] hover:text-[#111827] hover:bg-white'
                  }`
                }
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="px-3.5 pt-4 pb-1.5 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-[#6B7280]">
          <span>{showArchived ? t('sidebar.archivedChats', 'Archived Chats') : t('sidebar.chatHistory', 'Recent Chats')}</span>
          <button
            type="button"
            onClick={onToggleArchived}
            className="hover:text-[#7C3AED] inline-flex items-center gap-1 transition"
            title={t('sidebar.toggleArchived', 'Toggle archived conversations')}
          >
            <Archive className="w-3 h-3" />
            {showArchived ? t('common.active', 'Active') : t('common.archived', 'Archived')}
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-2.5 pb-3 space-y-3">
          {grouped.length === 0 ? (
            <p className="text-xs text-[#6B7280] px-2.5 py-2">{t('sidebar.noConversations', 'No conversations yet.')}</p>
          ) : (
            grouped.map(([label, list]) => (
              <div key={label} className="space-y-0.5">
                <div className="px-2 py-0.5 text-[11px] font-medium text-[#9CA3AF]">{t(`sidebar.groups.${label}`, label)}</div>
                {list.map((c) => (
                  <div
                    key={c.id}
                    className={`group flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs transition ${
                      activeConvId === c.id
                        ? 'bg-white text-[#6D28D9] font-medium border border-[#E5E7EB] shadow-nexus-xs'
                        : 'text-[#374151] hover:bg-white/80'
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
                          className="flex-1 min-w-0 px-2 py-1 rounded-lg bg-white border border-[#7C3AED] text-xs text-[#111827] focus:outline-none"
                        />
                        <button type="submit" aria-label="Save title" className="p-1 text-emerald-600">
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
                          {c.is_pinned && <Pin className="w-3 h-3 text-[#7C3AED] shrink-0" />}
                          <span className="truncate">{c.title}</span>
                        </button>
                        <div className="hidden group-hover:flex items-center gap-0.5 shrink-0 text-[#6B7280]">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(c.id);
                              setDraftTitle(c.title);
                            }}
                            aria-label={t('sidebar.rename', 'Rename')}
                            title={t('sidebar.rename', 'Rename')}
                            className="p-1 rounded hover:text-[#7C3AED] hover:bg-[#F5F3FF]"
                          >
                            <Edit3 className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onPatchConv(c.id, { is_pinned: !c.is_pinned })}
                            aria-label={t('sidebar.pin', 'Pin')}
                            title={t('sidebar.pin', 'Pin')}
                            className="p-1 rounded hover:text-[#7C3AED] hover:bg-[#F5F3FF]"
                          >
                            <Pin className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onPatchConv(c.id, { is_archived: !c.is_archived })}
                            aria-label={t('sidebar.archive', 'Archive')}
                            title={t('sidebar.archive', 'Archive')}
                            className="p-1 rounded hover:text-[#111827] hover:bg-[#F3F4F6]"
                          >
                            <Archive className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onPatchConv(c.id, { shared_with_admin: !c.shared_with_admin })}
                            aria-label={t('sidebar.shareSupport', 'Share with Support')}
                            title={c.shared_with_admin ? t('sidebar.stopSharing', 'Stop sharing') : t('sidebar.shareSupport', 'Share with Admin Support')}
                            className={`p-1 rounded ${c.shared_with_admin ? 'text-emerald-600' : 'hover:text-emerald-600 hover:bg-emerald-50'}`}
                          >
                            <Share2 className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteConv(c.id)}
                            aria-label={t('sidebar.deleteConv', 'Delete')}
                            title={t('sidebar.deleteConv', 'Delete')}
                            className="p-1 rounded hover:text-rose-600 hover:bg-rose-50"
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

        <div className="p-3 border-t border-[#E5E7EB] bg-white space-y-2 safe-pb">
          <div className="flex items-center gap-2.5 px-1">
            <div className="w-8 h-8 rounded-full bg-[#F5F3FF] border border-[#DDD6FE] flex items-center justify-center text-[#6D28D9] text-xs font-bold shrink-0">
              {(user?.name || user?.email || 'N')[0].toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold text-[#111827] truncate">{user?.name || 'Nexus User'}</div>
              <div className="text-[11px] text-[#6B7280] truncate">{user?.email}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="w-full py-2 px-3 rounded-xl border border-[#E5E7EB] bg-[#F8F9FC] hover:bg-rose-50 hover:border-rose-200 text-[#374151] hover:text-rose-700 text-xs font-medium flex items-center justify-center gap-2 transition"
          >
            <LogOut className="w-3.5 h-3.5" /> {t('nav.logout', 'Sign out')}
          </button>
        </div>
      </aside>
    </>
  );
}
