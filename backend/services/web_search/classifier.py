import datetime
import re
from typing import Any
from urllib.parse import urlparse

from .config import get_search_config
from .rewriter import (
    deterministic_spell_and_expand,
    rewrite_and_route_with_ai,
)
from .security import scrub_sensitive_from_query

URL_RE = re.compile(r'https?://[^\s<>"\'\)\]]+', re.IGNORECASE)

STATIC_SKIP_RE = [
    re.compile(
        r'^\s*(?:(?:hi+|hello+|hey+|hlo|yo|sup|namaste|namaskar|kem\s*cho|su\s*chale)(?:\s+there)?[\s,!?]*)*'
        r'(?:good\s+(?:morning|afternoon|evening|night)|how\s+are\s+you(?:\s+doing)?(?:\s+today)?|how\'?s\s+it\s+going(?:\s+today)?|'
        r'kaise\s*ho|kaisa\s*hai|who\s+are\s+you|what\s+can\s+you\s+do|what\s+is\s+your\s+name|'
        r'thanks?(?:\s+you|\s+a\s+lot)?|thank\s+you(?:\s+so\s+much)?|shukriya|dhanyawad|'
        r'ok(?:ay)?|cool|nice|great|awesome|bye+|goodbye|see\s+you|'
        r'(?:hi+|hello+|hey+|hlo|yo|sup|namaste|namaskar|kem\s*cho|su\s*chale)(?:\s+there)?)[!?.,\s]*$',
        re.I,
    ),
    re.compile(r'\b(?:write\s+a\s+(?:poem|story|haiku|essay|fiction)|roleplay|invent\s+a\s+fictional)\b', re.I),
    re.compile(r'^\s*(?:solve|simplify|factor|differentiate|integrate|calculate)\s+[0-9xXyYzZ\s+\-*/^=().]+\s*$', re.I),
    re.compile(r'\b(?:translate\s+(?:this|the\s+following)|correct\s+the\s+grammar|fix\s+(?:my|this)\s+(?:code|bug|python|js|react|sql))\b', re.I),
    re.compile(
        r'^(?!.*\b(?:latest|202[4-9]|release|changelog|cve|version|update|news|price)\b)'
        r'.*\b(?:write|create|implement|refactor|optimize|explain|debug|sort|reverse|binary\s+search|linked\s+list)\b'
        r'.*\b(?:python|javascript|typescript|java|c\+\+|rust|golang|react|django|sql|html|css|regex|function|class|algorithm)\b',
        re.I,
    ),
]

