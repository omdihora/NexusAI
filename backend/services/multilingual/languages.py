LANGUAGE_CATALOG = [
    {'code': 'auto', 'name': 'Auto Detect', 'native_name': 'Match input language', 'rtl': False, 'bcp47': 'en-US', 'group': 'auto'},
    {'code': 'en', 'name': 'English', 'native_name': 'English', 'rtl': False, 'bcp47': 'en-US', 'group': 'international'},
    {'code': 'hi', 'name': 'Hindi', 'native_name': 'हिन्दी', 'rtl': False, 'bcp47': 'hi-IN', 'group': 'indian'},
    {'code': 'gu', 'name': 'Gujarati', 'native_name': 'ગુજરાતી', 'rtl': False, 'bcp47': 'gu-IN', 'group': 'indian'},
    {'code': 'mr', 'name': 'Marathi', 'native_name': 'मराठी', 'rtl': False, 'bcp47': 'mr-IN', 'group': 'indian'},
    {'code': 'ta', 'name': 'Tamil', 'native_name': 'தமிழ்', 'rtl': False, 'bcp47': 'ta-IN', 'group': 'indian'},
    {'code': 'te', 'name': 'Telugu', 'native_name': 'తెలుగు', 'rtl': False, 'bcp47': 'te-IN', 'group': 'indian'},
    {'code': 'bn', 'name': 'Bengali', 'native_name': 'বাংলা', 'rtl': False, 'bcp47': 'bn-IN', 'group': 'indian'},
    {'code': 'pa', 'name': 'Punjabi', 'native_name': 'ਪੰਜਾਬੀ', 'rtl': False, 'bcp47': 'pa-IN', 'group': 'indian'},
    {'code': 'ur', 'name': 'Urdu', 'native_name': 'اردو', 'rtl': True, 'bcp47': 'ur-PK', 'group': 'indian'},
    {'code': 'sa', 'name': 'Sanskrit', 'native_name': 'संस्कृतम्', 'rtl': False, 'bcp47': 'sa-IN', 'group': 'indian'},
    {'code': 'kn', 'name': 'Kannada', 'native_name': 'ಕನ್ನಡ', 'rtl': False, 'bcp47': 'kn-IN', 'group': 'indian'},
    {'code': 'ml', 'name': 'Malayalam', 'native_name': 'മലയാളം', 'rtl': False, 'bcp47': 'ml-IN', 'group': 'indian'},
    {'code': 'hinglish', 'name': 'Hinglish', 'native_name': 'Hinglish (Roman Hindi)', 'rtl': False, 'bcp47': 'hi-IN', 'group': 'mixed'},
    {'code': 'gujlish', 'name': 'Gujlish', 'native_name': 'Gujlish (Roman Gujarati)', 'rtl': False, 'bcp47': 'gu-IN', 'group': 'mixed'},
    {'code': 'de', 'name': 'German', 'native_name': 'Deutsch', 'rtl': False, 'bcp47': 'de-DE', 'group': 'international'},
    {'code': 'fr', 'name': 'French', 'native_name': 'Français', 'rtl': False, 'bcp47': 'fr-FR', 'group': 'international'},
    {'code': 'es', 'name': 'Spanish', 'native_name': 'Español', 'rtl': False, 'bcp47': 'es-ES', 'group': 'international'},
    {'code': 'it', 'name': 'Italian', 'native_name': 'Italiano', 'rtl': False, 'bcp47': 'it-IT', 'group': 'international'},
    {'code': 'pt', 'name': 'Portuguese', 'native_name': 'Português', 'rtl': False, 'bcp47': 'pt-BR', 'group': 'international'},
    {'code': 'ru', 'name': 'Russian', 'native_name': 'Русский', 'rtl': False, 'bcp47': 'ru-RU', 'group': 'international'},
    {'code': 'ar', 'name': 'Arabic', 'native_name': 'العربية', 'rtl': True, 'bcp47': 'ar-SA', 'group': 'international'},
    {'code': 'he', 'name': 'Hebrew', 'native_name': 'עברית', 'rtl': True, 'bcp47': 'he-IL', 'group': 'international'},
    {'code': 'fa', 'name': 'Persian', 'native_name': 'فارسی', 'rtl': True, 'bcp47': 'fa-IR', 'group': 'international'},
    {'code': 'zh', 'name': 'Chinese', 'native_name': '中文', 'rtl': False, 'bcp47': 'zh-CN', 'group': 'international'},
    {'code': 'ja', 'name': 'Japanese', 'native_name': '日本語', 'rtl': False, 'bcp47': 'ja-JP', 'group': 'international'},
    {'code': 'ko', 'name': 'Korean', 'native_name': '한국어', 'rtl': False, 'bcp47': 'ko-KR', 'group': 'international'},
    {'code': 'tr', 'name': 'Turkish', 'native_name': 'Türkçe', 'rtl': False, 'bcp47': 'tr-TR', 'group': 'international'},
    {'code': 'nl', 'name': 'Dutch', 'native_name': 'Nederlands', 'rtl': False, 'bcp47': 'nl-NL', 'group': 'international'},
    {'code': 'id', 'name': 'Indonesian', 'native_name': 'Bahasa Indonesia', 'rtl': False, 'bcp47': 'id-ID', 'group': 'international'},
]

