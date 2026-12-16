import datetime
import re
from typing import Any
from urllib.parse import urlparse

from .security import scrub_sensitive_from_query

URL_RE = re.compile(r'https?://[^\s<>"\'\)\]]+', re.IGNORECASE)

STATIC_SKIP_RE = [
    re.compile(r'^\s*(?:hi|hello|hey|namaste|kem cho|good\s+(?:morning|afternoon|evening)|thanks?|thank you)\b[.!?]*\s*$', re.I),
    re.compile(r'\b(?:write\s+a\s+(?:poem|story|haiku|essay|fiction)|roleplay|invent\s+a\s+fictional)\b', re.I),
    re.compile(r'^\s*(?:solve|simplify|factor|differentiate|integrate|calculate)\s+[0-9xXyYzZ\s+\-*/^=().]+\s*$', re.I),
    re.compile(r'\b(?:translate\s+(?:this|the\s+following)|correct\s+the\s+grammar|fix\s+(?:my|this)\s+(?:code|bug|python|js|react|sql))\b', re.I),
]

INTENT_CLUSTERS = [
    ('url_analysis', 1.0, [URL_RE]),
    ('weather', 0.95, [
        re.compile(r'\b(weather|temperature|forecast|rain(?:ing|fall)?|humidity|aqi|air\s+quality|monsoon|cyclone|heatwave|climate\s+in|mausam|ता.?मान|मौसम|હવામાન|વરસાદ)\b', re.I),
    ]),
    ('sports', 0.94, [
        re.compile(r'\b(score(?:card|s)?|match|vs\.?|fixture|schedule|points\s+table|standings|ipl|bcci|icc|world\s+cup|cricket|football|soccer|premier\s+league|champions\s+league|nba|f1|formula\s+1|tennis|wimbledon|olympics|wickets?|runs?|goal(?:s)?|won\s+yesterday|who\s+won|स्कोर|मैच|ક્રિકેટ|સ્કોર)\b', re.I),
    ]),
    ('finance_crypto', 0.94, [
        re.compile(r'\b(stock\s+price|share\s+price|nse|bse|sensex|nifty|nasdaq|s&p\s*500|dow\s+jones|market\s+cap|crypto(?:currency)?|bitcoin|btc|ethereum|eth|solana|dogecoin|exchange\s+rate|forex|usd\s+to\s+inr|eur\s+to\s+usd|gold\s+rate|silver\s+rate|ipo|earnings|शेयर|सोना|क्रिप्टो|ભાવ)\b', re.I),
    ]),
    ('date_time', 0.92, [
        re.compile(r'\b(what\s+(?:is\s+the\s+)?(?:current\s+)?(?:date|day|time)|today\'?s\s+date|current\s+time\s+in|what\s+time\s+is\s+it|aaj\s+ki\s+tarikh|आज\s+क्या\s+तारीख|આજે\s+કઈ\s+તારીખ)\b', re.I),
    ]),
    ('news_politics', 0.90, [
        re.compile(r'\b(news|headlines|breaking|election(?:s)?|prime\s+minister|president|cm\s+of|chief\s+minister|governor|cabinet|parliament|budget\s+20|policy|bill\s+passed|supreme\s+court|summit|geopolitics|treaty|war\s+update|ceasefire|who\s+is\s+the\s+(?:current|new)\b|समाचार|ताजा\s+खबर|સમાચાર)\b', re.I),
    ]),
    ('career_edu', 0.88, [
        re.compile(r'\b(admission(?:s)?|cut[\s-]?off|merit\s+list|neet|jee|upsc|gate|cat\s+exam|scholarship(?:s)?|fellowship|job\s+opening(?:s)?|hiring|internship(?:s)?|vacancy|recruitment|exam\s+date|admit\s+card|result\s+declared)\b', re.I),
    ]),
    ('tech_software', 0.86, [
        re.compile(r'\b(latest\s+version|release\s+notes?|changelog|cve-\d{4}|vulnerability|security\s+advisory|benchmark|documentation\s+for|what\'?s\s+new\s+in|new\s+features?\s+of|github\s+repo|npm\s+package|pypi)\b', re.I),
    ]),
    ('shopping_travel', 0.85, [
        re.compile(r'\b(price\s+in\s+india|price\s+of|on\s+amazon|flipkart|buy\s+online|specs|specifications|launch\s+date|flight(?:s)?\s+from|train\s+schedule|irctc|visa\s+requirements?|ticket\s+price|best\s+laptop\s+under|smartphone\s+under)\b', re.I),
    ]),
    ('research_facts', 0.80, [
        re.compile(r'\b(arxiv|research\s+paper|clinical\s+trial|who\s+report|gdp\s+of|population\s+of|inflation\s+rate|unemployment\s+rate|official\s+website|statistics|recent\s+study)\b', re.I),
    ]),
    ('freshness_signals', 0.78, [
        re.compile(r'\b(today|tonight|yesterday|this\s+week|this\s+month|this\s+year|currently|right\s+now|live|latest|recent(?:ly)?|up[\s-]?to[\s-]?date|happening|trending|update(?:s|d)?|still\s+active|status\s+of|2025|2026|2027|aaj|abhi|haal\s+hi\s+mein|taaza|nava)\b', re.I),
    ]),
]

