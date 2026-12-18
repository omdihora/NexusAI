import datetime
import difflib
import hashlib
import json
import os
import re
from typing import Any
from zoneinfo import ZoneInfo

import httpx
from django.core.cache import cache

from .config import get_search_config
from .security import scrub_sensitive_from_query

# Common abbreviations & frequent phonetic misspellings across sports, news, markets, tech, weather
TERM_CORRECTIONS = {
    'ind': 'India',
    'sl': 'Sri Lanka',
    'sri': 'Sri',
    'srilanka': 'Sri Lanka',
    'scrilanka': 'Sri Lanka',
    'shrilanka': 'Sri Lanka',
    'srilnka': 'Sri Lanka',
    'aus': 'Australia',
    'austraila': 'Australia',
    'pak': 'Pakistan',
    'pakstan': 'Pakistan',
    'eng': 'England',
    'nz': 'New Zealand',
    'sa': 'South Africa',
    'wi': 'West Indies',
    'ban': 'Bangladesh',
    'afg': 'Afghanistan',
    'ire': 'Ireland',
    'zim': 'Zimbabwe',
    'rcb': 'Royal Challengers Bengaluru RCB',
    'csk': 'Chennai Super Kings CSK',
    'mi': 'Mumbai Indians MI',
    'kkr': 'Kolkata Knight Riders KKR',
    'srh': 'Sunrisers Hyderabad SRH',
    'dc': 'Delhi Capitals',
    'pbks': 'Punjab Kings',
    'rr': 'Rajasthan Royals',
    'gt': 'Gujarat Titans',
    'lsg': 'Lucknow Super Giants',
    'mancity': 'Manchester City',
    'manutd': 'Manchester United',
    'ars': 'Arsenal',
    'liv': 'Liverpool',
    'rm': 'Real Madrid',
    'fcb': 'FC Barcelona',
    'psg': 'Paris Saint-Germain',
    'btc': 'Bitcoin',
    'eth': 'Ethereum',
    'sol': 'Solana',
    'usdinr': 'USD to INR exchange rate',
    'eurusd': 'EUR to USD exchange rate',
    'weathr': 'weather',
    'wether': 'weather',
    'wheather': 'weather',
    'temprature': 'temperature',
    'tempurature': 'temperature',
    'ahmdabad': 'Ahmedabad',
    'ahamdabad': 'Ahmedabad',
    'bengaluru': 'Bengaluru',
    'banglore': 'Bengaluru',
    'mumbay': 'Mumbai',
    'delh': 'Delhi',
    'electon': 'election',
    'elecion': 'election',
    'cricet': 'cricket',
    'criket': 'cricket',
    'scroe': 'score',
    'scor': 'score',
    'scroecard': 'scorecard',
    'ive': 'live',
    'lve': 'live',
    'llive': 'live',
    'tody': 'today',
    'tday': 'today',
    'sauth': 'south',
    'engalnd': 'england',
    'pric': 'price',
    'pice': 'price',
    'releaze': 'release',
    'relase': 'release',
    'scholership': 'scholarship',
    'admisson': 'admission',
    'internshp': 'internship',
    'upates': 'updates',
    'nwes': 'news',
    'newz': 'news',
    'intl': 'international',
    'mkt': 'market',
    'pol': 'politics',
    'govt': 'government',
    'tech': 'technology',
    'guj': 'Gujarat',
}

VOCAB_CORRECTION_POOL = [
    'India', 'Sri Lanka', 'Australia', 'Pakistan', 'England', 'South Africa', 'New Zealand',
    'Bangladesh', 'Afghanistan', 'West Indies', 'cricket', 'football', 'weather', 'temperature',
    'forecast', 'Bitcoin', 'Ethereum', 'exchange', 'price', 'stock', 'election', 'news',
    'scorecard', 'match', 'tournament', 'Ahmedabad', 'Bengaluru', 'Mumbai', 'Delhi', 'Chennai',
    'Hyderabad', 'Kolkata', 'scholarship', 'admission', 'internship', 'release', 'policy',
]

STATIC_SIMPLE_RE = re.compile(
    r'^\s*(?:(?:hi+|hello+|hey+|hlo|yo|sup|namaste|namaskar|kem\s*cho|su\s*chale)(?:\s+there)?[\s,!?]*)*'
    r'(?:good\s+(?:morning|afternoon|evening|night)|how\s+are\s+you(?:\s+doing)?(?:\s+today)?|how\'?s\s+it\s+going(?:\s+today)?|'
    r'kaise\s*ho|kaisa\s*hai|who\s+are\s+you|what\s+can\s+you\s+do|what\s+is\s+your\s+name|'
    r'thanks?(?:\s+you|\s+a\s+lot)?|thank\s+you(?:\s+so\s+much)?|shukriya|dhanyawad|'
    r'ok(?:ay)?|cool|nice|great|awesome|bye+|goodbye|see\s+you|'
    r'(?:hi+|hello+|hey+|hlo|yo|sup|namaste|namaskar|kem\s*cho|su\s*chale)(?:\s+there)?)[!?.,\s]*$',
    re.I,
)


