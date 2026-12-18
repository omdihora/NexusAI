import asyncio
import datetime
import email.utils
import hashlib
import html
import re
from typing import Any
from urllib.parse import parse_qs, quote_plus, urlparse

import httpx

from .config import get_search_config, is_circuit_open, record_provider_outcome
from .providers import (
    _canonical_url,
    _credibility_score,
    _domain_of,
    deduplicated_cached_search,
    fetch_and_extract_pages,
    search_ddgs,
    search_gemini_google_grounding,
)
from .rewriter import deterministic_spell_and_expand
from .security import sanitize_untrusted_web_text, scrub_sensitive_from_query, validate_public_url
from .validator import extract_source_age_days

NEWS_CATEGORIES = [
    'All News',
    'India',
    'World',
    'Technology',
    'Business',
    'Sports',
    'Entertainment',
    'Science',
]

FRESHNESS_MAX_AGE_DAYS = {
    '1h': 0.085,   # ~2h tolerance for RSS/TZ skew
    '24h': 1.6,    # today / past 24h + UTC/IST boundary tolerance
    '7d': 7.5,
    '30d': 31.0,
}

_GNEWS_TOPIC_URLS = {
    'All News': 'https://news.google.com/rss?hl=en-IN&gl=IN&ceid=IN:en',
    'India': 'https://news.google.com/rss/headlines/section/topic/NATION.en_in?hl=en-IN&gl=IN&ceid=IN:en',
    'World': 'https://news.google.com/rss/headlines/section/topic/WORLD?hl=en-US&gl=US&ceid=US:en',
    'Technology': 'https://news.google.com/rss/headlines/section/topic/TECHNOLOGY?hl=en-IN&gl=IN&ceid=IN:en',
    'Business': 'https://news.google.com/rss/headlines/section/topic/BUSINESS?hl=en-IN&gl=IN&ceid=IN:en',
    'Sports': 'https://news.google.com/rss/headlines/section/topic/SPORTS?hl=en-IN&gl=IN&ceid=IN:en',
    'Entertainment': 'https://news.google.com/rss/headlines/section/topic/ENTERTAINMENT?hl=en-IN&gl=IN&ceid=IN:en',
    'Science': 'https://news.google.com/rss/headlines/section/topic/SCIENCE?hl=en-IN&gl=IN&ceid=IN:en',
}

_HUB_TITLE_RE = re.compile(
    r'\b(?:watch\s+live(?:\s+news)?|live\s+tv|free\s+live\s+streaming|latest\s+news,\s+india\s+news,\s+breaking\s+news|school\s+assembly\s+(?:news\s+)?headlines|'
    r'top\s+news\s+audio\s+briefing|global\s+news\s+podcast|audio\s+briefing|news\s+podcast|daily\s+podcast|radio\s+bulletin|hub\s+news\b|'
    r'latest\s+news\s+bulletin|astrological\s+prediction|horoscope|panchang|news\s+by\s+.+?\s+on\s+tradingview)\b|'
    r'^(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)\s+\d{1,2}\s+[A-Za-z]+\s+\d{4}$',
    re.I,
)
_GENERIC_NEWS_QUERY_RE = re.compile(
    r'^(?:today\'?s?|latest|breaking|top|current|recent|live|all|world|global|india|international|local|daily)?\s*'
    r'(?:news|headlines|updates|bulletins|samachar|khabar|खबर|समाचार|સમાચાર)(?:\s+(?:today|now|live|highlights|updates))?$',
    re.I,
)
_BAD_THUMB_HOSTS = ('gstatic.com', 'googleusercontent.com/s', 'news.google.com', 'favicon')

