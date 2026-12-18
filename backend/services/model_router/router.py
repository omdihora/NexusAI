import re
from services.ai_providers.providers import catalog

CATEGORY_RULES = [
    ('translation', [r'\b(translate|translation|transliterat(?:e|ion)|convert\s+to\s+\w+|explain\s+in\s+\w+|reply\s+in\s+\w+|write\s+in\s+\w+|अनुवाद|भा.?ांतर)\b']),
    ('coding', [r'\b(code|python|javascript|typescript|react|django|sql|bug|debug|function|api|regex|docker|git)\b', r'```']),
    ('mathematics', [r'\b(solve|equation|integral|derivative|matrix|probability|theorem|proof|algebra|calculus|math)\b', r'[=+\-*/^]{2,}']),
    ('document_analysis', [r'\b(document|pdf|docx|uploaded|excerpt|clause|contract|knowledge base|rag)\b']),
    ('summarization', [r'\b(summarize|summary|tldr|tl;dr|condense|key points|bullet points)\b']),
    ('research', [r'\b(research|compare|literature|sources|cite|evidence|analysis|investigate|survey)\b']),
    ('web_research', [r'\b(https?://|latest|today|score(?:card)?|match|vs\.?|weather|temperature|forecast|price|stock|crypto|bitcoin|btc|news|headlines|election|admission|scholarship|job opening|release notes?|exchange rate|usd\s+to\s+inr)\b']),
    ('creative_writing', [r'\b(story|poem|essay|email|blog|script|creative|rewrite|tone|narrative)\b']),
    ('reasoning', [r'\b(why|tradeoff|architecture|design|strategy|logic|reason|evaluate|plan)\b']),
]

PREFERENCE_BY_CATEGORY = {
    'translation': [('gemini', 'gemini-2.5-flash'), ('groq', 'qwen/qwen3.8-27b'), ('gemini', 'gemini-3.5-flash-lite'), ('nvidia', 'qwen/qwen4-35b-a3b'), ('groq', 'openai/gpt-oss-120b'), ('openrouter', 'z-ai/glm-5.3:free'), ('openrouter', 'openrouter/free'), ('ollama', None)],
    'multilingual': [('gemini', 'gemini-2.5-flash'), ('groq', 'qwen/qwen3.8-27b'), ('gemini', 'gemini-3.5-flash-lite'), ('nvidia', 'qwen/qwen4-35b-a3b'), ('groq', 'openai/gpt-oss-120b'), ('openrouter', 'z-ai/glm-5.3:free'), ('openrouter', 'openrouter/free'), ('ollama', None)],
    'coding': [('gemini', 'gemini-2.5-flash'), ('groq', 'qwen/qwen3.8-27b'), ('groq', 'openai/gpt-oss-20b'), ('nvidia', 'qwen/qwen4-35b-a3b'), ('gemini', 'gemini-3.5-flash'), ('openrouter', 'z-ai/glm-5.3:free'), ('openrouter', 'openrouter/free'), ('ollama', None)],
    'mathematics': [('gemini', 'gemini-2.5-flash'), ('groq', 'openai/gpt-oss-120b'), ('gemini', 'gemini-3.5-flash'), ('nvidia', 'qwen/qwen4-35b-a3b'), ('openrouter', 'nvidia/nemotron-3-ultra-550b-a55b:free'), ('openrouter', 'openrouter/free'), ('ollama', None)],
    'reasoning': [('gemini', 'gemini-2.5-flash'), ('groq', 'openai/gpt-oss-120b'), ('gemini', 'gemini-3.5-flash'), ('nvidia', 'qwen/qwen4-35b-a3b'), ('openrouter', 'z-ai/glm-5.3:free'), ('openrouter', 'openrouter/free'), ('ollama', None)],
    'document_analysis': [('gemini', 'gemini-3.5-flash-lite'), ('gemini', 'gemini-2.5-flash'), ('groq', 'qwen/qwen3.8-27b'), ('nvidia', 'qwen/qwen4-35b-a3b'), ('openrouter', 'nvidia/nemotron-3.5-super-vl:free'), ('openrouter', 'openrouter/free'), ('ollama', None)],
    'research': [('gemini', 'gemini-2.5-flash-lite'), ('gemini', 'gemini-3.5-flash-lite'), ('gemini', 'gemini-2.5-flash'), ('groq', 'qwen/qwen3.8-27b'), ('nvidia', 'qwen/qwen4-35b-a3b'), ('groq', 'openai/gpt-oss-120b'), ('openrouter', 'openrouter/free'), ('ollama', None)],
    'web_research': [('gemini', 'gemini-2.5-flash-lite'), ('gemini', 'gemini-3.5-flash-lite'), ('gemini', 'gemini-2.5-flash'), ('groq', 'qwen/qwen3.8-27b'), ('groq', 'openai/gpt-oss-120b'), ('nvidia', 'qwen/qwen4-35b-a3b'), ('openrouter', 'nvidia/nemotron-3.5-lightning:free'), ('openrouter', 'openrouter/free'), ('ollama', None)],
    'creative_writing': [('groq', 'qwen/qwen3.8-27b'), ('gemini', 'gemini-3.5-flash-lite'), ('gemini', 'gemini-2.5-flash'), ('nvidia', 'qwen/qwen4-35b-a3b'), ('openrouter', 'openrouter/free'), ('ollama', None)],
    'summarization': [('groq', 'qwen/qwen3.8-27b'), ('gemini', 'gemini-3.5-flash-lite'), ('groq', 'openai/gpt-oss-20b'), ('nvidia', 'qwen/qwen4-35b-a3b'), ('openrouter', 'openrouter/free'), ('ollama', None)],
    'general': [('groq', 'qwen/qwen3.8-27b'), ('gemini', 'gemini-3.5-flash-lite'), ('gemini', 'gemini-2.5-flash-lite'), ('gemini', 'gemini-2.5-flash'), ('nvidia', 'qwen/qwen4-35b-a3b'), ('groq', 'openai/gpt-oss-20b'), ('openrouter', 'openrouter/free'), ('ollama', None)],
}


