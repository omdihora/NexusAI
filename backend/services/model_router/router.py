import re
from services.ai_providers.providers import catalog

CATEGORY_RULES = [
    ('coding', [r'\b(code|python|javascript|typescript|react|django|sql|bug|debug|function|api|regex|docker|git)\b', r'```']),
    ('mathematics', [r'\b(solve|equation|integral|derivative|matrix|probability|theorem|proof|algebra|calculus|math)\b', r'[=+\-*/^]{2,}']),
    ('document_analysis', [r'\b(document|pdf|docx|uploaded|excerpt|clause|contract|knowledge base|rag)\b']),
    ('summarization', [r'\b(summarize|summary|tldr|tl;dr|condense|key points|bullet points)\b']),
    ('research', [r'\b(research|compare|literature|sources|cite|evidence|analysis|investigate|survey)\b']),
    ('creative_writing', [r'\b(story|poem|essay|email|blog|script|creative|rewrite|tone|narrative)\b']),
    ('reasoning', [r'\b(why|tradeoff|architecture|design|strategy|logic|reason|evaluate|plan)\b']),
]

PREFERENCE_BY_CATEGORY = {
    'coding': [('gemini', 'gemini-2.5-flash'), ('groq', 'openai/gpt-oss-20b'), ('nvidia', 'nvidia/nemotron-3.5-lightning-30b-a3b'), ('openrouter', 'openrouter/free'), ('ollama', None)],
    'mathematics': [('groq', 'openai/gpt-oss-120b'), ('gemini', 'gemini-2.5-flash'), ('openrouter', 'openrouter/free'), ('ollama', None)],
    'reasoning': [('gemini', 'gemini-2.5-flash'), ('groq', 'openai/gpt-oss-120b'), ('nvidia', 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning'), ('openrouter', 'openrouter/free'), ('ollama', None)],
    'document_analysis': [('gemini', 'gemini-flash-lite-latest'), ('groq', 'openai/gpt-oss-20b'), ('openrouter', 'openrouter/free'), ('ollama', None)],
    'research': [('gemini', 'gemini-2.5-flash'), ('groq', 'qwen/qwen3.8-27b'), ('nvidia', 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning'), ('openrouter', 'openrouter/free'), ('ollama', None)],
    'creative_writing': [('groq', 'qwen/qwen3.8-27b'), ('gemini', 'gemini-flash-lite-latest'), ('openrouter', 'openrouter/free'), ('ollama', None)],
    'summarization': [('groq', 'openai/gpt-oss-20b'), ('gemini', 'gemini-flash-lite-latest'), ('nvidia', 'nvidia/nemotron-3.5-lightning-30b-a3b'), ('openrouter', 'openrouter/free'), ('ollama', None)],
    'general': [('openrouter', 'openrouter/free'), ('gemini', 'gemini-flash-lite-latest'), ('groq', 'openai/gpt-oss-20b'), ('nvidia', 'nvidia/nemotron-3.5-lightning-30b-a3b'), ('ollama', None)],
}


def classify_prompt(prompt: str) -> str:
    text = (prompt or '').lower()
    for category, patterns in CATEGORY_RULES:
        if any(re.search(pat, text) for pat in patterns):
            return category
    return 'general'


def select_candidate_models(prompt: str, has_documents: bool = False) -> list[dict]:
    category = 'document_analysis' if has_documents else classify_prompt(prompt)
    cat = catalog()
    available_models = [m for m in cat['models'] if m['available']]
    if not available_models:
        raise ValueError('No free AI providers are currently configured. Add OPENROUTER_API_KEY, or confirm Groq/Gemini free tier, or start local Ollama.')

    candidates = []
    seen = set()
    for pref_provider, pref_model in PREFERENCE_BY_CATEGORY.get(category, PREFERENCE_BY_CATEGORY['general']):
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
                        'reason': f"Classified request as '{category}'; selected verified free model {m['name']} ({m['provider']}).",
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
                'reason': f"Classified request as '{category}'; routed to available free model {m['name']}.",
            })
    return candidates


def select_best_model(prompt: str, has_documents: bool = False) -> dict:
    return select_candidate_models(prompt, has_documents=has_documents)[0]
