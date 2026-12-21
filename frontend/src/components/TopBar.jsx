import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { Bell, CheckCircle2, Cpu, PanelLeft, User } from 'lucide-react';
import LanguageSelector from './LanguageSelector';
import { api } from '../services/api';

export default function TopBar({
  title,
  onToggleSidebar,
  modelsCatalog,
  selectedProvider,
  selectedModel,
  onChangeSelection,
  uiLanguage = 'auto',
  onChangeUiLanguage,
  responseLanguage = 'auto',
  onChangeResponseLanguage,
  notifications,
  onRefreshNotifications,
  user,
}) {
  const { t } = useTranslation();
  const [notifOpen, setNotifOpen] = useState(false);
  const notifRef = useRef(null);

  const unread = notifications.filter((n) => !n.is_read).length;
  const availableModels = (modelsCatalog?.models || []).filter((m) => m.available);

  useEffect(() => {
    const onDocClick = (e) => {
      if (notifRef.current && !notifRef.current.contains(e.target)) {
        setNotifOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const markAllRead = async () => {
    try {
      await api('notifications/read/', 'POST', {});
      onRefreshNotifications();
    } catch {
      // ignore
    }
  };

  return (
    <header className="h-14 shrink-0 px-3 sm:px-4 bg-[#050507]/75 backdrop-blur-xl border-b border-white/[0.06] flex items-center gap-2 sm:gap-3 justify-between z-20">
      <div className="flex items-center gap-2.5 min-w-0">
        <button
          type="button"
          onClick={onToggleSidebar}
          className="p-2 rounded-lg border border-white/[0.08] bg-[#121218] hover:bg-[#1B1B24] hover:border-white/15 text-[#C8C8D8] hover:text-[#F4F4F8] transition shrink-0"
          aria-label={t('topbar.toggleSidebar', 'Toggle sidebar')}
        >
          <PanelLeft className="w-4 h-4" />
        </button>
        <h2 className="text-sm font-medium text-[#F4F4F8] truncate hidden sm:block">
          {title || t('topbar.workspaceTitle', 'NexusAI')}
        </h2>
      </div>

      <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
          <select
            id="topbar-model-select"
            name="model"
            aria-label={t('topbar.selectModel', 'Select AI model')}
            value={selectedProvider === 'auto' ? 'auto::' : `${selectedProvider}::${selectedModel}`}
            onChange={(e) => {
              const [prov, mid] = e.target.value.split('::');
              onChangeSelection(prov, mid || '');
            }}
            className="text-xs h-8 px-2 sm:px-2.5 rounded-lg bg-[#121218] border border-white/[0.08] hover:border-[#9D5CFF]/40 text-[#F4F4F8] font-medium focus:outline-none focus:border-[#9D5CFF]/70 max-w-[116px] sm:max-w-[215px] truncate transition"
          >
            <option value="auto::">{t('topbar.autoSelectRouter', 'Auto Select (Smart Router)')}</option>
            {availableModels.map((m) => (
              <option key={`${m.provider}::${m.id}`} value={`${m.provider}::${m.id}`}>
                {m.name}
              </option>
            ))}
          </select>

          <span
            className={`hidden xl:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium border ${
              availableModels.length > 0
                ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25'
                : 'bg-amber-500/10 text-amber-300 border-amber-500/25'
            }`}
            title={t('topbar.freePolicyTooltip', 'Zero-cost strict policy: only verified free-tier models are enabled')}
          >
            <Cpu className="w-3 h-3" />
            {availableModels.length > 0
              ? t('topbar.freeModelsReady', '{{count}} Models Live', { count: availableModels.length })
              : t('topbar.freeKeyNeeded', 'Free Mode · Key Needed')}
          </span>

          {onChangeUiLanguage && (
            <div className="hidden md:block">
              <LanguageSelector
                compact
                variant="ui"
                prefixBadge={t('language.uiBadge', 'UI')}
                align="right"
                value={uiLanguage}
                onChange={onChangeUiLanguage}
                label={t('language.uiLanguageLabel', 'Website interface language')}
              />
            </div>
          )}

          {onChangeResponseLanguage && (
            <LanguageSelector
              compact
              variant="ai"
              prefixBadge={t('language.aiBadge', 'AI')}
              align="right"
              value={responseLanguage}
              onChange={onChangeResponseLanguage}
              label={t('language.aiLanguageLabel', 'AI response language')}
            />
          )}
        </div>

        <div ref={notifRef} className="relative">
          <button
            type="button"
            onClick={() => setNotifOpen((v) => !v)}
            className="relative p-2 rounded-lg border border-white/[0.08] bg-[#121218] hover:bg-[#1B1B24] hover:border-white/15 text-[#C8C8D8] hover:text-[#F4F4F8] transition"
            aria-label="Notifications"
          >
            <Bell className="w-4 h-4" />
            {unread > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-gradient-to-r from-[#9D5CFF] to-[#5367FF] text-[10px] font-semibold text-white flex items-center justify-center shadow-aurora-sm">
                {unread}
              </span>
            )}
          </button>

          <AnimatePresence>
            {notifOpen && (
              <motion.div
                initial={{ opacity: 0, y: 6, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 6, scale: 0.98 }}
                transition={{ duration: 0.14 }}
                className="absolute right-0 mt-2 w-72 sm:w-80 rounded-2xl bg-[#14141C]/95 backdrop-blur-2xl border border-white/10 shadow-nexus-lg z-50 p-3 space-y-2"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#F4F4F8]">{t('topbar.notifications', 'Notifications')}</span>
                  {unread > 0 && (
                    <button type="button" onClick={markAllRead} className="text-[11px] font-medium text-[#42D9FF] hover:underline">
                      {t('topbar.markAllRead', 'Mark all read')}
                    </button>
                  )}
                </div>
                <div className="max-h-60 overflow-y-auto space-y-2">
                  {notifications.length === 0 ? (
                    <p className="text-xs text-[#9393A8] py-4 text-center">{t('topbar.noNotifications', 'No notifications yet.')}</p>
                  ) : (
                    notifications.map((n) => (
                      <div
                        key={n.id}
                        className={`p-2.5 rounded-xl border text-xs ${
                          n.is_read
                            ? 'border-white/[0.06] bg-[#101014] opacity-75'
                            : 'border-[#9D5CFF]/30 bg-[#9D5CFF]/10'
                        }`}
                      >
                        <div className="font-medium text-[#F4F4F8] flex items-center gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#9D5CFF] shrink-0" />
                          {n.title}
                        </div>
                        <p className="text-[#9393A8] mt-1">{n.message}</p>
                      </div>
                    ))
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <Link
          to="/app/settings"
          className="p-2 rounded-lg border border-white/[0.08] bg-[#121218] hover:bg-[#1B1B24] hover:border-white/15 text-[#C8C8D8] hover:text-[#F4F4F8] transition shrink-0"
          title={user?.email || 'Profile & Settings'}
          aria-label="Profile and Settings"
        >
          <User className="w-4 h-4" />
        </Link>
      </div>
    </header>
  );
}