def classify_prompt(prompt: str) -> str:
    raw = str(prompt or '')
    text = raw.lower()
    for category, patterns in CATEGORY_RULES:
        if any(re.search(pat, text) for pat in patterns):
            return category
    try:
        from services.web_search.rewriter import deterministic_spell_and_expand
        corrected, _, changed = deterministic_spell_and_expand(raw)
        if changed:
            c_low = corrected.lower()
            for category, patterns in CATEGORY_RULES:
                if any(re.search(pat, c_low) for pat in patterns):
                    return category
    except Exception:
        pass
    return 'general'


def select_candidate_models(prompt: str, has_documents: bool = False, lang_ctx: dict | None = None) -> list[dict]:
    category = 'document_analysis' if has_documents else classify_prompt(prompt)
    cat = catalog()
    available_models = [m for m in cat['models'] if m['available']]
    if not available_models:
        raise ValueError('No free AI providers are currently configured. Add OPENROUTER_API_KEY, or confirm Groq/Gemini free tier, or start local Ollama.')

    target_code = ((lang_ctx or {}).get('target') or {}).get('code', 'en')
    target_name = ((lang_ctx or {}).get('target') or {}).get('name', 'English')
    is_translation = bool((lang_ctx or {}).get('is_translation', False))
    non_english = bool(target_code and target_code not in ('en', 'auto'))

    if is_translation and not has_documents:
        category = 'translation'

    pref_list = list(PREFERENCE_BY_CATEGORY.get(category, PREFERENCE_BY_CATEGORY['general']))
    if non_english and category not in ('translation', 'multilingual'):
        # Blend top multilingual-strong free models first while preserving task-appropriate options
        multi_boost = [('gemini', 'gemini-2.5-flash'), ('groq', 'qwen/qwen3.8-27b'), ('groq', 'openai/gpt-oss-120b'), ('gemini', 'gemini-flash-lite-latest')]
        pref_list = multi_boost + [p for p in pref_list if p not in multi_boost]

    lang_note = f' with multilingual support for {target_name}' if non_english or is_translation else ''
    candidates = []
    seen = set()
    for pref_provider, pref_model in pref_list:
        for m in available_models:
            if m['provider'] == pref_provider and (pref_model is None or m['id'] == pref_model):
                key = (m['provider'], m['id'])
                if key not in seen:
                    seen.add(key)
                    candidates.append({
                        'provider': m['provider'],
                        'model_id': m['id'],
                        'model_name': m['name'],
                        'category': category,
                        'reason': f"Classified request as '{category}'{lang_note}; selected verified free model {m['name']} ({m['provider']}).",
                    })
    for m in available_models:
        key = (m['provider'], m['id'])
        if key not in seen:
            seen.add(key)
            candidates.append({
                'provider': m['provider'],
                'model_id': m['id'],
                'model_name': m['name'],
                'category': category,
                'reason': f"Classified request as '{category}'{lang_note}; routed to available free model {m['name']}.",
            })
    return candidates


def select_best_model(prompt: str, has_documents: bool = False, lang_ctx: dict | None = None) -> dict:
    return select_candidate_models(prompt, has_documents=has_documents, lang_ctx=lang_ctx)[0]


_NON_TEXT_MODEL_RE = re.compile(r'(?:imagen|dall-e|stable-diffusion|flux|sdxl|midjourney|whisper|tts-|embedding)', re.I)


def is_text_capable_model(model_id: str) -> bool:
    return not bool(_NON_TEXT_MODEL_RE.search(str(model_id or '')))


def resolve_companion_text_model(provider: str, model_id: str, prompt: str, lang_ctx: dict | None = None) -> tuple[str, str, bool]:
    """
    If a user selects an image-only or non-text specialized model while requesting web-grounded text,
    resolves an appropriate free text-capable companion model without silently hiding the fallback.
    """
    if is_text_capable_model(model_id):
        return provider, model_id, False
    cands = select_candidate_models(prompt, has_documents=False, lang_ctx=lang_ctx)
    return cands[0]['provider'], cands[0]['model_id'], True


def select_manual_with_free_fallbacks(provider: str, model_id: str, prompt: str, has_documents: bool = False, lang_ctx: dict | None = None) -> list[dict]:
    """
    Places the user's explicitly chosen free model first, followed by healthy eligible free fallbacks
    across verified providers so transient 429/503 errors recover cleanly while disclosing any fallback used.
    """
    primary = {'provider': provider, 'model_id': model_id or '', 'is_primary_selection': True}
    out = [primary]
    seen = {(provider, model_id or '')}
    try:
        for cand in select_candidate_models(prompt, has_documents=has_documents, lang_ctx=lang_ctx):
            key = (cand['provider'], cand['model_id'])
            if key not in seen:
                seen.add(key)
                out.append(cand)
    except ValueError:
        pass
    return out[:6]
