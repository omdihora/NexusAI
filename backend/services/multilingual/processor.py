import re
from collections import Counter
from .languages import LANGUAGE_ALIASES, LANGUAGE_BY_CODE, RTL_CODES, get_language_info

# Unicode ranges for fast deterministic script detection (zero external C dependencies / RAM overhead)
_SCRIPT_RANGES = [
    ('devanagari', re.compile(r'[\u0900-\u097F]')),
    ('gujarati', re.compile(r'[\u0A80-\u0AFF]')),
    ('bengali', re.compile(r'[\u0980-\u09FF]')),
    ('gurmukhi', re.compile(r'[\u0A00-\u0A7F]')),
    ('tamil', re.compile(r'[\u0B80-\u0BFF]')),
    ('telugu', re.compile(r'[\u0C00-\u0C7F]')),
    ('kannada', re.compile(r'[\u0C80-\u0CFF]')),
    ('malayalam', re.compile(r'[\u0D00-\u0D7F]')),
    ('arabic', re.compile(r'[\u0600-\u06FF\u0750-\u077F]')),
    ('hebrew', re.compile(r'[\u0590-\u05FF]')),
    ('cyrillic', re.compile(r'[\u0400-\u04FF]')),
    ('hangul', re.compile(r'[\uAC00-\uD7AF\u1100-\u11FF]')),
    ('kana', re.compile(r'[\u3040-\u30FF]')),
    ('cjk', re.compile(r'[\u4E00-\u9FFF]')),
]

_HINDI_WORDS = {'है', 'हैं', 'में', 'और', 'कैसे', 'क्या', 'नहीं', 'हूं', 'हूँ', 'हिंदी', 'हिन्दी', 'के', 'की', 'का', 'को', 'से'}
_MARATHI_WORDS = {'आहे', 'आहेत', 'नाही', 'तुम्ही', 'माझे', 'माझं', 'माझी', 'आणि', 'होते', 'होता', 'करतो', 'काय', 'मराठी', 'कसे', 'मला', 'तुमचे', 'मध्ये'}
_SANSKRIT_WORDS = {'अस्ति', 'भवति', 'तथा', 'इति', 'नमः', 'संस्कृत', 'गच्छति', 'किम्', 'अहम्', 'त्वम्', 'एव'}
_URDU_WORDS = {'ہے', 'ہیں', 'اور', 'میں', 'کیا', 'نہیں', 'کو', 'کے', 'کا', 'کی', 'سے', 'لیے', 'اردو'}
_URDU_CHARS = set('ٹڈڑںےہھپچژگ')
_PERSIAN_WORDS = {'است', 'هست', 'این', 'برای', 'شما', 'می‌شود', 'فارسی', 'را', 'با'}
_PERSIAN_CHARS = set('پچژگی')

_HINGLISH_MARKERS = {
    'kya', 'hai', 'hain', 'nahi', 'nahin', 'kaise', 'kaisa', 'kaisi', 'karo', 'kare',
    'samjhao', 'mujhe', 'humko', 'mera', 'meri', 'tera', 'aur', 'batao', 'likho',
    'kyunki', 'bahut', 'accha', 'achha', 'bhai', 'yaar', 'haan', 'matlab', 'chahiye',
    'sakte', 'hoga', 'tum', 'aap', 'hinglish', 'padho', 'btao',
}
_GUJLISH_MARKERS = {
    'kem', 'cho', 'chhe', 'che', 'mane', 'taru', 'tamne', 'tame', 'samjavo', 'lakho',
    'pachi', 'shu', 'su', 'karvu', 'nathi', 'badhu', 'saru', 'gujlish', 'bhailu', 'ha',
    'moklo', 'aavo', 'kevi', 'rite',
}