FOLLOWUP_HINT_RE = re.compile(
    r'\b(what\s+about|how\s+about|and\s+(?:their|his|her|its|today|tomorrow)|who\s+(?:won|leads?|is\s+#?1)|more\s+details?|verify|check\s+(?:online|again|sources?)|in\s+india|price\s+now|their\s+next)\b',
    re.I,
)


def extract_urls_from_text(text: str) -> list[str]:
    found = URL_RE.findall(str(text or ''))
    dedup = []
    seen = set()
    for raw in found:
        cleaned = raw.rstrip('.,;:!?)]}')
        if cleaned and cleaned not in seen:
            seen.add(cleaned)
            dedup.append(cleaned)
    return dedup[:5]


def _extract_prior_context_topic(history: list[dict] | None) -> str:
    if not history:
        return ''
    for item in reversed(history[-6:]):
        if item.get('role') == 'user':
            txt = ' '.join(str(item.get('content') or '').split()).strip()
            if txt and len(txt) > 8:
                return txt[:140]
    return ''


def _build_optimized_queries(
    raw_query: str,
    intent: str,
    urls: list[str],
    history: list[dict] | None = None,
) -> list[str]:
    now_utc = datetime.datetime.now(datetime.timezone.utc)
    year = now_utc.year
    day_month_year = now_utc.strftime('%d %b %Y')

    # Remove explicit raw URLs and conversational filler prefixes iteratively
    clean = URL_RE.sub('', str(raw_query or '')).strip()
    filler_prefix = re.compile(
        r'^(?:hey\b|hi\b|hello\b|bro\b|please\b|can\s+you(?:\s+please)?\b|could\s+you(?:\s+please)?\b|would\s+you\b|'
        r'i\s+want(?:\s+to\s+(?:know|see|find|check|get))?\b|i\s+need(?:\s+to\s+(?:know|check|find))?\b|'
        r'tell\s+me(?:\s+about)?\b|give\s+me(?:\s+the)?\b|show\s+me(?:\s+the)?\b|find(?:\s+out)?\b|'
        r'what(?:\'s|\s+is|\s+are)(?:\s+the)?\b|who(?:\'s|\s+is|\s+are)(?:\s+the)?\b|'
        r'search(?:\s+the\s+web)?(?:\s+for)?\b|check(?:\s+the)?\b|look\s+up\b)\s*[,:-]*\s*',
        re.I,
    )
    for _ in range(4):
        updated = filler_prefix.sub('', clean).strip()
        if updated == clean:
            break
        clean = updated
    clean = scrub_sensitive_from_query(clean.rstrip('? '))

    # Resolve vague follow-up pronouns using previous user topic
    if history and (len(clean.split()) <= 5 or FOLLOWUP_HINT_RE.search(clean)):
        prior = _extract_prior_context_topic(history)
        if prior and prior.lower() not in clean.lower():
            clean = scrub_sensitive_from_query(f'{prior} {clean}')

    if not clean and urls:
        host = urlparse(urls[0]).netloc
        clean = f'{host} overview'

    queries = []
    if clean:
        if intent in ('sports', 'news_politics') and str(year) not in clean:
            queries.append(f'{clean} {day_month_year}')
        elif intent in ('career_edu', 'tech_software', 'shopping_travel') and str(year) not in clean:
            queries.append(f'{clean} {year}')
        queries.append(clean)
        if intent == 'sports' and 'live score' not in clean.lower():
            queries.append(f'{clean} live score {year}')
        elif intent == 'finance_crypto' and 'price' not in clean.lower() and 'rate' not in clean.lower():
            queries.append(f'{clean} live price market')
        elif intent == 'news_politics' and 'news' not in clean.lower():
            queries.append(f'{clean} latest news {year}')

    # Deduplicate preserving order, max 3 queries
    unique = []
    seen = set()
    for q in queries:
        k = q.lower().strip()
        if k and k not in seen:
            seen.add(k)
            unique.append(q.strip())
        if len(unique) >= 3:
            break
    return unique


