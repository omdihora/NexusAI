import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AnimatePresence, motion } from 'framer-motion';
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
  variant = 'ai',
  className = '',
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const rootRef = useRef(null);
  const searchRef = useRef(null);

  const resolvedAutoLabel =
    autoLabel ||
    (variant === 'ui' ? t('language.autoDetect', 'Auto Detect') : t('language.autoAi', 'Auto Lang'));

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
      if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false);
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
        className={`inline-flex items-center justify-between gap-1.5 rounded-lg bg-white border border-[#E5E7EB] hover:border-[#D1D5DB] hover:bg-[#F8F9FC] text-[#111827] transition text-xs ${
          compact ? 'px-2.5 py-1.5 h-8' : 'w-full px-3 py-2 text-sm'
        }`}
        title={`${label}: ${active.name}`}
      >
        <span className="inline-flex items-center gap-1.5 truncate">
          <Icon className={`w-3.5 h-3.5 shrink-0 ${variant === 'ui' ? 'text-[#7C3AED]' : 'text-[#6B7280]'}`} />
          {prefixBadge && (
            <span className="text-[10px] font-semibold uppercase tracking-wider text-[#6B7280] hidden sm:inline">
              {prefixBadge}:
            </span>
          )}
          <span className="truncate font-medium">
            {compact ? (active.code === 'auto' ? resolvedAutoLabel : active.native_name) : `${active.name} (${active.native_name})`}
          </span>
        </span>
        <ChevronDown className={`w-3.5 h-3.5 text-[#6B7280] shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: 4, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.98 }}
            transition={{ duration: 0.14 }}
            className={`absolute z-50 mt-1.5 w-64 sm:w-72 rounded-2xl bg-white border border-[#E5E7EB] shadow-nexus-lg overflow-hidden ${
              align === 'right' ? 'right-0' : 'left-0'
            }`}
          >
            <div className="p-2.5 border-b border-[#E5E7EB] flex items-center gap-2 bg-[#F8F9FC]">
              <Search className="w-3.5 h-3.5 text-[#6B7280] shrink-0" />
              <input
                ref={searchRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('language.searchPlaceholder', 'Search language (Hindi, Arabic, Hinglish…)')}
                className="w-full bg-transparent text-xs text-[#111827] placeholder:text-[#9CA3AF] focus:outline-none"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="p-0.5 rounded hover:bg-[#E5E7EB] text-[#6B7280]"
                  aria-label="Clear language search"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            <div className="max-h-64 overflow-y-auto p-1.5 space-y-0.5">
              {options.length === 0 ? (
                <div className="px-3 py-4 text-xs text-[#6B7280] text-center">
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
                        selected
                          ? 'bg-[#F5F3FF] text-[#6D28D9] font-medium'
                          : 'text-[#111827] hover:bg-[#F8F9FC]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="truncate flex items-center gap-1.5">
                          <span>{lang.name}</span>
                          {lang.rtl && (
                            <span className="text-[9px] px-1.5 py-0.5 rounded bg-[#F3F4F6] text-[#374151] font-semibold">
                              {t('language.rtlTag', 'RTL')}
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-[#6B7280] truncate">{lang.native_name} · {lang.group}</div>
                      </div>
                      {selected && <Check className="w-3.5 h-3.5 text-[#7C3AED] shrink-0" />}
                    </button>
                  );
                })
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