def deterministic_spell_and_expand(query: str) -> tuple[str, list[str], bool]:
    """
    Normalizes abbreviations & common phonetic typos synchronously (<1ms),
    keeping unknown words intact while resolving obvious typos via dictionary + fuzzy match.
    Returns (normalized_text, entities, had_corrections).
    """
    tokens = re.findall(r"https?://\S+|[A-Za-z0-9\u0900-\u0d7f']+|[.,!?:/-]", str(query or ''))
    out: list[str] = []
    entities: list[str] = []
    changed = False

    for tok in tokens:
        if tok.startswith('http') or not tok[0].isalnum():
            out.append(tok)
            continue
        low = tok.lower()
        if low in TERM_CORRECTIONS:
            repl = TERM_CORRECTIONS[low]
            out.append(repl)
            entities.append(repl)
            if repl.lower() != low:
                changed = True
            continue
        if len(low) >= 5 and tok.isalpha():
            close = difflib.get_close_matches(tok, VOCAB_CORRECTION_POOL, n=1, cutoff=0.83)
            if close and close[0].lower() != low:
                out.append(close[0])
                entities.append(close[0])
                changed = True
                continue
        out.append(tok)
        if (tok[0].isupper() or len(low) >= 4) and low not in {
            'tell', 'give', 'show', 'find', 'want', 'need', 'today', 'live', 'score', 'match', 'news', 'latest',
            'about', 'please', 'what', 'when', 'where', 'which',
        }:
            entities.append(tok)

    rebuilt = ' '.join(out)
    rebuilt = re.sub(r'\s+([.,!?])', r'\1', rebuilt)
    return ' '.join(rebuilt.split()).strip(), entities[:8], changed


def _server_date_strings(user_timezone: str = 'UTC') -> tuple[str, str, str]:
    now_utc = datetime.datetime.now(datetime.timezone.utc)
    try:
        tz = ZoneInfo(user_timezone or 'UTC')
        now_local = now_utc.astimezone(tz)
    except Exception:
        now_local = now_utc
    return (
        now_local.strftime('%Y-%m-%d'),
        now_local.strftime('%d %B %Y').lstrip('0'),
        now_local.strftime('%d %b %Y').lstrip('0'),
    )


def _select_free_rewriter_provider(exclude: tuple[str, ...] = ()) -> tuple[str, str] | None:
    """Picks Gemini Flash-Lite first (unless 404/blocked), then fastest free-tier fallback."""
    from services.ai_providers.providers import _is_model_blocked, is_provider_enabled
    for pid, mid in (
        ('gemini', 'gemini-2.5-flash-lite'),
        ('gemini', 'gemini-3.5-flash-lite'),
        ('gemini', 'gemini-2.5-flash'),
        ('groq', 'qwen/qwen3.8-27b'),
        ('nvidia', 'qwen/qwen4-35b-a3b'),
        ('openrouter', 'openrouter/free'),
    ):
        if pid in exclude:
            continue
        if pid == 'gemini' and cache.get(f'nexus:gemini_model_404:{mid}'):
            continue
        enabled, _ = is_provider_enabled(pid)
        if enabled:
            blocked, _ = _is_model_blocked(pid, mid)
            if not blocked:
                return pid, mid
    return None


def _parse_json_object(raw: str) -> dict[str, Any] | None:
    s = str(raw or '').strip()
    if s.startswith('```'):
        s = re.sub(r'^```[a-zA-Z]*\s*', '', s)
        s = re.sub(r'\s*```$', '', s)
    m = re.search(r'\{[\s\S]*\}', s)
    if not m:
        return None
    try:
        data = json.loads(m.group(0))
        return data if isinstance(data, dict) else None
    except Exception:
        return None


