import i18n from 'i18next';
import HttpBackend from 'i18next-http-backend';
import LanguageDetector from 'i18next-browser-languagedetector';
import { initReactI18next } from 'react-i18next';
import { RTL_CODES } from '../utils/languages';

export const SUPPORTED_UI_LANGS = [
  'en', 'hi', 'gu', 'mr', 'ta', 'te', 'bn', 'pa', 'ur', 'sa', 'kn', 'ml',
  'hinglish', 'gujlish', 'de', 'fr', 'es', 'ja', 'zh', 'ko', 'ar', 'ru',
  'pt', 'it', 'he', 'fa', 'tr', 'nl', 'id',
];

const UI_MODE_STORAGE_KEY = 'nexus_ui_language_mode';
const UI_LANG_STORAGE_KEY = 'nexus_ui_language';

export function normalizeSupportedLanguage(raw) {
  if (!raw || raw === 'auto') return 'en';
  const cleaned = String(raw).trim();
  if (SUPPORTED_UI_LANGS.includes(cleaned)) return cleaned;
  const lower = cleaned.toLowerCase();
  if (SUPPORTED_UI_LANGS.includes(lower)) return lower;
  const base = lower.split('-')[0];
  if (SUPPORTED_UI_LANGS.includes(base)) return base;
  return 'en';
}

export function resolveBrowserLanguage() {
  if (typeof navigator === 'undefined') return 'en';
  const candidates = Array.isArray(navigator.languages) && navigator.languages.length
    ? navigator.languages
    : [navigator.language || 'en'];
  for (const cand of candidates) {
    const lower = String(cand || '').toLowerCase();
    const base = lower.split('-')[0];
    if (SUPPORTED_UI_LANGS.includes(lower)) return lower;
    if (SUPPORTED_UI_LANGS.includes(base)) return base;
  }
  return 'en';
}

export function getUiLanguageMode() {
  if (typeof localStorage === 'undefined') return 'auto';
  return localStorage.getItem(UI_MODE_STORAGE_KEY) || 'auto';
}

export function applyDocumentDirection(lang) {
  if (typeof document === 'undefined') return;
  const normalized = normalizeSupportedLanguage(lang);
  const isRtl = RTL_CODES.has(normalized);
  document.documentElement.lang = normalized;
  document.documentElement.dir = isRtl ? 'rtl' : 'ltr';
}

export async function setUiLanguagePreference(code) {
  const chosen = code || 'auto';
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(UI_MODE_STORAGE_KEY, chosen);
    if (chosen === 'auto') {
      const detected = resolveBrowserLanguage();
      localStorage.setItem(UI_LANG_STORAGE_KEY, detected);
      return i18n.changeLanguage(detected);
    }
    const normalized = normalizeSupportedLanguage(chosen);
    localStorage.setItem(UI_LANG_STORAGE_KEY, normalized);
    return i18n.changeLanguage(normalized);
  }
  return i18n.changeLanguage(chosen === 'auto' ? resolveBrowserLanguage() : normalizeSupportedLanguage(chosen));
}

const initialMode = getUiLanguageMode();
const initialLng =
  initialMode === 'auto'
    ? resolveBrowserLanguage()
    : normalizeSupportedLanguage(initialMode);

i18n
  .use(HttpBackend)
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    lng: initialLng,
    fallbackLng: 'en',
    supportedLngs: SUPPORTED_UI_LANGS,
    nonExplicitSupportedLngs: true,
    load: 'currentOnly',
    interpolation: {
      escapeValue: false,
    },
    backend: {
      loadPath: '/locales/{{lng}}/translation.json',
    },
    detection: {
      order: ['localStorage', 'navigator', 'htmlTag'],
      lookupLocalStorage: UI_LANG_STORAGE_KEY,
      caches: ['localStorage'],
    },
    react: {
      useSuspense: true,
    },
  });

i18n.on('languageChanged', (lng) => {
  applyDocumentDirection(lng);
});

applyDocumentDirection(i18n.resolvedLanguage || initialLng);

export default i18n;