INTENT_CLUSTERS = [
    ('url_analysis', 1.0, [URL_RE]),
    ('weather', 0.95, [
        re.compile(r'\b(weather|temperature|forecast|rain(?:ing|fall)?|humidity|aqi|air\s+quality|pollution|monsoon|cyclone|heatwave|climate\s+in|mausam|ता.?मान|मौसम|હવામાન|વરસાદ)\b', re.I),
    ]),
    ('local_places', 0.94, [
        re.compile(r'\b(?:restaurants?|hospitals?|clinics?|cafes?|coffee\s+shops?|pharmacies|chemist|atms?|banks?|hotels?|petrol\s+pumps?|gas\s+stations?|ev\s+chargers?|parks?|malls?|gyms?|places?)\s+(?:near\s+me|nearby|around\s+me|close\s+to\s+me|in\s+my\s+area)|\bnearby\s+(?:restaurants?|hospitals?|clinics?|cafes?|pharmacies|atms?|hotels?|parks?|medical)\b', re.I),
    ]),
    ('sports', 0.94, [
        re.compile(r'\b(score(?:card|s)?|match(?:es)?|vs\.?|fixture|schedule|points\s+table|standings|ipl|bcci|icc|world\s+cup|cricket|football|soccer|premier\s+league|champions\s+league|nba|f1|formula\s+1|tennis|wimbledon|olympics|wickets?|runs?|goal(?:s)?|won\s+yesterday|who\s+won\s+(?:yesterday|the\s+match|the\s+game|the\s+series|the\s+ipl|the\s+world\s+cup|the\s+final|the\s+toss)|who\s+is\s+(?:batting|bowling)|batting|bowling|innings|overs?|run\s*rate|crr|rrr|partnership|toss|trail\s+by|lead\s+by|स्कोर|मैच|ક્રિકેટ|સ્કોર)\b', re.I),
    ]),
    ('finance_crypto', 0.94, [
        re.compile(r'\b(stock\s+price|share\s+price|nse|bse|sensex|nifty|nasdaq|s&p\s*500|dow\s+jones|market\s+cap|crypto(?:currency)?|bitcoin|btc|ethereum|eth|solana|dogecoin|exchange\s+rate|forex|usd\s+to\s+inr|eur\s+to\s+usd|gold\s+rate|silver\s+rate|ipo|earnings|शेयर|सोना|क्रिप्टो|ભાવ)\b', re.I),
    ]),
    ('date_time', 0.92, [
        re.compile(r'\b(what\s+(?:is\s+the\s+)?(?:current\s+)?(?:date|day|time)|today\'?s\s+date|current\s+time(?:\s+in\s+\w+)?|time\s+in\s+[a-z\s]{2,24}|what\s+time\s+is\s+it|aaj\s+ki\s+tarikh|आज\s+क्या\s+तारीख|આજે\s+કઈ\s+તારીખ)\b', re.I),
    ]),
    ('news_politics', 0.91, [
        re.compile(r'\b(news|headlines|breaking|updates?|local\s+news|news\s+near\s+me|recent\s+events|current\s+events|current\s+affairs|what\s+happened\s+today|what\'?s\s+happening|latest\s+update|election(?:s)?|political\s+developments?|prime\s+minister|president|cm\s+of|chief\s+minister|governor|cabinet|parliament|budget\s+20|policy|bill\s+passed|supreme\s+court|summit|geopolitics|treaty|war\s+update|ceasefire|who\s+is\s+the\s+(?:current|new)\b|stock\s+market\s+news|tech(?:nology)?\s+updates?|sports\s+updates?|ahmedabad\s+news|india\s+news|international\s+news|world\s+news|business\s+news|science\s+news|entertainment\s+news|समाचार|ताजा\s+खबर|તાજા\s+સમાચાર|સમાચાર|aaj\s+ki\s+khabar|taaza\s+khabar)\b', re.I),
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
    r'\b(what\s+about|how\s+about|now\s+tell\s+me|tell\s+me\s+now|what\s+about\s+now|check\s+now|try\s+again|tell\s+me\s+today|and\s+(?:their|his|her|its|today|tomorrow)|who\s+(?:won|leads?|is\s+#?1|is\s+batting|is\s+bowling)|score\s+now|what\s+is\s+the\s+score|latest\s+update|more\s+details?|verify|check\s+(?:online|again|sources?)|in\s+india|price\s+now|their\s+next)\b',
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
    vague_re = re.compile(
        r'^(?:current\s+match|what\s+is\s+the\s+score(?:\s+now)?|who\s+is\s+(?:batting|bowling)|'
        r'what\s+happened\s+today|give\s+me\s+the\s+latest\s+update|now\s+tell\s+me|tell\s+me\s+now|what\s+about\s+now)\??$',
        re.I,
    )
    for item in reversed(history[-6:]):
        if item.get('role') != 'user':
            continue
        txt = ' '.join(str(item.get('content') or '').split()).strip()
        if txt and len(txt) > 8 and not vague_re.match(txt):
            return txt[:140]
    for item in reversed(history[-6:]):
        if item.get('role') != 'assistant':
            continue
        txt = ' '.join(str(item.get('content') or '').split()).strip()
        first_line = txt.split('.')[0][:140] if txt else ''
        if first_line and not first_line.lower().startswith(('i am unable', 'i cannot', 'i do not have')):
            return first_line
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
        r'tell\s+me(?:\s+(?:the|about))?\b|give\s+me(?:\s+the)?\b|show\s+me(?:\s+the)?\b|find(?:\s+out)?\b|'
        r'(?:the\s+)?(?:live|latest|current)?\s*scores?(?:\s+of|\s+for)?\b|'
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
        else:
            queries.append(clean)
        if intent == 'sports' and 'live score' not in clean.lower():
            queries.append(f'{clean} live score {year}')
        elif intent == 'finance_crypto' and 'price' not in clean.lower() and 'rate' not in clean.lower():
            queries.append(f'{clean} live price market')
        elif intent == 'news_politics':
            cleaned_topic = re.sub(r'\b(today\'?s?|latest|breaking|top|headlines|news)\b', '', clean, flags=re.I)
            cleaned_topic = re.sub(r"^['’]s\b", '', cleaned_topic.strip()).strip()
            cleaned_topic = ' '.join(cleaned_topic.split()).strip()
            if cleaned_topic and (cleaned_topic.lower() not in clean.lower() or len(queries) < 2):
                queries.append(f'{cleaned_topic} top news {day_month_year}'.strip())
            elif not queries or len(queries) < 2:
                queries.append(f'top breaking news {day_month_year}')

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
    user_timezone: str = 'UTC',
    use_ai_rewriter: bool = True,
) -> dict[str, Any]:
    """
    Semantic + spell-corrected + context-aware intent detector and multi-query rewriter.
    Combines instant deterministic abbreviation/typo expansion, regex domain detection,
    and optional zero-cost LLM semantic analysis (`rewrite_and_route_with_ai`).
    """
    cfg = get_search_config()
    mode = (search_mode or 'auto').strip().lower()
    if mode not in ('auto', 'always', 'off'):
        mode = 'auto'

    raw_text = ' '.join(str(query or '').split()).strip()
    urls = extract_urls_from_text(raw_text)

    if mode == 'off':
        return {
            'should_search': False,
            'search_mode': 'off',
            'intent': 'disabled',
            'confidence': 0.0,
            'original_query': raw_text,
            'corrected_query': raw_text,
            'entities': [],
            'clarification_needed': False,
            'clarification_question': '',
            'urls': urls,
            'queries': [],
            'rewriter_provider': 'none',
            'reason': 'Search Off mode selected by user.',
        }

    # Step 1: Fast deterministic spell-correction & abbreviation expansion (<1ms)
    det_changed = False
    if cfg['enable_spell_correction']:
        corrected_text, det_entities, det_changed = deterministic_spell_and_expand(raw_text)
    else:
        corrected_text, det_entities = raw_text, []

    # Handle genuinely unresolvable shorthand matchup like "ind vs?" with no second team & no history
    if re.match(r'^\s*[a-z]{2,12}\s+vs\.?\s*\??\s*$', raw_text, re.I) and not _extract_prior_context_topic(history):
        expanded = corrected_text.rstrip('? ').strip()
        return {
            'should_search': False,
            'search_mode': mode,
            'intent': 'clarification_needed',
            'confidence': 0.5,
            'original_query': raw_text,
            'corrected_query': corrected_text,
            'entities': det_entities,
            'clarification_needed': True,
            'clarification_question': f'Which opponent or event did you mean for "{expanded}"?',
            'urls': urls,
            'queries': [],
            'rewriter_provider': 'deterministic',
            'reason': 'Ambiguous incomplete matchup query requires clarification.',
        }

    # Step 2: Regex intent scoring over spell-corrected + expanded text
    best_intent = 'general_web'
    best_conf = 0.0
    matched_signals = []
    probe = f'{raw_text} {corrected_text}'

    for intent_name, weight, patterns in INTENT_CLUSTERS:
        for pat in patterns:
            if pat.search(probe):
                matched_signals.append(intent_name)
                if weight > best_conf:
                    best_conf = weight
                    best_intent = intent_name
                break

    # Off-field sports news/auctions/schedules/transfers/past results should route to news_politics, not live match scoreboards
    if best_intent == 'sports' and re.search(
        r'\b(?:news|headlines|auction|retention|trade|transfer|schedule|squad|updates?|rumours?|injury|coach|captain|selector|who\s+won\s+yesterday|yesterday\'?s?\s+match)\b',
        probe,
        re.I,
    ) and not re.search(r'\b(?:live\s+score|scorecard|\bvs\.?\b)\b', probe, re.I):
        best_intent = 'news_politics'
        best_conf = 0.92
        matched_signals.append('sports_news_override')

    # Contextual follow-up inheritance before triggering slow external AI disambiguation
    prior_topic = _extract_prior_context_topic(history)
    if best_intent in ('general_web', 'freshness_signals') and prior_topic and FOLLOWUP_HINT_RE.search(raw_text):
        for intent_name, weight, patterns in INTENT_CLUSTERS:
            if any(pat.search(prior_topic) for pat in patterns):
                best_intent = intent_name
                best_conf = round(max(0.86, weight - 0.05), 2)
                matched_signals.append(f'followup:{intent_name}')
                corrected_text = f'{raw_text} ({prior_topic[:80]})' if best_intent in ('weather', 'local_places', 'news_politics') else corrected_text
                probe = f'{raw_text} {corrected_text}'
                break

    # Skip slow external AI rewriter whenever deterministic intent is already high-confidence & clean
    # (saves ~700-1300ms per query!). Reserve AI rewriter for short/ambiguous/vague queries.
    obvious_static = best_conf < 0.86 and any(p.search(raw_text) for p in STATIC_SKIP_RE)
    word_count = len(raw_text.split())
    needs_ai_disambiguation = (best_conf < 0.85) or (word_count <= 2 and best_intent not in ('weather', 'date_time', 'news_politics'))
    ai_plan = None
    if (
        use_ai_rewriter
        and needs_ai_disambiguation
        and (cfg['enable_query_rewriting'] or cfg['enable_semantic_routing'])
        and not urls
        and not obvious_static
        and not (has_documents and best_conf < 0.80)
    ):
        ai_plan = rewrite_and_route_with_ai(
            raw_text,
            history=history,
            user_timezone=user_timezone,
            has_documents=has_documents,
        )

    if ai_plan and ai_plan.get('clarification_needed') and mode != 'always':
        return {
            'should_search': False,
            'search_mode': mode,
            'intent': 'clarification_needed',
            'confidence': 0.6,
            'original_query': raw_text,
            'corrected_query': ai_plan.get('corrected_query') or corrected_text,
            'entities': ai_plan.get('entities') or det_entities,
            'clarification_needed': True,
            'clarification_question': ai_plan.get('clarification_question') or 'Could you clarify which event or topic you mean?',
            'urls': urls,
            'queries': [],
            'rewriter_provider': ai_plan.get('rewriter_provider', 'ai'),
            'reason': 'AI semantic analyzer requested clarification for ambiguous query.',
        }

    eff_corrected = (ai_plan or {}).get('corrected_query') or corrected_text
    eff_entities = (ai_plan or {}).get('entities') or det_entities
    rewriter_used = (ai_plan or {}).get('rewriter_provider', 'deterministic')
    max_par = cfg['parallel_queries']

    # Merge deterministic signals with Gemini semantic determination (no fixed-category lock-in)
    if ai_plan and cfg['enable_semantic_routing']:
        ai_int = ai_plan['intent']
        ai_needs = bool(ai_plan.get('needs_search'))
        if ai_needs and ai_int != 'static_offline':
            if best_intent == 'news_politics' and best_conf >= 0.90 and ai_int in ('tech_software', 'general_web'):
                pass
            elif best_conf < 0.90 or ai_int != 'general_web':
                best_intent = ai_int
                best_conf = max(best_conf, 0.90)
            else:
                best_conf = max(best_conf, 0.90)
        elif ai_int == 'static_offline' and not ai_needs and best_conf < 0.85 and mode != 'always':
            return {
                'should_search': False,
                'search_mode': 'auto',
                'intent': 'static_offline',
                'confidence': 0.15,
                'original_query': raw_text,
                'corrected_query': eff_corrected,
                'entities': eff_entities,
                'clarification_needed': False,
                'clarification_question': '',
                'urls': [],
                'queries': [],
                'rewriter_provider': rewriter_used,
                'reason': 'Semantic classifier determined offline task requires no web search.',
            }

    def _merge_queries(det_qs: list[str], ai_qs: list[str]) -> list[str]:
        combined = []
        seen = set()
        for q in list(ai_qs or []) + list(det_qs or []):
            s = ' '.join(str(q or '').split()).strip()
            if s and s.lower() not in seen:
                seen.add(s.lower())
                combined.append(s)
            if len(combined) >= max_par:
                break
        return combined

    if mode == 'always':
        det_qs = _build_optimized_queries(eff_corrected, best_intent, urls, history)
        queries = _merge_queries(det_qs, (ai_plan or {}).get('search_queries') or [])
        from .news import detect_news_category_and_freshness
        news_cat, fresh_win = detect_news_category_and_freshness(eff_corrected or raw_text)
        return {
            'should_search': bool(queries or urls),
            'search_mode': 'always',
            'intent': best_intent,
            'confidence': max(best_conf, 0.95),
            'original_query': raw_text,
            'corrected_query': eff_corrected,
            'entities': eff_entities,
            'news_category': news_cat,
            'freshness_window': fresh_win,
            'clarification_needed': False,
            'clarification_question': '',
            'urls': urls,
            'queries': queries,
            'rewriter_provider': rewriter_used,
            'reason': 'Always Search mode is active.',
        }

    if urls:
        queries = _build_optimized_queries(eff_corrected, 'url_analysis', urls, history)[:max_par]
        return {
            'should_search': True,
            'search_mode': 'auto',
            'intent': 'url_analysis',
            'confidence': 1.0,
            'original_query': raw_text,
            'corrected_query': eff_corrected,
            'entities': eff_entities,
            'clarification_needed': False,
            'clarification_question': '',
            'urls': urls,
            'queries': queries,
            'rewriter_provider': 'url_extractor',
            'reason': 'Public URL detected for live webpage analysis.',
        }

    if obvious_static and not (ai_plan and ai_plan.get('needs_search')):
        return {
            'should_search': False,
            'search_mode': 'auto',
            'intent': 'static_offline',
            'confidence': 0.1,
            'original_query': raw_text,
            'corrected_query': eff_corrected,
            'entities': eff_entities,
            'clarification_needed': False,
            'clarification_question': '',
            'urls': [],
            'queries': [],
            'rewriter_provider': rewriter_used,
            'reason': 'Offline reasoning/coding/creative task requires no web lookup.',
        }

    if has_documents and best_conf < 0.85:
        return {
            'should_search': False,
            'search_mode': 'auto',
            'intent': 'document_grounded',
            'confidence': 0.2,
            'original_query': raw_text,
            'corrected_query': eff_corrected,
            'entities': eff_entities,
            'clarification_needed': False,
            'clarification_question': '',
            'urls': [],
            'queries': [],
            'rewriter_provider': rewriter_used,
            'reason': 'Question targets uploaded documents.',
        }

    if best_conf == 0.0 and re.search(
        r'\b(?:who\s+is\s+(?:the\s+)?(?:ceo|founder|owner|winner|coach|captain|author|director)\s+of|latest\s+\w+|top\s+\d+\s+\w+\s+in\s+202\d|does\s+\w+\s+support|is\s+\w+\s+still\s+(?:open|free|available|alive|running))\b',
        probe,
        re.I,
    ):
        best_intent = 'general_web'
        best_conf = 0.78

    should_search = best_conf >= 0.75 or bool(ai_plan and ai_plan.get('needs_search'))
    if should_search:
        det_qs = _build_optimized_queries(eff_corrected, best_intent, urls, history)
        queries = _merge_queries(det_qs, (ai_plan or {}).get('search_queries') or [])
    else:
        queries = []

    from .news import detect_news_category_and_freshness
    news_cat, fresh_win = detect_news_category_and_freshness(eff_corrected or raw_text)

    return {
        'should_search': should_search,
        'search_mode': 'auto',
        'intent': best_intent if should_search else 'static_offline',
        'confidence': best_conf,
        'original_query': raw_text,
        'corrected_query': eff_corrected,
        'entities': eff_entities,
        'news_category': news_cat,
        'freshness_window': fresh_win,
        'clarification_needed': False,
        'clarification_question': '',
        'urls': urls,
        'queries': queries,
        'rewriter_provider': rewriter_used,
        'reason': (
            f"Semantic intent '{best_intent}' detected ({', '.join(matched_signals[:3]) or rewriter_used})."
            if should_search
            else 'General knowledge / static reasoning task.'
        ),
    }