def rewrite_and_route_with_ai(
    query: str,
    *,
    history: list[dict] | None = None,
    user_timezone: str = 'UTC',
    has_documents: bool = False,
) -> dict[str, Any] | None:
    """
    Uses an existing free-tier model (Groq/Gemini/OpenRouter) with a strict short timeout
    to perform spell correction, abbreviation expansion, semantic intent routing, entity
    recognition, disambiguation checks, and multi-query search rewriting.
    Returns None gracefully if disabled, unavailable, or slow (fallback takes over cleanly).
    """
    cfg = get_search_config()
    if not cfg['enable_query_rewriting'] and not cfg['enable_semantic_routing']:
        return None
    raw = ' '.join(str(query or '').split()).strip()
    if not raw or STATIC_SIMPLE_RE.match(raw):
        return None

    chosen = _select_free_rewriter_provider()
    if not chosen:
        return None
    provider, model_id = chosen

    iso_date, full_date, short_date = _server_date_strings(user_timezone)
    cache_key = 'nexus:rewrite:v1:' + hashlib.sha256(
        f'{raw.lower()}|{iso_date}|{has_documents}|{str((history or [])[-2:])[:200]}'.encode('utf-8', errors='ignore')
    ).hexdigest()[:24]
    cached = cache.get(cache_key)
    if isinstance(cached, dict):
        return cached

    hist_lines = []
    for h in (history or [])[-4:]:
        role = h.get('role', 'user')
        txt = ' '.join(str(h.get('content') or '').split())[:140]
        if txt:
            hist_lines.append(f'{role}: {txt}')
    hist_ctx = '\n'.join(hist_lines) or 'None'

    sys_prompt = (
        f"You are Nexus AI's Semantic Query Analyzer. Current date is {full_date} ({iso_date}, timezone {user_timezone}).\n"
        "Analyze the user's message + recent chat context and output STRICT JSON ONLY (no markdown):\n"
        "{\n"
        '  "needs_search": boolean,\n'
        '  "clarification_needed": boolean,\n'
        '  "clarification_question": string,\n'
        '  "intent": "sports"|"news_politics"|"weather"|"finance_crypto"|"career_edu"|"tech_software"|"shopping_travel"|"research_facts"|"url_analysis"|"date_time"|"general_web"|"static_offline",\n'
        '  "corrected_query": string,\n'
        '  "entities": [string],\n'
        '  "search_queries": [string]\n'
        "}\n"
        "Rules:\n"
        "1. Fix spelling errors and expand sports/country/finance abbreviations using context (e.g. 'ind vs scrilanka?' -> 'India vs Sri Lanka current cricket match', intent='sports', needs_search=true).\n"
        "2. Set clarification_needed=true ONLY if genuinely unresolvable (e.g. 'ind vs?' with no prior topic).\n"
        f"3. Write up to {cfg['parallel_queries']} diverse, high-signal date-aware search queries (include '{short_date}' or current match/series keywords for live sports/news; avoid conversational words like 'i want').\n"
        "4. Activate needs_search=true for ANY question needing external, live, verifiable, post-cutoff, or real-world facts (not restricted to fixed categories — e.g. policies, schedules, rankings, events, venues, public figures, releases, local facts).\n"
        "5. Pure coding questions (writing/debugging algorithms, syntax, SQL, React/Python snippets), math equations, creative writing, translations of user-provided text, or casual greetings MUST set needs_search=false and intent='static_offline'.\n"
        "6. Never include PII, secrets, or emails in search_queries."
    )
    user_msg = f"Recent conversation:\n{hist_ctx}\n\nDocuments attached: {has_documents}\nUser message: {scrub_sensitive_from_query(raw)}"

    def _finalize_parsed(parsed: dict[str, Any] | None, used_p: str, used_m: str) -> dict[str, Any] | None:
        if not parsed or 'intent' not in parsed:
            return None
        valid_intents = {
            'sports', 'news_politics', 'weather', 'finance_crypto', 'career_edu',
            'tech_software', 'shopping_travel', 'research_facts', 'url_analysis',
            'date_time', 'local_places', 'general_web', 'static_offline',
        }
        intent = str(parsed.get('intent', 'general_web'))
        if intent not in valid_intents:
            intent = 'general_web'
        queries = [
            scrub_sensitive_from_query(str(q))
            for q in (parsed.get('search_queries') or [])
            if str(q).strip()
        ][:cfg['parallel_queries']]
        result = {
            'needs_search': bool(parsed.get('needs_search', False)),
            'clarification_needed': bool(parsed.get('clarification_needed', False)),
            'clarification_question': str(parsed.get('clarification_question') or '').strip()[:240],
            'intent': intent,
            'corrected_query': scrub_sensitive_from_query(str(parsed.get('corrected_query') or raw)),
            'entities': [str(e).strip() for e in (parsed.get('entities') or []) if str(e).strip()][:8],
            'search_queries': queries,
            'rewriter_provider': f'{used_p}:{used_m}',
        }
        cache.set(cache_key, result, timeout=180)
        return result

    try:
        if provider == 'gemini':
            try:
                from google import genai
                from google.genai import types
                client = genai.Client(
                    api_key=os.environ['GEMINI_API_KEY'].strip(),
                    http_options=types.HttpOptions(timeout=2800),
                )
                for gmid in (model_id, 'gemini-3.5-flash-lite', 'gemini-2.5-flash'):
                    if not gmid or cache.get(f'nexus:gemini_model_404:{gmid}'):
                        continue
                    try:
                        gr = client.models.generate_content(
                            model=gmid,
                            contents=user_msg,
                            config=types.GenerateContentConfig(
                                system_instruction=sys_prompt,
                                temperature=0.0,
                                max_output_tokens=260,
                            ),
                        )
                        parsed = _parse_json_object(getattr(gr, 'text', '') or '')
                        fin = _finalize_parsed(parsed, 'gemini', gmid)
                        if fin:
                            return fin
                    except Exception as gexc:
                        gs = str(gexc).lower()
                        if '404' in gs or 'not_found' in gs:
                            cache.set(f'nexus:gemini_model_404:{gmid}', True, timeout=3600)
                        continue
            except Exception:
                pass
            fallback_p = _select_free_rewriter_provider(exclude=('gemini',))
            if not fallback_p:
                return None
            provider, model_id = fallback_p

        from services.ai_providers.providers import PROVIDERS
        p_cfg = PROVIDERS[provider]
        headers = {
            'Content-Type': 'application/json',
            'Authorization': f"Bearer {os.environ[p_cfg['key_env']].strip()}",
        }
        payload = {
            'model': model_id,
            'messages': [
                {'role': 'system', 'content': sys_prompt},
                {'role': 'user', 'content': user_msg},
            ],
            'max_tokens': 260,
            'temperature': 0.0,
            'stream': False,
        }
        if provider == 'openrouter':
            payload['reasoning'] = {'effort': 'low', 'exclude': True}
        with httpx.Client(timeout=2.2) as client:
            resp = client.post(p_cfg['url'], headers=headers, json=payload)
            if resp.status_code != 200:
                return None
            data = resp.json() or {}
            content = ((data.get('choices') or [{}])[0].get('message') or {}).get('content') or ''
            parsed = _parse_json_object(content)
            return _finalize_parsed(parsed, provider, model_id)
    except Exception:
        return None


