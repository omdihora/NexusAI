import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { NavLink } from 'react-router-dom';
import {
  Archive,
  Bookmark,
  Bot,
  BookOpen,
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
  ShieldAlert,
  Sparkles,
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
    { to: '/app/agents', label: t('nav.aiAgents', 'AI Agents'), icon: Bot },
    { to: '/app/arena', label: t('nav.modelArena', 'Model Arena'), icon: Swords },
    { to: '/app/research', label: t('nav.research', 'Research'), icon: Globe },
    { to: '/app/knowledge', label: t('nav.knowledgeBase', 'Knowledge Base'), icon: Database },
    { to: '/app/prompts', label: t('nav.promptLibrary', 'Prompt Library'), icon: BookOpen },
    { to: '/app/saved', label: t('nav.savedResponses', 'Saved Responses'), icon: Bookmark },
    ...(isAdmin ? [{ to: '/admin', label: t('nav.adminConsole', 'Admin Console'), icon: ShieldAlert }] : []),
    { to: '/app/settings', label: t('nav.settings', 'Settings'), icon: Settings },
  ];

  return (
    <>
      {open && (
        <div
          className="fixed inset-0 bg-black/50 z-30 lg:hidden"
          onClick={onClose}
          aria-hidden="true"
        />
      )}
      <aside
        className={`fixed lg:static inset-y-0 left-0 z-40 w-72 shrink-0 nexus-surface border-r flex flex-col transition-transform duration-200 ${
          open ? 'translate-x-0' : '-translate-x-full lg:hidden'
        }`}
      >
        <div className="p-4 flex items-center justify-between border-b border-[var(--border-color)]">
          <NexusLogo />
          <button
            type="button"
            onClick={onClose}
            className="lg:hidden p-1.5 rounded-lg hover:bg-violet-500/10"
            aria-label={t('sidebar.closeSidebar', 'Close sidebar')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-3 space-y-2.5">
          <button
            type="button"
            onClick={() => {
              onNewChat();
              if (window.innerWidth < 1024) onClose();
            }}
            className="w-full py-2.5 px-3 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 text-white font-medium text-sm flex items-center justify-center gap-2 shadow-lg shadow-violet-600/20 transition"
          >
            <Plus className="w-4 h-4" /> {t('sidebar.newChat', 'New Chat')}
          </button>

          <div className="relative">
            <Search className="w-3.5 h-3.5 nexus-muted absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              id="sidebar-conv-search"
              name="search"
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder={t('sidebar.searchConversations', 'Search conversations…')}
              className="w-full pl-8 pr-3 py-1.5 rounded-lg text-xs nexus-card border focus:outline-none focus:border-violet-500"
            />
          </div>
        </div>

        <nav className="px-2 space-y-0.5">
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
                  `flex items-center gap-2.5 px-3 py-2 rounded-xl text-sm transition ${
                    isActive
                      ? 'bg-violet-500/15 text-violet-400 font-medium'
                      : 'nexus-muted hover:text-inherit hover:bg-violet-500/5'
                  }`
                }
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="px-3 pt-3 pb-1 flex items-center justify-between text-[11px] uppercase tracking-wider nexus-muted">
          <span>{showArchived ? t('sidebar.archivedChats', 'Archived Chats') : t('sidebar.chatHistory', 'Chat History')}</span>
          <button
            type="button"
            onClick={onToggleArchived}
            className="hover:text-violet-400 inline-flex items-center gap-1"
            title={t('sidebar.toggleArchived', 'Toggle archived conversations')}
          >
            <Archive className="w-3 h-3" />
            {showArchived ? t('common.active', 'Active') : t('common.archived', 'Archived')}
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-2 pb-3 space-y-3">
          {grouped.length === 0 ? (
            <p className="text-xs nexus-muted px-3 py-2">{t('sidebar.noConversations', 'No conversations yet.')}</p>
          ) : (
            grouped.map(([label, list]) => (
              <div key={label} className="space-y-1">
                <div className="px-2 text-[11px] font-medium nexus-muted">{t(`sidebar.groups.${label}`, label)}</div>
                {list.map((c) => (
                  <div
                    key={c.id}
                    className={`group flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs transition ${
                      activeConvId === c.id
                        ? 'bg-violet-500/15 text-violet-300'
                        : 'hover:bg-violet-500/10'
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
                          className="flex-1 min-w-0 px-1.5 py-0.5 rounded nexus-card border text-xs"
                        />
                        <button type="submit" aria-label="Save title">
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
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
                          className="flex-1 min-w-0 text-left truncate flex items-center gap-1.5"
                          title={c.title}
                        >
                          {c.is_pinned && <Pin className="w-3 h-3 text-violet-400 shrink-0" />}
                          <span className="truncate">{c.title}</span>
                        </button>
                        <div className="hidden group-hover:flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingId(c.id);
                              setDraftTitle(c.title);
                            }}
                            aria-label={t('sidebar.rename', 'Rename')}
                            title={t('sidebar.rename', 'Rename')}
                            className="p-0.5 hover:text-violet-400"
                          >
                            <Edit3 className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onPatchConv(c.id, { is_pinned: !c.is_pinned })}
                            aria-label={t('sidebar.pin', 'Pin')}
                            title={t('sidebar.pin', 'Pin')}
                            className="p-0.5 hover:text-violet-400"
                          >
                            <Pin className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onPatchConv(c.id, { is_archived: !c.is_archived })}
                            aria-label={t('sidebar.archive', 'Archive')}
                            title={t('sidebar.archive', 'Archive')}
                            className="p-0.5 hover:text-cyan-400"
                          >
                            <Archive className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onPatchConv(c.id, { shared_with_admin: !c.shared_with_admin })}
                            aria-label={t('sidebar.shareSupport', 'Share with Support')}
                            title={c.shared_with_admin ? t('sidebar.stopSharing', 'Stop sharing') : t('sidebar.shareSupport', 'Share with Admin Support')}
                            className={`p-0.5 ${c.shared_with_admin ? 'text-emerald-400' : 'hover:text-emerald-400'}`}
                          >
                            <Share2 className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteConv(c.id)}
                            aria-label={t('sidebar.deleteConv', 'Delete')}
                            title={t('sidebar.deleteConv', 'Delete')}
                            className="p-0.5 hover:text-rose-400"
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

        <div className="p-3 border-t border-[var(--border-color)] space-y-2">
          <div className="flex items-center gap-2.5 px-1">
            <div className="w-8 h-8 rounded-full bg-gradient-to-br from-violet-500 to-cyan-500 flex items-center justify-center text-white text-xs font-semibold shrink-0">
              {(user?.name || user?.email || 'N')[0].toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold truncate">{user?.name || 'Nexus User'}</div>
              <div className="text-[11px] nexus-muted truncate">{user?.email}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={onLogout}
            className="w-full py-2 px-3 rounded-xl border border-[var(--border-color)] hover:border-rose-500/50 hover:text-rose-400 text-xs flex items-center justify-center gap-2 transition"
          >
            <LogOut className="w-3.5 h-3.5" /> {t('nav.logout', 'Sign out')}
          </button>
        </div>
      </aside>
    </>
  );
}
