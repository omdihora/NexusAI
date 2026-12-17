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
    <header className="h-14 shrink-0 px-3 sm:px-4 bg-white border-b border-[#E5E7EB] flex items-center gap-2 sm:gap-3 justify-between">
      <div className="flex items-center gap-2.5 min-w-0">
        <button
          type="button"
          onClick={onToggleSidebar}
          className="p-2 rounded-lg border border-[#E5E7EB] bg-white hover:bg-[#F8F9FC] hover:border-[#D1D5DB] text-[#374151] transition shrink-0"
          aria-label={t('topbar.toggleSidebar', 'Toggle sidebar')}
        >
          <PanelLeft className="w-4 h-4" />
        </button>
        <h2 className="text-sm font-semibold text-[#111827] truncate hidden sm:block">
          {title || t('topbar.workspaceTitle', 'NexusAI Workspace')}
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
            className="text-xs h-8 px-2.5 rounded-lg bg-[#F8F9FC] border border-[#E5E7EB] hover:border-[#D1D5DB] text-[#111827] font-medium focus:outline-none focus:border-[#7C3AED] max-w-[140px] sm:max-w-[210px] truncate transition"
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
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-amber-50 text-amber-800 border-amber-200'
            }`}
            title={t('topbar.freePolicyTooltip', 'Zero-cost strict policy: only verified free-tier models are enabled')}
          >
            <Cpu className="w-3 h-3" />
            {availableModels.length > 0
              ? t('topbar.freeModelsReady', '{{count}} Free Models Ready', { count: availableModels.length })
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
            className="relative p-2 rounded-lg border border-[#E5E7EB] bg-white hover:bg-[#F8F9FC] hover:border-[#D1D5DB] text-[#374151] transition"
            aria-label="Notifications"
          >
            <Bell className="w-4 h-4" />
            {unread > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-[#7C3AED] text-[10px] font-semibold text-white flex items-center justify-center">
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
                className="absolute right-0 mt-2 w-72 sm:w-80 rounded-2xl bg-white border border-[#E5E7EB] shadow-nexus-lg z-50 p-3 space-y-2"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#111827]">{t('topbar.notifications', 'Notifications')}</span>
                  {unread > 0 && (
                    <button type="button" onClick={markAllRead} className="text-[11px] font-medium text-[#7C3AED] hover:underline">
                      {t('topbar.markAllRead', 'Mark all read')}
                    </button>
                  )}
                </div>
                <div className="max-h-60 overflow-y-auto space-y-2">
                  {notifications.length === 0 ? (
                    <p className="text-xs text-[#6B7280] py-4 text-center">{t('topbar.noNotifications', 'No notifications yet.')}</p>
                  ) : (
                    notifications.map((n) => (
                      <div
                        key={n.id}
                        className={`p-2.5 rounded-xl border text-xs ${
                          n.is_read ? 'border-[#E5E7EB] bg-[#F8F9FC] opacity-75' : 'border-[#DDD6FE] bg-[#F5F3FF]'
                        }`}
                      >
                        <div className="font-semibold text-[#111827] flex items-center gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 text-[#7C3AED] shrink-0" />
                          {n.title}
                        </div>
                        <p className="text-[#6B7280] mt-1">{n.message}</p>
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
          className="p-2 rounded-lg border border-[#E5E7EB] bg-white hover:bg-[#F8F9FC] hover:border-[#D1D5DB] text-[#374151] transition shrink-0"
          title={user?.email || 'Profile & Settings'}
          aria-label="Profile and Settings"
        >
          <User className="w-4 h-4" />
        </Link>
      </div>
    </header>
  );
}