_EURO_MARKERS = {
    'es': {'hola', 'gracias', 'por', 'para', 'qué', 'como', 'cómo', 'esta', 'están', 'español', 'quiero', 'explica', 'traduce'},
    'fr': {'bonjour', 'merci', 'avec', 'pour', 'dans', 'comment', 'pourquoi', 'français', 'francais', 'explique', 'traduire', 'est-ce'},
    'de': {'hallo', 'danke', 'bitte', 'und', 'nicht', 'warum', 'wie', 'erkläre', 'deutsch', 'übersetze', 'können', 'ist'},
    'it': {'ciao', 'grazie', 'perché', 'come', 'questa', 'italiano', 'spiega', 'traduci', 'sono', 'buongiorno'},
    'pt': {'olá', 'ola', 'obrigado', 'obrigada', 'por', 'para', 'como', 'você', 'voce', 'português', 'portugues', 'explique', 'traduzir'},
    'nl': {'hallo', 'dank', 'alstublieft', 'waarom', 'hoe', 'nederlands', 'uitleg', 'vertaal'},
    'tr': {'merhaba', 'teşekkürler', 'nasıl', 'neden', 'türkçe', 'açıkla', 'çevir'},
    'id': {'halo', 'terima', 'kasih', 'bagaimana', 'mengapa', 'jelaskan', 'terjemahkan', 'bahasa'},
}

_CODE_FENCE_RE = re.compile(r'```[\s\S]*?```', re.MULTILINE)

_TRANSLATION_CUE_RE = re.compile(
    r'\b(translate|translation|convert|rewrite|transliterate|say\s+this|in\s+[a-z\u0900-\u0DFF]+)\b|'
    r'(अनुवाद|भाषांतर|ભાષાંતર|अनुवादित|ترجمة|ترجمہ|traduire|traducir|übersetzen)',
    re.IGNORECASE | re.UNICODE,
)

# Explicit patterns: "in Hindi", "into Gujarati", "to Spanish", "हिंदी में", "ગુજરાતીમાં"
_EXPLICIT_EN_RE = re.compile(
    r'(?:reply|respond|answer|write|explain|summarize|summary|translate|output|speak|talk|generate|convert)?\s*'
    r'(?:in|into|to)\s+([A-Za-z][A-Za-z\-]{2,24})\b',
    re.IGNORECASE,
)
_EXPLICIT_NATIVE_RE = re.compile(
    r'(हिन्दी|हिंदी|ગુજરાતી|मराठी|தமிழ்|తెలుగు|বাংলা|ਪੰਜਾਬੀ|اردو|संस्कृत|العربية|עברית|فارسی|中文|日本語|한국어|français|español|deutsch|italiano|português|русский)'
    r'\s*(?:में|मां|માં|madhe|me|mein|ma)?',
    re.IGNORECASE | re.UNICODE,
)


def _strip_code_and_urls(text: str) -> str:
    cleaned = _CODE_FENCE_RE.sub(' ', text or '')
    cleaned = re.sub(r'https?://\S+', ' ', cleaned)
    return cleaned.strip()


