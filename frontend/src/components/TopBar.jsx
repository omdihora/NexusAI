import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Bell, CheckCircle2, Menu, Moon, Sparkles, Sun, User } from 'lucide-react';
import LanguageSelector from './LanguageSelector';
import { useTheme } from '../context/ThemeContext';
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
  const { theme, toggleTheme } = useTheme();
  const [notifOpen, setNotifOpen] = useState(false);

  const unread = notifications.filter((n) => !n.is_read).length;
  const availableModels = (modelsCatalog?.models || []).filter((m) => m.available);

  const markAllRead = async () => {
    try {
      await api('notifications/read/', 'POST', {});
      onRefreshNotifications();
    } catch {
      // ignore
    }
  };

  return (
    <header className="h-14 shrink-0 px-4 nexus-surface border-b flex items-center gap-3 justify-between">
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onToggleSidebar}
          className="p-2 rounded-lg border border-[var(--border-color)] hover:border-violet-500 transition"
          aria-label={t('topbar.toggleSidebar', 'Toggle sidebar')}
        >
          <Menu className="w-4 h-4" />
        </button>
        <h2 className="text-sm font-semibold truncate hidden sm:block">{title || t('topbar.workspaceTitle', 'Nexus Workspace')}</h2>
      </div>

      <div className="flex items-center gap-2">
        <div className="flex items-center gap-2">
          <select
            id="topbar-model-select"
            name="model"
            aria-label={t('topbar.selectModel', 'Select AI model')}
            value={selectedProvider === 'auto' ? 'auto::' : `${selectedProvider}::${selectedModel}`}
            onChange={(e) => {
              const [prov, mid] = e.target.value.split('::');
              onChangeSelection(prov, mid || '');
            }}
            className="text-xs px-2.5 py-1.5 rounded-lg nexus-card border focus:outline-none focus:border-violet-500 max-w-[180px] sm:max-w-[220px]"
          >
            <option value="auto::">{t('topbar.autoSelectRouter', 'Auto Select (Smart Free Router)')}</option>
            {availableModels.map((m) => (
              <option key={`${m.provider}::${m.id}`} value={`${m.provider}::${m.id}`}>
                {m.name}
              </option>
            ))}
          </select>

          <span
            className={`hidden xl:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium border ${
              availableModels.length > 0
                ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                : 'bg-amber-500/10 text-amber-400 border-amber-500/30'
            }`}
            title={t('topbar.freePolicyTooltip', 'Zero-cost strict policy: only verified free-tier models are enabled')}
          >
            <Sparkles className="w-3 h-3" />
            {availableModels.length > 0
              ? t('topbar.freeModelsReady', '{{count}} Free Models Ready', { count: availableModels.length })
              : t('topbar.freeKeyNeeded', 'Free Mode · Key Needed')}
          </span>

          {onChangeUiLanguage && (
            <LanguageSelector
              compact
              variant="ui"
              prefixBadge={t('language.uiBadge', 'UI')}
              align="right"
              value={uiLanguage}
              onChange={onChangeUiLanguage}
              label={t('language.uiLanguageLabel', 'Website interface language')}
            />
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

        <button
          type="button"
          onClick={toggleTheme}
          className="p-2 rounded-lg border border-[var(--border-color)] hover:border-violet-500 transition"
          aria-label={t('topbar.switchTheme', 'Switch theme')}
          title={t('topbar.switchTheme', 'Switch theme')}
        >
          {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-300" /> : <Moon className="w-4 h-4 text-violet-600" />}
        </button>

        <div className="relative">
          <button
            type="button"
            onClick={() => setNotifOpen((v) => !v)}
            className="relative p-2 rounded-lg border border-[var(--border-color)] hover:border-violet-500 transition"
            aria-label="Notifications"
          >
            <Bell className="w-4 h-4" />
            {unread > 0 && (
              <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-violet-500 text-[10px] text-white flex items-center justify-center">
                {unread}
              </span>
            )}
          </button>

          {notifOpen && (
            <div className="absolute right-0 mt-2 w-80 rounded-2xl nexus-card border shadow-2xl z-50 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold">{t('topbar.notifications', 'Notifications')}</span>
                {unread > 0 && (
                  <button type="button" onClick={markAllRead} className="text-[11px] text-violet-400 hover:underline">
                    {t('topbar.markAllRead', 'Mark all read')}
                  </button>
                )}
              </div>
              <div className="max-h-60 overflow-y-auto space-y-2">
                {notifications.length === 0 ? (
                  <p className="text-xs nexus-muted py-4 text-center">{t('topbar.noNotifications', 'No notifications yet.')}</p>
                ) : (
                  notifications.map((n) => (
                    <div
                      key={n.id}
                      className={`p-2.5 rounded-xl border text-xs ${
                        n.is_read ? 'border-[var(--border-color)] opacity-70' : 'border-violet-500/40 bg-violet-500/5'
                      }`}
                    >
                      <div className="font-medium flex items-center gap-1.5">
                        <CheckCircle2 className="w-3.5 h-3.5 text-violet-400 shrink-0" />
                        {n.title}
                      </div>
                      <p className="nexus-muted mt-1">{n.message}</p>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        <Link
          to="/app/settings"
          className="p-2 rounded-lg border border-[var(--border-color)] hover:border-violet-500 transition"
          title={user?.email || 'Profile & Settings'}
          aria-label="Profile and Settings"
        >
          <User className="w-4 h-4" />
        </Link>
      </div>
    </header>
  );
}
