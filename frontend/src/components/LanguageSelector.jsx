import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, ChevronDown, Globe, Languages, Search, X } from 'lucide-react';
import { LANGUAGE_CATALOG, getLanguageInfo } from '../utils/languages';

export default function LanguageSelector({
  value = 'auto',
  onChange,
  includeAuto = true,
  compact = false,
  align = 'left',
  label = 'Response language',
  autoLabel = '',
  prefixBadge = '',
  variant = 'ai', // 'ui' | 'ai'
  className = '',
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const rootRef = useRef(null);
  const searchRef = useRef(null);

  const resolvedAutoLabel =
    autoLabel ||
    (variant === 'ui' ? t('language.autoDetect', 'Auto Detect (Browser)') : t('language.autoAi', 'Auto Lang'));

  const options = useMemo(() => {
    const base = includeAuto ? LANGUAGE_CATALOG : LANGUAGE_CATALOG.filter((l) => l.code !== 'auto');
    const mapped = base.map((l) =>
      l.code === 'auto' ? { ...l, name: resolvedAutoLabel, native_name: 'Auto' } : l
    );
    const q = query.trim().toLowerCase();
    if (!q) return mapped;
    return mapped.filter(
      (l) =>
        l.name.toLowerCase().includes(q) ||
        l.native_name.toLowerCase().includes(q) ||
        l.code.toLowerCase().includes(q) ||
        l.group.toLowerCase().includes(q)
    );
  }, [includeAuto, query, resolvedAutoLabel]);

  const rawActive = getLanguageInfo(value);
  const active =
    rawActive.code === 'auto'
      ? { ...rawActive, name: resolvedAutoLabel, native_name: variant === 'ui' ? 'Auto' : t('language.autoAi', 'Auto Lang') }
      : rawActive;

  useEffect(() => {
    const onDocClick = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const onKey = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  useEffect(() => {
    if (open) {
      setTimeout(() => searchRef.current?.focus(), 20);
    } else {
      setQuery('');
    }
  }, [open]);

  const Icon = variant === 'ui' ? Languages : Globe;

  return (
    <div ref={rootRef} className={`relative inline-block ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={label}
        aria-expanded={open}
        className={`inline-flex items-center justify-between gap-1.5 rounded-xl nexus-surface border border-[var(--border-color)] hover:border-violet-500/60 transition text-xs ${
          compact ? 'px-2.5 py-1.5' : 'w-full px-3 py-2 text-sm'
        }`}
        title={`${label}: ${active.name}`}
      >
        <span className="inline-flex items-center gap-1.5 truncate">
          <Icon className={`w-3.5 h-3.5 shrink-0 ${variant === 'ui' ? 'text-violet-400' : 'text-cyan-400'}`} />
          {prefixBadge && (
            <span className="text-[10px] font-semibold uppercase tracking-wider nexus-muted hidden sm:inline">
              {prefixBadge}:
            </span>
          )}
          <span className="truncate font-medium">
            {compact ? (active.code === 'auto' ? resolvedAutoLabel : active.native_name) : `${active.name} (${active.native_name})`}
          </span>
        </span>
        <ChevronDown className={`w-3.5 h-3.5 nexus-muted shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div
          className={`absolute z-50 mt-1.5 w-64 sm:w-72 rounded-2xl nexus-card border border-[var(--border-color)] shadow-2xl overflow-hidden ${
            align === 'right' ? 'right-0' : 'left-0'
          }`}
        >
          <div className="p-2 border-b border-[var(--border-color)] flex items-center gap-2 nexus-surface">
            <Search className="w-3.5 h-3.5 nexus-muted shrink-0" />
            <input
              ref={searchRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('language.searchPlaceholder', 'Search language (Hindi, Arabic, Hinglish…)')}
              className="w-full bg-transparent text-xs focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="p-0.5 rounded hover:bg-violet-500/15 nexus-muted"
                aria-label="Clear language search"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          <div className="max-h-64 overflow-y-auto p-1.5 space-y-0.5">
            {options.length === 0 ? (
              <div className="px-3 py-4 text-xs nexus-muted text-center">
                {t('language.noMatches', 'No matching languages.')}
              </div>
            ) : (
              options.map((lang) => {
                const selected = lang.code === active.code;
                return (
                  <button
                    key={lang.code}
                    type="button"
                    onClick={() => {
                      onChange?.(lang.code);
                      setOpen(false);
                    }}
                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-left text-xs transition ${
                      selected ? 'bg-violet-500/20 text-violet-300 font-medium' : 'hover:bg-violet-500/10'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="truncate flex items-center gap-1.5">
                        <span>{lang.name}</span>
                        {lang.rtl && (
                          <span className="text-[9px] px-1 py-0.2 rounded bg-cyan-500/15 text-cyan-400 font-semibold">
                            {t('language.rtlTag', 'RTL')}
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] nexus-muted truncate">{lang.native_name} · {lang.group}</div>
                    </div>
                    {selected && <Check className="w-3.5 h-3.5 text-violet-400 shrink-0" />}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}