def detect_language(text: str) -> dict:
    """
    Fast, deterministic multilingual & mixed-language (Hinglish / Gujlish) detector.
    Returns metadata dictionary: code, name, native_name, rtl, mixed, script, confidence, bcp47.
    """
    sample = _strip_code_and_urls(text)
    if not sample:
        info = get_language_info('en')
        return {**info, 'mixed': False, 'script': 'Neutral', 'confidence': 0.25}

    counts = Counter()
    for name, regex in _SCRIPT_RANGES:
        hits = len(regex.findall(sample))
        if hits:
            counts[name] = hits

    latin_count = len(re.findall(r'[A-Za-z]', sample))
    non_ascii_scripts = sum(counts.values())
    mixed = bool(non_ascii_scripts > 0 and latin_count >= 6)

    if non_ascii_scripts > 0:
        dominant_script, dominant_cnt = counts.most_common(1)[0]
        if dominant_script == 'kana' or (dominant_script == 'cjk' and counts.get('kana', 0) >= 2):
            code = 'ja'
        elif dominant_script == 'cjk':
            code = 'zh'
        elif dominant_script == 'hangul':
            code = 'ko'
        elif dominant_script == 'cyrillic':
            code = 'ru'
        elif dominant_script == 'hebrew':
            code = 'he'
        elif dominant_script == 'gujarati':
            code = 'gu'
        elif dominant_script == 'bengali':
            code = 'bn'
        elif dominant_script == 'gurmukhi':
            code = 'pa'
        elif dominant_script == 'tamil':
            code = 'ta'
        elif dominant_script == 'telugu':
            code = 'te'
        elif dominant_script == 'kannada':
            code = 'kn'
        elif dominant_script == 'malayalam':
            code = 'ml'
        elif dominant_script == 'devanagari':
            words = set(re.findall(r'[\u0900-\u097F]+', sample))
            mr_hits = len(words & _MARATHI_WORDS)
            hi_hits = len(words & _HINDI_WORDS)
            sa_hits = len(words & _SANSKRIT_WORDS)
            if mr_hits > hi_hits and mr_hits >= 1:
                code = 'mr'
            elif sa_hits > hi_hits and sa_hits >= 1:
                code = 'sa'
            else:
                code = 'hi'
        elif dominant_script == 'arabic':
            words = set(re.findall(r'[\u0600-\u06FF]+', sample))
            chars = set(sample)
            if (words & _URDU_WORDS) or (chars & set('ٹڈڑںےھ')):
                code = 'ur'
            elif (words & _PERSIAN_WORDS) or ('ی' in chars and 'ک' in chars and not (words & {'فی', 'من', 'على', 'إلى'})):
                code = 'fa'
            else:
                code = 'ar'
        else:
            code = 'en'

        info = get_language_info(code)
        conf = min(0.99, round(0.7 + min(dominant_cnt, 30) * 0.01, 2))
        return {**info, 'mixed': mixed, 'script': dominant_script.title(), 'confidence': conf}

    # Pure Latin script: distinguish Hinglish, Gujlish, European languages, or English
    words = re.findall(r"[a-zA-Z\u00C0-\u024F']{2,}", sample.lower())
    word_set = set(words)
    if not words:
        info = get_language_info('en')
        return {**info, 'mixed': False, 'script': 'Latin', 'confidence': 0.35}

    guj_hits = len(word_set & _GUJLISH_MARKERS)
    hin_hits = len(word_set & _HINGLISH_MARKERS)
    if guj_hits >= 2 or (guj_hits == 1 and ('kem' in word_set or 'chhe' in word_set or 'gujlish' in word_set)):
        info = get_language_info('gujlish')
        return {**info, 'mixed': True, 'script': 'Latin (Gujlish)', 'confidence': min(0.95, 0.72 + guj_hits * 0.06)}
    if hin_hits >= 2 or (hin_hits == 1 and ('kya' in word_set or 'hinglish' in word_set or 'samjhao' in word_set)):
        info = get_language_info('hinglish')
        return {**info, 'mixed': True, 'script': 'Latin (Hinglish)', 'confidence': min(0.95, 0.72 + hin_hits * 0.06)}

    best_euro = None
    best_hits = 0
    for lang_code, markers in _EURO_MARKERS.items():
        hits = len(word_set & markers)
        if hits > best_hits:
            best_hits = hits
            best_euro = lang_code

    # Boost diacritic-bearing European prompts
    if best_euro and (best_hits >= 2 or (best_hits == 1 and re.search(r'[ñ¿¡äöüßçéèêàâùûôîãõ]', sample.lower()))):
        info = get_language_info(best_euro)
        return {**info, 'mixed': False, 'script': 'Latin', 'confidence': min(0.95, 0.7 + best_hits * 0.07)}

    info = get_language_info('en')
    return {**info, 'mixed': False, 'script': 'Latin', 'confidence': 0.85}


def extract_requested_output_language(text: str) -> dict | None:
    """Detect whether the prompt explicitly asks for an output language (e.g., 'in Hindi', 'to Gujarati')."""
    if not text:
        return None
    for m in _EXPLICIT_EN_RE.finditer(text):
        cand = m.group(1).strip().lower()
        if cand in LANGUAGE_ALIASES:
            return get_language_info(LANGUAGE_ALIASES[cand])
        if cand in LANGUAGE_BY_CODE and cand != 'auto':
            return get_language_info(cand)

    m_nat = _EXPLICIT_NATIVE_RE.search(text)
    if m_nat:
        cand = m_nat.group(1).strip().lower()
        if cand in LANGUAGE_ALIASES:
            return get_language_info(LANGUAGE_ALIASES[cand])
    return None