LANGUAGE_BY_CODE = {item['code']: item for item in LANGUAGE_CATALOG}

RTL_CODES = {'ar', 'ur', 'he', 'fa'}

LANGUAGE_ALIASES = {
    'english': 'en', 'inglish': 'en', 'en-us': 'en', 'en-gb': 'en', 'अंग्रेजी': 'en', 'અંગ્રેજી': 'en',
    'hindi': 'hi', 'हिन्दी': 'hi', 'हिंदी': 'hi', 'हिन्दी भाषा': 'hi',
    'gujarati': 'gu', 'ગુજરાતી': 'gu', 'gujrati': 'gu',
    'marathi': 'mr', 'मराठी': 'mr',
    'tamil': 'ta', 'தமிழ்': 'ta',
    'telugu': 'te', 'తెలుగు': 'te',
    'bengali': 'bn', 'bangla': 'bn', 'বাংলা': 'bn',
    'punjabi': 'pa', 'panjabi': 'pa', 'ਪੰਜਾਬੀ': 'pa',
    'urdu': 'ur', 'اردو': 'ur',
    'sanskrit': 'sa', 'संस्कृत': 'sa', 'संस्कृतम्': 'sa',
    'kannada': 'kn', 'ಕನ್ನಡ': 'kn',
    'malayalam': 'ml', 'മലയാളം': 'ml',
    'hinglish': 'hinglish', 'roman hindi': 'hinglish',
    'gujlish': 'gujlish', 'roman gujarati': 'gujlish',
    'german': 'de', 'deutsch': 'de', 'जर्मन': 'de',
    'french': 'fr', 'français': 'fr', 'francais': 'fr', 'फ्रेंच': 'fr',
    'spanish': 'es', 'español': 'es', 'espanol': 'es', 'स्पेनिश': 'es',
    'italian': 'it', 'italiano': 'it',
    'portuguese': 'pt', 'português': 'pt', 'portugues': 'pt',
    'russian': 'ru', 'русский': 'ru',
    'arabic': 'ar', 'العربية': 'ar', 'अरबी': 'ar',
    'hebrew': 'he', 'עברית': 'he',
    'persian': 'fa', 'farsi': 'fa', 'فارسی': 'fa',
    'chinese': 'zh', 'mandarin': 'zh', '中文': 'zh',
    'japanese': 'ja', '日本語': 'ja',
    'korean': 'ko', '한국어': 'ko',
    'turkish': 'tr', 'türkçe': 'tr', 'turkce': 'tr',
    'dutch': 'nl', 'nederlands': 'nl',
    'indonesian': 'id', 'bahasa indonesia': 'id',
}


def get_language_info(code_or_name: str) -> dict:
    raw = str(code_or_name or '').strip()
    if not raw:
        return LANGUAGE_BY_CODE['auto']
    low = raw.lower()
    if low in LANGUAGE_BY_CODE:
        return LANGUAGE_BY_CODE[low]
    if low in LANGUAGE_ALIASES:
        return LANGUAGE_BY_CODE[LANGUAGE_ALIASES[low]]
    base = low.split('-')[0].split('_')[0]
    if base in LANGUAGE_BY_CODE:
        return LANGUAGE_BY_CODE[base]
    # Support arbitrary custom language name gracefully
    return {
        'code': low[:24],
        'name': raw[:60],
        'native_name': raw[:60],
        'rtl': low in RTL_CODES,
        'bcp47': 'en-US',
        'group': 'custom',
    }