def rewrite_retry_queries(
    original_query: str,
    corrected_query: str,
    intent: str,
    entities: list[str],
    initial_sources: list[dict[str, Any]],
    rejected_reasons: list[dict[str, str]],
    attempt: int = 1,
    user_timezone: str = 'UTC',
) -> list[str]:
    """
    Constructs targeted retry queries when initial retrieved sources are outdated,
    squad/preview-only, or fail validation, harvesting useful event tokens (e.g. '2nd ODI').
    """
    _, full_date, short_date = _server_date_strings(user_timezone)
    year = full_date.split()[-1]

    discovered_tokens: list[str] = []
    blob = ' '.join(f"{s.get('title', '')} {s.get('snippet', '')}" for s in (initial_sources or []))
    for pat in (
        r'\b(?:1st|2nd|3rd|4th|5th)\s+(?:ODI|Test|T20I?|Match)\b',
        r'\b(?:IPL|WPL|UCL|Premier League|World Cup|Asia Cup|Series)\s+\d{4}\b',
    ):
        m = re.search(pat, blob, re.I)
        if m:
            discovered_tokens.append(m.group(0))

    base = scrub_sensitive_from_query(corrected_query or original_query)
    event_hint = ' '.join(discovered_tokens[:2])
    retries: list[str] = []

    if intent == 'sports':
        if attempt == 1:
            retries.append(f"{base} {event_hint} live scorecard result {short_date}".strip())
            retries.append(f"{' '.join(entities[:2]) or base} live score espncricinfo cricbuzz {year}".strip())
        else:
            retries.append(f"{base} full scorecard match result {full_date}".strip())
            retries.append(f"{base} today match winner score {year}".strip())
    elif intent == 'news_politics':
        retries.append(f"{base} breaking updates {short_date}".strip())
        retries.append(f"{base} today official announcement {year}".strip())
    elif intent == 'finance_crypto':
        retries.append(f"{base} current price chart {short_date}".strip())
        retries.append(f"{base} market rate today {year}".strip())
    else:
        retries.append(f"{base} latest update {short_date}".strip())
        retries.append(f"{base} official source {year}".strip())

    out = []
    seen = set()
    for q in retries:
        nq = ' '.join(q.split()).strip()
        if nq and nq.lower() not in seen:
            seen.add(nq.lower())
            out.append(nq)
    return out[:3]