def is_translation_request(text: str, detected_code: str = '', target_code: str = '') -> bool:
    if not text:
        return False
    if detected_code and target_code and detected_code != target_code and target_code != 'auto':
        return True
    return bool(_TRANSLATION_CUE_RE.search(text))


def resolve_language_context(
    prompt_text: str,
    explicit_target_lang: str = 'auto',
    user_saved_lang: str = 'en',
    force_translation: bool = False,
) -> dict:
    """
    Resolve language context cleanly:
      1. Explicit output language parsed from the user's prompt (e.g. 'translate to Hindi')
         OR explicit UI language selector when set to a non-'auto' language.
      2. Automatically detected input language (so replies naturally match input by default).
      3. User's saved language preference when input has no strong natural-language words.
    """
    detected = detect_language(prompt_text)
    prompt_target = extract_requested_output_language(prompt_text)

    ui_choice = str(explicit_target_lang or 'auto').strip().lower()
    saved_choice = str(user_saved_lang or 'en').strip().lower()

    if prompt_target:
        target = prompt_target
        source = 'prompt_explicit'
    elif ui_choice and ui_choice != 'auto':
        target = get_language_info(ui_choice)
        source = 'ui_selector'
    elif detected['confidence'] >= 0.5:
        target = get_language_info(detected['code'])
        source = 'auto_detected_input'
    elif saved_choice and saved_choice != 'auto':
        target = get_language_info(saved_choice)
        source = 'user_preference'
    else:
        target = get_language_info('en')
        source = 'default'

    translation = bool(force_translation or is_translation_request(prompt_text, detected['code'], target['code']))
    return {
        'detected': detected,
        'target': target,
        'resolution_source': source,
        'is_translation': translation,
        'rtl': bool(target.get('rtl')),
    }


def build_multilingual_instruction(lang_ctx: dict, has_documents: bool = False) -> str:
    """
    Dynamic universal multilingual system instruction injected across all AI models and agents.
    """
    det = lang_ctx['detected']
    tgt = lang_ctx['target']
    src_note = (
        f"Detected user input language: {det['name']} ({det['native_name']})"
        + (' [mixed-language / code-switching]' if det.get('mixed') else '')
        + '.'
    )

    if tgt['code'] == 'hinglish':
        lang_directive = (
            "Write your natural explanation in fluent Hinglish (clear conversational Hindi in Latin script mixed naturally "
            "with English technical terminology), keeping prose easy to read."
        )
    elif tgt['code'] == 'gujlish':
        lang_directive = (
            "Write your natural explanation in fluent Gujlish (clear conversational Gujarati in Latin script mixed naturally "
            "with English technical terminology)."
        )
    else:
        lang_directive = (
            f"Respond naturally, accurately, and idiomatically in {tgt['name']} ({tgt['native_name']}, code: {tgt['code']}). "
            f"Use proper native script, grammar, punctuation, and cultural tone—never produce stiff word-for-word machine translation."
        )

    doc_rule = (
        "\n- Document/Image Multilingual Rule: Read uploaded documents or OCR text in their original language(s) accurately, "
        f"understand cross-language queries, preserve exact source citations like [filename, Page 2], and deliver the summary/answer/translation in {tgt['name']}."
        if has_documents
        else ''
    )

    return (
        f"MULTILINGUAL UNDERSTANDING & GENERATION PROTOCOL:\n"
        f"- {src_note}\n"
        f"- Target response language ({lang_ctx['resolution_source']}): {tgt['name']} ({tgt['native_name']}).\n"
        f"- {lang_directive}\n"
        f"- Understand Romanized/transliterated scripts (e.g., Hinglish, Gujlish) and code-switching seamlessly.\n"
        f"- STRICT PRESERVATION: Keep all programming code blocks (```...```), variable/function/API names, "
        f"LaTeX mathematical equations ($...$ and $$...$$), Markdown tables, URLs, and citation tags intact and untranslated unless explicitly asked to comment code in the target language."
        f"{doc_rule}"
    )