def classify_search_need(
    query: str,
    search_mode: str = 'auto',
    history: list[dict] | None = None,
    has_documents: bool = False,
) -> dict[str, Any]:
    """
    Semantic + multi-turn intent detector deciding whether web search / URL inspection
    is required, which domain category applies, and generating optimized search queries.
    """
    mode = (search_mode or 'auto').strip().lower()
    if mode not in ('auto', 'always', 'off'):
        mode = 'auto'

    text = ' '.join(str(query or '').split()).strip()
    urls = extract_urls_from_text(text)

    if mode == 'off':
        return {
            'should_search': False,
            'search_mode': 'off',
            'intent': 'disabled',
            'confidence': 0.0,
            'urls': urls,
            'queries': [],
            'reason': 'Search Off mode selected by user.',
        }

    # Check domain clusters even when mode == 'always' so structured extractors (Open-Meteo, FX, etc.) trigger
    best_intent = 'general_web'
    best_conf = 0.0
    matched_signals = []

    for intent_name, weight, patterns in INTENT_CLUSTERS:
        for pat in patterns:
            if pat.search(text):
                matched_signals.append(intent_name)
                if weight > best_conf:
                    best_conf = weight
                    best_intent = intent_name
                break

    if mode == 'always':
        queries = _build_optimized_queries(text, best_intent, urls, history)
        return {
            'should_search': bool(queries or urls),
            'search_mode': 'always',
            'intent': best_intent,
            'confidence': max(best_conf, 0.95),
            'urls': urls,
            'queries': queries,
            'reason': 'Always Search mode is active.',
        }

    # Auto mode: URL analysis always runs when public URLs are supplied
    if urls:
        queries = _build_optimized_queries(text, 'url_analysis', urls, history)
        return {
            'should_search': True,
            'search_mode': 'auto',
            'intent': 'url_analysis',
            'confidence': 1.0,
            'urls': urls,
            'queries': queries,
            'reason': 'Public URL detected for live webpage analysis.',
        }

    # Skip pure static/creative/code-fixing tasks unless strong live signal matched
    if best_conf < 0.86 and any(p.search(text) for p in STATIC_SKIP_RE):
        return {
            'should_search': False,
            'search_mode': 'auto',
            'intent': 'static_offline',
            'confidence': 0.1,
            'urls': [],
            'queries': [],
            'reason': 'Offline reasoning/coding/creative task requires no web lookup.',
        }

    # If documents are attached without explicit external/live intent, keep focus grounded on user documents
    if has_documents and best_conf < 0.85:
        return {
            'should_search': False,
            'search_mode': 'auto',
            'intent': 'document_grounded',
            'confidence': 0.2,
            'urls': [],
            'queries': [],
            'reason': 'Question targets uploaded documents.',
        }

    # Multi-turn follow-up resolution against prior live conversation context
    prior_topic = _extract_prior_context_topic(history)
    if best_conf == 0.0 and prior_topic and FOLLOWUP_HINT_RE.search(text):
        for intent_name, weight, patterns in INTENT_CLUSTERS:
            if any(pat.search(prior_topic) for pat in patterns):
                best_intent = intent_name
                best_conf = round(max(0.76, weight - 0.1), 2)
                matched_signals.append(f'followup:{intent_name}')
                break

    # Temporal / "who/what/when/where is current X" factual ambiguity heuristic
    if best_conf == 0.0 and re.search(
        r'\b(?:who\s+is\s+(?:the\s+)?(?:ceo|founder|owner|winner|coach|captain|author|director)\s+of|latest\s+\w+|top\s+\d+\s+\w+\s+in\s+202\d|does\s+\w+\s+support|is\s+\w+\s+still\s+(?:open|free|available|alive|running))\b',
        text,
        re.I,
    ):
        best_intent = 'general_web'
        best_conf = 0.78

    should_search = best_conf >= 0.75
    queries = _build_optimized_queries(text, best_intent, urls, history) if should_search else []

    return {
        'should_search': should_search,
        'search_mode': 'auto',
        'intent': best_intent if should_search else 'static_offline',
        'confidence': best_conf,
        'urls': urls,
        'queries': queries,
        'reason': (
            f"Semantic intent '{best_intent}' detected ({', '.join(matched_signals[:3]) or 'fresh info needed'})."
            if should_search
            else 'General knowledge / static reasoning task.'
        ),
    }