_CAT_PATTERNS: list[tuple[str, re.Pattern]] = [
    ('Technology', re.compile(r'\b(?:tech(?:nology)?|ai|artificial\s+intelligence|software|apple|google|microsoft|nvidia|openai|meta|semiconductor|cybersecurity|startup|gadget|smartphone|5g|cloud|robot(?:ics)?)\b', re.I)),
    ('Business', re.compile(r'\b(?:business|stock\s*market|sensex|nifty|nse|bse|nasdaq|dow\s+jones|share\s+price|market(?:s)?|economy|inflation|rbi|fed|gdp|ipo|earnings|crypto(?:currency)?|bitcoin|finance|trade\s+deal|tariff)\b', re.I)),
    ('Sports', re.compile(r'\b(?:sport(?:s)?|cricket|ipl|bcci|icc|football|soccer|premier\s+league|champions\s+league|fifa|nba|f1|formula\s*1|tennis|wimbledon|badminton|hockey|olympics|match|tournament)\b', re.I)),
    ('Entertainment', re.compile(r'\b(?:entertainment|bollywood|hollywood|movie(?:s)?|film(?:s)?|cinema|box\s+office|ott|netflix|music|album|concert|celebrity|actor|actress|tv\s+show)\b', re.I)),
    ('Science', re.compile(r'\b(?:science|scientific|space|isro|nasa|spacex|astronomy|physics|biology|climate\s+change|discovery|quantum|vaccine|medical\s+study)\b', re.I)),
    ('World', re.compile(r'\b(?:world|international|global|geopolitics|united\s+nations|nato|europe(?:an)?|middle\s+east|ukraine|russia|china|usa|us\s+news|uk\s+news|foreign\s+policy|treaty|ceasefire)\b', re.I)),
    ('India', re.compile(r'\b(?:india|indian|ahmedabad|gujarat|mumbai|delhi|bengaluru|bangalore|chennai|kolkata|hyderabad|pune|jaipur|parliament|lok\s+sabha|rajya\s+sabha|modi|bjp|congress|supreme\s+court|rupee|pib|समाचार|તાજા\s+સમાચાર|अहमदाबाद|અમદાવાદ)\b', re.I)),
]


def detect_news_category_and_freshness(query: str, explicit_category: str = '', explicit_freshness: str = '') -> tuple[str, str]:
    q = ' '.join(str(query or '').split()).strip()
    category = explicit_category if explicit_category in NEWS_CATEGORIES else ''
    if not category:
        for cat_name, pat in _CAT_PATTERNS:
            if pat.search(q):
                category = cat_name
                break
        if not category:
            category = 'All News'

    fresh = explicit_freshness if explicit_freshness in FRESHNESS_MAX_AGE_DAYS else ''
    if not fresh:
        if re.search(r'\b(?:past\s+(?:1\s+)?hour|last\s+(?:1\s+)?hour|this\s+hour|past\s+60\s+min|within\s+an?\s+hour)\b', q, re.I):
            fresh = '1h'
        elif re.search(r'\b(?:past\s+7\s+days|last\s+7\s+days|past\s+week|last\s+week|this\s+week|weekly)\b', q, re.I):
            fresh = '7d'
        elif re.search(r'\b(?:past\s+30\s+days|this\s+month|past\s+month)\b', q, re.I):
            fresh = '30d'
        else:
            fresh = '24h'
    return category, fresh


def infer_article_category(headline: str, summary: str = '', fallback: str = 'All News') -> str:
    blob = f'{headline} {summary}'
    for cat_name, pat in _CAT_PATTERNS:
        if pat.search(blob):
            return cat_name
    return fallback if fallback in NEWS_CATEGORIES else 'All News'


def _strip_html(raw: str) -> str:
    txt = html.unescape(str(raw or ''))
    txt = re.sub(r'<script[\s\S]*?</script>', ' ', txt, flags=re.I)
    txt = re.sub(r'<style[\s\S]*?</style>', ' ', txt, flags=re.I)
    txt = re.sub(r'<[^>]+>', ' ', txt)
    return ' '.join(txt.split()).strip()


def _extract_entry_image(entry: Any) -> str | None:
    candidates: list[str] = []
    for key in ('media_content', 'media_thumbnail', 'enclosures'):
        items = entry.get(key) or []
        if isinstance(items, list):
            for it in items:
                if isinstance(it, dict) and (it.get('url') or it.get('href')):
                    candidates.append(str(it.get('url') or it.get('href')))
    desc_html = str(entry.get('summary') or entry.get('description') or '')
    for m in re.finditer(r'<img[^>]+src=["\']([^"\']+)["\']', desc_html, re.I):
        candidates.append(m.group(1))
    for raw_u in candidates:
        low = raw_u.lower()
        if any(b in low for b in _BAD_THUMB_HOSTS):
            continue
        ok, clean_u, _ = validate_public_url(raw_u)
        if ok:
            return clean_u
    return None


