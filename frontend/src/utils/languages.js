export const LANGUAGE_CATALOG = [
  { code: 'auto', name: 'Auto Detect (Match Input)', native_name: 'Auto', bcp47: 'en-US', rtl: false, group: 'Auto' },
  { code: 'en', name: 'English', native_name: 'English', bcp47: 'en-US', rtl: false, group: 'Global' },
  { code: 'hi', name: 'Hindi', native_name: 'हिन्दी', bcp47: 'hi-IN', rtl: false, group: 'Indian' },
  { code: 'gu', name: 'Gujarati', native_name: 'ગુજરાતી', bcp47: 'gu-IN', rtl: false, group: 'Indian' },
  { code: 'mr', name: 'Marathi', native_name: 'मराठी', bcp47: 'mr-IN', rtl: false, group: 'Indian' },
  { code: 'ta', name: 'Tamil', native_name: 'தமிழ்', bcp47: 'ta-IN', rtl: false, group: 'Indian' },
  { code: 'te', name: 'Telugu', native_name: 'తెలుగు', bcp47: 'te-IN', rtl: false, group: 'Indian' },
  { code: 'bn', name: 'Bengali', native_name: 'বাংলা', bcp47: 'bn-IN', rtl: false, group: 'Indian' },
  { code: 'pa', name: 'Punjabi', native_name: 'ਪੰਜਾਬੀ', bcp47: 'pa-IN', rtl: false, group: 'Indian' },
  { code: 'ur', name: 'Urdu', native_name: 'اردو', bcp47: 'ur-PK', rtl: true, group: 'Indian' },
  { code: 'sa', name: 'Sanskrit', native_name: 'संस्कृतम्', bcp47: 'sa-IN', rtl: false, group: 'Indian' },
  { code: 'kn', name: 'Kannada', native_name: 'ಕನ್ನಡ', bcp47: 'kn-IN', rtl: false, group: 'Indian' },
  { code: 'ml', name: 'Malayalam', native_name: 'മലയാളം', bcp47: 'ml-IN', rtl: false, group: 'Indian' },
  { code: 'hinglish', name: 'Hinglish (Roman Hindi)', native_name: 'Hinglish', bcp47: 'hi-IN', rtl: false, group: 'Mixed' },
  { code: 'gujlish', name: 'Gujlish (Roman Gujarati)', native_name: 'Gujlish', bcp47: 'gu-IN', rtl: false, group: 'Mixed' },
  { code: 'ar', name: 'Arabic', native_name: 'العربية', bcp47: 'ar-SA', rtl: true, group: 'RTL' },
  { code: 'he', name: 'Hebrew', native_name: 'עברית', bcp47: 'he-IL', rtl: true, group: 'RTL' },
  { code: 'fa', name: 'Persian', native_name: 'فارسی', bcp47: 'fa-IR', rtl: true, group: 'RTL' },
  { code: 'de', name: 'German', native_name: 'Deutsch', bcp47: 'de-DE', rtl: false, group: 'European' },
  { code: 'fr', name: 'French', native_name: 'Français', bcp47: 'fr-FR', rtl: false, group: 'European' },
  { code: 'es', name: 'Spanish', native_name: 'Español', bcp47: 'es-ES', rtl: false, group: 'European' },
  { code: 'it', name: 'Italian', native_name: 'Italiano', bcp47: 'it-IT', rtl: false, group: 'European' },
  { code: 'pt', name: 'Portuguese', native_name: 'Português', bcp47: 'pt-BR', rtl: false, group: 'European' },
  { code: 'ru', name: 'Russian', native_name: 'Русский', bcp47: 'ru-RU', rtl: false, group: 'European' },
  { code: 'zh', name: 'Chinese', native_name: '中文', bcp47: 'zh-CN', rtl: false, group: 'Asian' },
  { code: 'ja', name: 'Japanese', native_name: '日本語', bcp47: 'ja-JP', rtl: false, group: 'Asian' },
  { code: 'ko', name: 'Korean', native_name: '한국어', bcp47: 'ko-KR', rtl: false, group: 'Asian' },
  { code: 'nl', name: 'Dutch', native_name: 'Nederlands', bcp47: 'nl-NL', rtl: false, group: 'European' },
  { code: 'tr', name: 'Turkish', native_name: 'Türkçe', bcp47: 'tr-TR', rtl: false, group: 'European' },
  { code: 'id', name: 'Indonesian', native_name: 'Bahasa Indonesia', bcp47: 'id-ID', rtl: false, group: 'Asian' },
];

export const RTL_CODES = new Set(['ar', 'ur', 'he', 'fa']);

const BY_CODE = Object.fromEntries(LANGUAGE_CATALOG.map((item) => [item.code, item]));

export function getLanguageInfo(code) {
  if (!code) return BY_CODE.auto;
  return BY_CODE[code] || BY_CODE.auto;
}

const RTL_CHAR_RE = /[\u0590-\u05FF\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/;
const STRONG_LTR_RE = /[A-Za-z\u0400-\u04FF\u0900-\u0DFF\u3040-\u30FF\u4E00-\u9FFF\uAC00-\uD7AF]/;

export function detectTextDirection(text, langCode = '') {
  if (langCode && RTL_CODES.has(langCode)) return 'rtl';
  if (!text) return 'ltr';
  // Ignore fenced code blocks so code examples don't mask surrounding Arabic/Urdu/Hebrew prose
  const prose = String(text).replace(/```[\s\S]*?```/g, '');
  let rtlCount = 0;
  let ltrCount = 0;
  for (let i = 0; i < Math.min(prose.length, 600); i += 1) {
    const ch = prose[i];
    if (RTL_CHAR_RE.test(ch)) rtlCount += 1;
    else if (STRONG_LTR_RE.test(ch)) ltrCount += 1;
  }
  if (rtlCount >= 4 && rtlCount >= ltrCount * 0.4) return 'rtl';
  return 'ltr';
}

export function detectSpeechLang(text, selectedLang = 'auto', fallbackLang = 'en') {
  if (selectedLang && selectedLang !== 'auto') {
    return getLanguageInfo(selectedLang).bcp47;
  }
  if (text) {
    if (/[\u0900-\u097F]/.test(text)) return 'hi-IN';
    if (/[\u0A80-\u0AFF]/.test(text)) return 'gu-IN';
    if (/[\u0B80-\u0BFF]/.test(text)) return 'ta-IN';
    if (/[\u0C00-\u0C7F]/.test(text)) return 'te-IN';
    if (/[\u0980-\u09FF]/.test(text)) return 'bn-IN';
    if (/[\u0A00-\u0A7F]/.test(text)) return 'pa-IN';
    if (/[\u0C80-\u0CFF]/.test(text)) return 'kn-IN';
    if (/[\u0D00-\u0D7F]/.test(text)) return 'ml-IN';
    if (/[\u0600-\u06FF]/.test(text)) return 'ar-SA';
    if (/[\u0590-\u05FF]/.test(text)) return 'he-IL';
    if (/[\u0400-\u04FF]/.test(text)) return 'ru-RU';
    if (/[\u3040-\u30FF]/.test(text)) return 'ja-JP';
    if (/[\uAC00-\uD7AF]/.test(text)) return 'ko-KR';
    if (/[\u4E00-\u9FFF]/.test(text)) return 'zh-CN';
  }
  const fb = getLanguageInfo(fallbackLang || 'en');
  return fb.code !== 'auto' ? fb.bcp47 : 'en-US';
}