def _parse_rss_published(entry: Any) -> str:
    raw = str(entry.get('published') or entry.get('updated') or '').strip()
    if raw:
        try:
            dt = email.utils.parsedate_to_datetime(raw)
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=datetime.timezone.utc)
            return dt.astimezone(datetime.timezone.utc).isoformat()
        except Exception:
            pass
    st = entry.get('published_parsed') or entry.get('updated_parsed')
    if st:
        try:
            dt = datetime.datetime(st[0], st[1], st[2], st[3], st[4], st[5], tzinfo=datetime.timezone.utc)
            return dt.isoformat()
        except Exception:
            pass
    return raw[:64]


def _format_age_label(age_days: float | None, published_at: str) -> str:
    if age_days is None:
        return published_at[:16] if published_at else 'Recent'
    if age_days < (1.0 / 24.0):
        mins = max(1, int(round(age_days * 1440)))
        return f'{mins}m ago'
    if age_days < 1.0:
        hrs = max(1, int(round(age_days * 24)))
        return f'{hrs}h ago'
    days = int(round(age_days))
    return f'{days}d ago' if days >= 1 else 'Today'


def _clean_rss_title_and_publisher(raw_title: str, source_obj: Any) -> tuple[str, str]:
    title = html.unescape(str(raw_title or '')).strip()
    publisher = ''
    if isinstance(source_obj, dict):
        publisher = html.unescape(str(source_obj.get('title') or '')).strip()
    if ' - ' in title:
        left, right = title.rsplit(' - ', 1)
        if right and (not publisher or right.strip().lower() == publisher.lower() or len(right.strip()) <= 45):
            if not publisher:
                publisher = right.strip()
            if len(left.strip()) >= 12:
                title = left.strip()
    return title[:220], publisher[:90]


_DIRECT_PUBLISHER_FEEDS = {
    'All News': [
        ('https://feeds.feedburner.com/ndtvnews-top-stories', 'ndtv_top'),
        ('https://timesofindia.indiatimes.com/rssfeedstopstories.cms', 'toi_top'),
        ('https://feeds.bbci.co.uk/news/world/rss.xml', 'bbc_world'),
    ],
    'India': [
        ('https://indianexpress.com/section/india/feed/', 'ie_india'),
        ('https://feeds.feedburner.com/ndtvnews-top-stories', 'ndtv_top'),
        ('https://timesofindia.indiatimes.com/rssfeeds/-2128936835.cms', 'toi_india'),
    ],
    'World': [
        ('https://feeds.bbci.co.uk/news/world/rss.xml', 'bbc_world'),
    ],
    'Technology': [
        ('https://feeds.bbci.co.uk/news/technology/rss.xml', 'bbc_tech'),
        ('https://www.thehindu.com/sci-tech/technology/feeder/default.rss', 'thehindu_tech'),
    ],
    'Business': [
        ('https://feeds.bbci.co.uk/news/business/rss.xml', 'bbc_business'),
        ('https://www.thehindu.com/business/feeder/default.rss', 'thehindu_business'),
    ],
    'Sports': [
        ('https://feeds.bbci.co.uk/sport/rss.xml', 'bbc_sport'),
        ('https://www.thehindu.com/sport/feeder/default.rss', 'thehindu_sport'),
    ],
    'Science': [
        ('https://feeds.bbci.co.uk/news/science_and_environment/rss.xml', 'bbc_science'),
    ],
    'Entertainment': [
        ('https://feeds.bbci.co.uk/news/entertainment_and_arts/rss.xml', 'bbc_ent'),
    ],
}

_CITY_FEEDS = {
    'ahmedabad': ('https://timesofindia.indiatimes.com/rssfeeds/-2128821153.cms', 'toi_ahmedabad'),
}


def _build_rss_feed_urls(queries: list[str], category: str, freshness: str) -> list[tuple[str, str]]:
    when_tok = {'1h': 'when:1h', '24h': 'when:1d', '7d': 'when:7d', '30d': 'when:30d'}.get(freshness, 'when:1d')
    urls: list[tuple[str, str]] = []
    q_primary = ' '.join(str(queries[0] if queries else '').split()).strip()
    q_norm_generic = re.sub(r'\b20\d{2}\b|\b\d{1,2}\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\b', '', q_primary, flags=re.I)
    q_norm_generic = ' '.join(q_norm_generic.split()).strip()

    is_generic = (not q_norm_generic) or bool(_GENERIC_NEWS_QUERY_RE.match(q_norm_generic))
    if category == 'World':
        hl, gl, ceid = 'en-US', 'US', 'US:en'
    else:
        hl, gl, ceid = 'en-IN', 'IN', 'IN:en'

    low_all = ' '.join(str(x or '') for x in (queries or [])).lower()
    for city_kw, city_spec in _CITY_FEEDS.items():
        if city_kw in low_all:
            urls.append(city_spec)

    if is_generic:
        for direct_u, direct_tag in _DIRECT_PUBLISHER_FEEDS.get(category, [])[:3]:
            urls.append((direct_u, direct_tag))
        topic_url = _GNEWS_TOPIC_URLS.get(category)
        if topic_url:
            urls.append((topic_url, f'rss_topic_{category.lower()}'))

    seen_q = set()
    for q in (queries or [])[:2]:
        cleaned = scrub_sensitive_from_query(re.sub(r'\b(?:today\'?s?|latest|breaking)\b', '', q, flags=re.I)).strip()
        target_q = cleaned or q
        if not target_q or target_q.lower() in seen_q:
            continue
        seen_q.add(target_q.lower())
        encoded = quote_plus(f'{target_q} {when_tok}')
        urls.append((f'https://news.google.com/rss/search?q={encoded}&hl={hl}&gl={gl}&ceid={ceid}', 'rss_search'))
        urls.append((f'https://www.bing.com/news/search?q={quote_plus(target_q)}&format=rss', 'bing_news_rss'))
    if not seen_q and category == 'All News':
        urls.append(('https://feeds.feedburner.com/ndtvnews-top-stories', 'ndtv_top'))
    return urls[:7]


async def _fetch_feeds_async(feed_specs: list[tuple[str, str]], timeout_s: float) -> list[tuple[str, str, str]]:
    headers = {
        'User-Agent': 'Mozilla/5.0 (compatible; NexusAI-NewsBot/2.0; +https://nexusai.app)',
        'Accept': 'application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
    }
    out: list[tuple[str, str, str]] = []
    timeout = httpx.Timeout(timeout_s, connect=min(4.5, timeout_s))
    async with httpx.AsyncClient(timeout=timeout, follow_redirects=True, headers=headers) as client:
        async def _one(url: str, tag: str):
            try:
                async with client.stream('GET', url) as resp:
                    if resp.status_code != 200:
                        return url, tag, ''
                    chunks = []
                    total = 0
                    async for piece in resp.aiter_bytes(16384):
                        chunks.append(piece)
                        total += len(piece)
                        if total >= 512_000:
                            break
                    return url, tag, b''.join(chunks).decode('utf-8', errors='replace')
            except Exception:
                return url, tag, ''

        res = await asyncio.gather(*[_one(u, t) for u, t in feed_specs], return_exceptions=False)
        for item in res:
            if item[2]:
                out.append(item)
    return out


def fetch_google_news_rss(
    queries: list[str],
    category: str = 'All News',
    freshness: str = '24h',
    timeout_s: float = 8.0,
    max_items: int = 16,
) -> list[dict[str, Any]]:
    if is_circuit_open('feedparser_rss'):
        return []
    import feedparser

    feed_specs = _build_rss_feed_urls(queries, category, freshness)
    if not feed_specs:
        return []

    t_now = datetime.datetime.now(datetime.timezone.utc).isoformat()
    try:
        raw_feeds = asyncio.run(_fetch_feeds_async(feed_specs, timeout_s=min(8.5, timeout_s)))
    except RuntimeError:
        loop = asyncio.new_event_loop()
        try:
            raw_feeds = loop.run_until_complete(_fetch_feeds_async(feed_specs, timeout_s=min(8.5, timeout_s)))
        finally:
            loop.close()
    except Exception as exc:
        record_provider_outcome('feedparser_rss', False, str(exc))
        return []

    if not raw_feeds:
        record_provider_outcome('feedparser_rss', False, 'Empty RSS response')
        return []

    articles: list[dict[str, Any]] = []
    for feed_url, tag, xml_text in raw_feeds:
        parsed = feedparser.parse(xml_text)
        for entry in (parsed.entries or [])[:24]:
            link = str(entry.get('link') or '').strip()
            if 'bing.com/news/apiclick' in link:
                qs_map = parse_qs(urlparse(link).query)
                if qs_map.get('url'):
                    link = qs_map['url'][0]
            ok_u, clean_u, _ = validate_public_url(link)
            if not ok_u:
                continue

            raw_title = str(entry.get('title') or '').strip()
            if not raw_title or _HUB_TITLE_RE.search(raw_title):
                continue

            source_obj = entry.get('source')
            headline, publisher = _clean_rss_title_and_publisher(raw_title, source_obj)
            if not publisher and entry.get('news_source'):
                publisher = html.unescape(str(entry.get('news_source') or '')).strip()[:90]
            source_href = str(source_obj.get('href') or '').strip() if isinstance(source_obj, dict) else ''
            dom = _domain_of(source_href) if source_href else _domain_of(clean_u)
            if not publisher:
                publisher = dom

            cred_label, cred_score = _credibility_score(dom)
            pub_iso = _parse_rss_published(entry)
            raw_summary = _strip_html(entry.get('summary') or entry.get('description') or '')
            if raw_summary and headline.lower() in raw_summary.lower() and len(raw_summary) <= len(headline) + len(publisher) + 12:
                raw_summary = ''
            clean_summary = sanitize_untrusted_web_text(raw_summary, max_chars=420)
            thumb = _extract_entry_image(entry)
            if not thumb and entry.get('news_image'):
                ok_im, clean_im, _ = validate_public_url(str(entry.get('news_image')))
                if ok_im:
                    thumb = clean_im

            articles.append({
                'title': headline,
                'headline': headline,
                'publisher': publisher or dom,
                'url': clean_u,
                'canonical_url': _canonical_url(clean_u),
                'domain': dom,
                'snippet': clean_summary,
                'published_at': pub_iso,
                'retrieved_at': t_now,
                'thumbnail_url': thumb,
                'provider': 'feedparser_rss',
                'feed_tag': tag,
                'credibility': cred_label,
                'credibility_score': min(1.0, cred_score + (0.08 if dom != 'news.google.com' else 0.0)),
                'category': category if category != 'All News' else infer_article_category(headline, clean_summary, 'All News'),
                'query': queries[0] if queries else category,
            })
            if len(articles) >= max_items * 2:
                break

    record_provider_outcome('feedparser_rss', bool(articles), '' if articles else 'No valid RSS entries parsed')
    return articles


def _title_tokens(title: str) -> set[str]:
    stop = {'the', 'a', 'an', 'and', 'or', 'to', 'of', 'in', 'on', 'for', 'with', 'as', 'at', 'by', 'from', 'is', 'are', 'news', 'latest'}
    return {t for t in re.findall(r'[a-z0-9\u0900-\u0d7f]+', (title or '').lower()) if len(t) >= 3 and t not in stop}


def deduplicate_and_filter_news(
    sources: list[dict[str, Any]],
    *,
    query: str = '',
    category: str = 'All News',
    freshness: str = '24h',
    max_articles: int = 12,
) -> tuple[list[dict[str, Any]], int]:
    now_utc = datetime.datetime.now(datetime.timezone.utc)
    max_age = FRESHNESS_MAX_AGE_DAYS.get(freshness, 1.6)
    specific_query = bool(query and not _GENERIC_NEWS_QUERY_RE.match(query.strip()))
    q_tokens = _title_tokens(re.sub(r'\b(?:today|breaking|latest|update|updates|recent|past|hour|hours|days|week)\b', '', query, flags=re.I)) if specific_query else set()

    accepted: list[dict[str, Any]] = []
    rejected_outdated = 0

    for src in sources:
        headline = str(src.get('headline') or src.get('title') or '').strip()
        url = str(src.get('url') or '').strip()
        if not headline or not url or _HUB_TITLE_RE.search(headline):
            continue

        age_days, date_label = extract_source_age_days(src, now_utc)
        if age_days is not None:
            if age_days > max_age:
                rejected_outdated += 1
                continue
        elif freshness == '1h':
            # Strict 1h filter requires verifiable timestamp unless nothing else exists
            rejected_outdated += 1
            continue

        snippet = str(src.get('snippet') or src.get('extracted_text') or '').strip()
        blob_low = f'{headline} {snippet}'.lower()

        if q_tokens and src.get('provider') != 'google_grounding':
            matched = sum(1 for t in q_tokens if t in blob_low)
            if matched == 0 and len(q_tokens) >= 1:
                continue

        fresh_status = (
            'live_breaking'
            if (age_days is not None and age_days <= 0.25)
            else ('live_recent' if (age_days is not None and age_days <= 1.5) else (f'dated ({date_label})' if age_days is not None else 'recent'))
        )
        age_bonus = 0.45 if (age_days is not None and age_days <= 0.25) else (0.30 if (age_days is not None and age_days <= 1.0) else (0.12 if (age_days is not None and age_days <= 3.0) else -0.05))
        provider_bonus = 0.16 if src.get('provider') == 'ddgs_news' else (0.14 if src.get('provider') == 'feedparser_rss' else (0.10 if src.get('provider') == 'google_grounding' else 0.0))
        thumb_bonus = 0.06 if src.get('thumbnail_url') else 0.0
        sum_bonus = 0.08 if len(snippet) >= 40 else 0.0
        score = (float(src.get('credibility_score', 0.6)) * 0.35) + age_bonus + provider_bonus + thumb_bonus + sum_bonus

        art_cat = src.get('category') or infer_article_category(headline, snippet, category)
        if category != 'All News' and art_cat == 'All News':
            art_cat = category

        accepted.append({
            **src,
            'headline': headline,
            'title': headline,
            'publisher': str(src.get('publisher') or src.get('domain') or 'News').strip(),
            'snippet': sanitize_untrusted_web_text(snippet, max_chars=340) if snippet else '',
            'estimated_age_days': age_days,
            'published_at': src.get('published_at') or date_label,
            'age_label': _format_age_label(age_days, str(src.get('published_at') or date_label)),
            'freshness_status': fresh_status,
            'is_fresh': age_days is None or age_days <= 1.5,
            'category': art_cat,
            'relevance_score': round(score, 3),
        })

    # Rank by score then recency
    accepted.sort(key=lambda x: (x.get('relevance_score', 0.0), -(x.get('estimated_age_days') if x.get('estimated_age_days') is not None else 9.0)), reverse=True)

    # Deduplicate canonical URL + fuzzy headline similarity
    final: list[dict[str, Any]] = []
    seen_urls: set[str] = set()
    seen_token_sets: list[set[str]] = []

    for item in accepted:
        canon = item.get('canonical_url') or _canonical_url(item['url'])
        if canon in seen_urls:
            continue
        toks = _title_tokens(item['headline'])
        is_dup = False
        if len(toks) >= 3:
            for prev in seen_token_sets:
                union = len(toks | prev)
                if union and (len(toks & prev) / union) >= 0.68:
                    is_dup = True
                    break
        if is_dup:
            continue
        seen_urls.add(canon)
        if toks:
            seen_token_sets.append(toks)
        item['index'] = len(final) + 1
        final.append(item)
        if len(final) >= max_articles:
            break

    return final, rejected_outdated


def format_news_card_payload(
    articles: list[dict[str, Any]],
    *,
    query: str,
    category: str,
    freshness: str,
    providers_used: list[str],
    rejected_outdated_count: int = 0,
    cache_hit: bool = False,
    notice: str = '',
) -> dict[str, Any]:
    now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat()
    card_articles = [
        {
            'index': i,
            'headline': a.get('headline') or a.get('title') or '',
            'publisher': a.get('publisher') or a.get('domain') or '',
            'domain': a.get('domain') or '',
            'published_at': a.get('published_at') or '',
            'age_label': a.get('age_label') or _format_age_label(a.get('estimated_age_days'), a.get('published_at', '')),
            'freshness_status': a.get('freshness_status') or 'recent',
            'thumbnail_url': a.get('thumbnail_url') or None,
            'summary': (a.get('snippet') or a.get('extracted_text') or '')[:320],
            'url': a.get('url') or '',
            'category': a.get('category') or category,
            'credibility': a.get('credibility') or 'standard',
            'provider': a.get('provider') or '',
        }
        for i, a in enumerate(articles[:12], start=1)
        if a.get('url') and (a.get('headline') or a.get('title'))
    ]
    cat_label = 'Live Breaking & Current News' if category == 'All News' else f'Live {category} News'
    return {
        'type': 'news',
        'title': cat_label,
        'query': query,
        'category': category,
        'freshness': freshness,
        'categories': NEWS_CATEGORIES,
        'last_updated': now_iso,
        'providers_used': providers_used,
        'rejected_outdated_count': int(rejected_outdated_count),
        'cache_hit': bool(cache_hit),
        'notice': notice,
        'articles': card_articles,
    }


def fetch_live_news_endpoint_bundle(
    *,
    query: str = '',
    category: str = 'All News',
    freshness: str = '24h',
    force_refresh: bool = False,
    user=None,
) -> dict[str, Any]:
    """
    Standalone live news retrieval used by /api/v1/news/live/ for category tabs,
    freshness filters, manual refresh, and optional auto-refresh.
    """
    cfg = get_search_config()
    det_cat, det_fresh = detect_news_category_and_freshness(
        query,
        explicit_category=category,
        explicit_freshness=freshness,
    )
    corrected, _, _ = deterministic_spell_and_expand(query or f'{det_cat} news')
    eff_query = corrected or (f'{det_cat} breaking news' if det_cat != 'All News' else 'India world breaking news')
    ttl = min(60, cfg['cache_ttl_seconds']) if det_fresh in ('1h', '24h') else cfg['cache_ttl_seconds']
    cache_key = 'nexus:livenews:v1:' + hashlib.sha256(f'{eff_query.lower()}|{det_cat}|{det_fresh}'.encode('utf-8')).hexdigest()[:24]

    def _compute() -> dict[str, Any]:
        raw: list[dict[str, Any]] = []
        providers_used: list[str] = []

        rss_rows = fetch_google_news_rss([eff_query], category=det_cat, freshness=det_fresh, timeout_s=min(8.0, float(cfg['timeout_seconds'])))
        if rss_rows:
            providers_used.append('feedparser_rss')
            raw.extend(rss_rows)

        if cfg['enable_ddgs']:
            tl = {'1h': 'd', '24h': 'd', '7d': 'w', '30d': 'm'}.get(det_fresh, 'd')
            ddgs_q = eff_query if _GENERIC_NEWS_QUERY_RE.match(eff_query) is None else f'{det_cat} breaking news'
            d_rows = search_ddgs([ddgs_q], max_results=10, include_news=True, timelimit=tl, news_only=True)
            if d_rows:
                providers_used.append('ddgs_news')
                raw.extend(d_rows)

        if cfg['enable_google_grounding'] and len(raw) < 4:
            gg = search_gemini_google_grounding(eff_query, timeout_s=min(10.0, float(cfg['timeout_seconds'])))
            if gg and gg.get('sources'):
                providers_used.append('google_grounding')
                raw.extend(gg['sources'])

        ranked, rejected_cnt = deduplicate_and_filter_news(
            raw,
            query=eff_query,
            category=det_cat,
            freshness=det_fresh,
            max_articles=12,
        )

        # Bounded retry broadening 1h -> 24h ONLY if past hour returned 0 verified articles
        notice = ''
        used_freshness = det_fresh
        if not ranked and det_fresh == '1h':
            ranked_fb, rej_fb = deduplicate_and_filter_news(
                raw,
                query=eff_query,
                category=det_cat,
                freshness='24h',
                max_articles=8,
            )
            if ranked_fb:
                ranked = ranked_fb
                rejected_cnt += rej_fb
                used_freshness = '24h'
                notice = 'No verified updates published within the past hour; showing verified coverage from the last 24 hours.'

        # Enrich up to 3 accessible non-Google-News URLs with Trafilatura + og:image thumbnails
        enrich_urls = [
            a['url'] for a in ranked
            if 'news.google.com' not in a.get('domain', '')
            and 'vertexaisearch.cloud.google.com' not in a.get('domain', '')
            and (not a.get('thumbnail_url') or len(a.get('snippet', '')) < 80)
        ][:3]
        if enrich_urls:
            page_map = fetch_and_extract_pages(enrich_urls, timeout_s=6.5)
            for a in ranked:
                ex = page_map.get(a['url'])
                if not ex:
                    continue
                if not a.get('thumbnail_url') and ex.get('thumbnail_url'):
                    a['thumbnail_url'] = ex['thumbnail_url']
                if ex.get('extracted_text') and len(a.get('snippet', '')) < 90:
                    a['snippet'] = ex['extracted_text'][:320]

        if not ranked and not notice:
            notice = 'No verified current articles matched this filter right now. Try Refresh or broaden the freshness window.'

        card = format_news_card_payload(
            ranked,
            query=eff_query,
            category=det_cat,
            freshness=used_freshness,
            providers_used=providers_used,
            rejected_outdated_count=rejected_cnt,
            cache_hit=False,
            notice=notice,
        )
        return {'card': card}

    if force_refresh:
        res = _compute()
    else:
        res = deduplicated_cached_search(cache_key, ttl, _compute)
    card = dict(res.get('card') or {})
    card['cache_hit'] = bool(res.get('cache_hit', False))
    return card
