import asyncio
import datetime
import email.utils
import hashlib
import os
import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor, wait as futures_wait
from typing import Any
from urllib.parse import parse_qs, quote_plus, urlparse, urlunparse

import feedparser
import httpx
from django.core.cache import cache

from .config import get_search_config, is_circuit_open, record_provider_outcome
from .security import safe_async_fetch, sanitize_untrusted_web_text, validate_public_url

HIGH_CREDIBILITY_DOMAINS = (
    '.gov', '.edu', '.ac.uk', '.ac.in', 'who.int', 'un.org', 'reuters.com', 'apnews.com',
    'bbc.com', 'bbc.co.uk', 'espncricinfo.com', 'cricinfo.com', 'cricbuzz.com', 'bcci.tv', 'espn.com',
    'icc-cricket.com', 'fifa.com', 'nba.com', 'formula1.com', 'thesportstak.com',
    'arxiv.org', 'nature.com', 'sciencedirect.com', 'pubmed.ncbi.nlm.nih.gov',
    'python.org', 'docs.djangoproject.com', 'react.dev', 'developer.mozilla.org', 'github.com',
    'pypi.org', 'npmjs.com', 'sec.gov', 'nseindia.com', 'bseindia.com', 'rbi.org.in',
    'imf.org', 'worldbank.org', 'open-meteo.com', 'frankfurter.app', 'frankfurter.dev', 'coingecko.com',
)
MEDIUM_CREDIBILITY_DOMAINS = (
    'wikipedia.org', 'forbes.com', 'bloomberg.com', 'cnbc.com', 'thehindu.com', 'indianexpress.com',
    'ndtv.com', 'hindustantimes.com', 'timesofindia.indiatimes.com', 'outlookindia.com', 'indiatoday.in',
    'indiatvnews.com', 'livemint.com', 'economictimes.indiatimes.com', 'news18.com', 'timesnownews.com',
    'techcrunch.com', 'theverge.com', 'arstechnica.com', 'stackoverflow.com', 'gsmarena.com',
)
DICTIONARY_DOMAINS = (
    'thefreedictionary.com', 'dictionary.com', 'merriam-webster.com', 'vocabulary.com',
    'urbandictionary.com', 'wiktionary.org', 'collinsdictionary.com', 'oxfordlearnersdictionaries.com',
)
STOPWORDS = {
    'want', 'need', 'give', 'show', 'tell', 'find', 'what', 'who', 'when', 'where', 'which', 'why', 'how',
    'the', 'and', 'for', 'with', 'from', 'this', 'that', 'are', 'was', 'were', 'has', 'have', 'had',
    'today', 'now', 'right', 'current', 'currently', 'latest', 'live', 'about', 'into', 'please', 'can', 'you',
}

_MEM_CACHE_LOCK = threading.Lock()
_MEM_CACHE: dict[str, tuple[float, Any]] = {}
_CACHE_STATS_LOCK = threading.Lock()
_CACHE_STATS = {'hits': 0, 'misses': 0}

_INFLIGHT_LOCK = threading.Lock()
_INFLIGHT_EVENTS: dict[str, threading.Event] = {}
_INFLIGHT_RESULTS: dict[str, Any] = {}

_SHARED_EXECUTOR = ThreadPoolExecutor(max_workers=8, thread_name_prefix='nexus-web')


def get_cache_stats() -> dict[str, Any]:
    with _CACHE_STATS_LOCK:
        hits = _CACHE_STATS['hits']
        misses = _CACHE_STATS['misses']
        tot = hits + misses
        return {
            'hits': hits,
            'misses': misses,
            'hit_rate_pct': round((hits / tot) * 100.0, 1) if tot else 0.0,
        }


def _cache_get(key: str):
    now = time.time()
    with _MEM_CACHE_LOCK:
        entry = _MEM_CACHE.get(key)
        if entry and entry[0] > now:
            with _CACHE_STATS_LOCK:
                _CACHE_STATS['hits'] += 1
            return entry[1]
        elif entry:
            _MEM_CACHE.pop(key, None)
    try:
        val = cache.get(key)
        if val is not None:
            with _CACHE_STATS_LOCK:
                _CACHE_STATS['hits'] += 1
            return val
    except Exception:
        pass
    with _CACHE_STATS_LOCK:
        _CACHE_STATS['misses'] += 1
    return None


def _cache_set(key: str, value: Any, ttl_seconds: int):
    exp = time.time() + max(15, ttl_seconds)
    with _MEM_CACHE_LOCK:
        if len(_MEM_CACHE) > 200:
            # Prune expired entries first for Render RAM bounds
            now = time.time()
            for k in [kk for kk, (ts, _) in list(_MEM_CACHE.items()) if ts <= now]:
                _MEM_CACHE.pop(k, None)
            if len(_MEM_CACHE) > 200:
                _MEM_CACHE.clear()
        _MEM_CACHE[key] = (exp, value)
    try:
        cache.set(key, value, timeout=max(15, ttl_seconds))
    except Exception:
        pass


def _canonical_url(raw_url: str) -> str:
    try:
        p = urlparse(str(raw_url or '').strip())
        host = (p.hostname or '').lower()
        if host.startswith('www.'):
            host = host[4:]
        path = p.path.rstrip('/') or '/'
        return urlunparse((p.scheme.lower(), host, path, '', p.query, ''))
    except Exception:
        return str(raw_url or '').strip()


def _domain_of(url: str) -> str:
    try:
        host = (urlparse(url).hostname or '').lower()
        return host[4:] if host.startswith('www.') else host
    except Exception:
        return ''


def _credibility_score(domain: str) -> tuple[str, float]:
    dom = (domain or '').lower()
    if any(dom == d.lstrip('.') or dom.endswith('.' + d.lstrip('.')) or dom.endswith(d) for d in HIGH_CREDIBILITY_DOMAINS):
        return 'high', 1.0
    if any(dom == d or dom.endswith('.' + d) for d in MEDIUM_CREDIBILITY_DOMAINS):
        return 'medium', 0.78
    return 'standard', 0.55


_WEATHER_NON_CITY_WORDS = {
    'what', 'is', 'the', 'current', 'live', 'weather', 'temperature', 'forecast', 'rain', 'raining',
    'humidity', 'aqi', 'air', 'quality', 'pollution', 'today', 'now', 'tomorrow', 'tonight', 'here',
    'outside', 'my', 'local', 'area', 'city', 'location', 'near', 'me', 'in', 'at', 'of', 'for',
    'please', 'tell', 'show', 'give', 'check', 'how', 'like', 'condition', 'conditions', 'climate',
    'will', 'it', 'be', 'do', 'does', 'need', 'umbrella', 'warm', 'cold', 'hot', 'wind', 'windy',
    'sunny', 'cloudy', 'week', 'weekly', 'hourly', 'sunrise', 'sunset', 'this', 'right', 'and',
    'or', 'can', 'you', 'get', 'fetch', 'about', 'around', 'there', 'going', 'to', 'expect', 'expected',
}


def _wmo_label_and_icon(code: Any) -> tuple[str, str]:
    try:
        c = int(code)
    except Exception:
        return 'Clear', 'sun'
    if c == 0:
        return 'Clear sky', 'sun'
    if c in (1, 2):
        return 'Partly cloudy', 'partly-cloudy'
    if c == 3:
        return 'Overcast', 'cloud'
    if c in (45, 48):
        return 'Foggy', 'fog'
    if c in (51, 53, 55, 56, 57):
        return 'Drizzle', 'rain'
    if c in (61, 63, 65, 66, 67, 80, 81, 82):
        return 'Rain', 'rain'
    if c in (71, 73, 75, 77, 85, 86):
        return 'Snow', 'snow'
    if c in (95, 96, 99):
        return 'Thunderstorm', 'storm'
    return 'Partly cloudy', 'partly-cloudy'


def _extract_city_for_weather(query: str) -> str:
    q = ' '.join(str(query or '').split()).strip()
    m = re.search(
        r'\b(?:in|at|for|of)\s+([A-Za-z][A-Za-z\s\-]{1,36})(?:\?|$|\b(?:today|now|tomorrow|this week|forecast|weather|aqi|temperature))',
        q,
        re.I,
    )
    if m:
        tokens = [t for t in re.findall(r'[A-Za-z\-]+', m.group(1)) if t.lower() not in _WEATHER_NON_CITY_WORDS]
        city = ' '.join(tokens).strip()
        if len(city) >= 2:
            return city[:40]
    tokens2 = [t for t in re.findall(r'[A-Za-z\-]+', q) if t.lower() not in _WEATHER_NON_CITY_WORDS]
    city = ' '.join(tokens2).strip()
    return city[:40] if 2 <= len(city) <= 40 else ''


def _get_consented_user_coords(user) -> tuple[float, float, str] | None:
    if not user or not getattr(user, 'is_authenticated', False):
        return None
    try:
        from services.location_service import resolve_user_location_context
        ctx = resolve_user_location_context(user)
        if ctx.get('authorized') and ctx.get('internal_lat') is not None and ctx.get('internal_lon') is not None:
            return float(ctx['internal_lat']), float(ctx['internal_lon']), str(ctx.get('display_location') or '')
    except Exception:
        pass
    return None


def fetch_open_meteo_weather(
    query: str,
    timeout_s: float = 8.0,
    user=None,
    location_ctx: dict[str, Any] | None = None,
) -> dict[str, Any] | None:
    if is_circuit_open('open_meteo'):
        return None
    city = _extract_city_for_weather(query)
    consented_coords: tuple[float, float, str] | None = None
    if not city:
        if location_ctx is not None:
            if (
                location_ctx.get('authorized')
                and location_ctx.get('internal_lat') is not None
                and location_ctx.get('internal_lon') is not None
            ):
                consented_coords = (
                    float(location_ctx['internal_lat']),
                    float(location_ctx['internal_lon']),
                    str(location_ctx.get('display_location') or location_ctx.get('city') or ''),
                )
        else:
            consented_coords = _get_consented_user_coords(user)
    if not city and not consented_coords:
        return None
    try:
        with httpx.Client(timeout=timeout_s, follow_redirects=False) as client:
            if consented_coords:
                lat, lon, place = consented_coords
            else:
                geo = client.get(
                    'https://geocoding-api.open-meteo.com/v1/search',
                    params={'name': city, 'count': 1, 'language': 'en', 'format': 'json'},
                )
                if geo.status_code != 200:
                    record_provider_outcome('open_meteo', False, f'Geo HTTP {geo.status_code}')
                    return None
                results = (geo.json() or {}).get('results') or []
                if not results:
                    return None
                loc = results[0]
                lat, lon = loc['latitude'], loc['longitude']
                place = ', '.join(x for x in [loc.get('name'), loc.get('admin1'), loc.get('country')] if x)

            wx = client.get(
                'https://api.open-meteo.com/v1/forecast',
                params={
                    'latitude': lat,
                    'longitude': lon,
                    'current': 'temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,wind_speed_10m,weather_code',
                    'hourly': 'temperature_2m,precipitation_probability,weather_code',
                    'daily': 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset',
                    'timezone': 'auto',
                    'forecast_days': 7,
                },
            )
            if wx.status_code != 200:
                record_provider_outcome('open_meteo', False, f'Forecast HTTP {wx.status_code}')
                return None
            wdata = wx.json() or {}
            curr = wdata.get('current') or {}
            hourly = wdata.get('hourly') or {}
            daily = wdata.get('daily') or {}

            aqi_val = None
            pm25_val = None
            try:
                aq = client.get(
                    'https://air-quality-api.open-meteo.com/v1/air-quality',
                    params={'latitude': lat, 'longitude': lon, 'current': 'us_aqi,pm2_5'},
                    timeout=min(2.5, timeout_s),
                )
                if aq.status_code == 200:
                    aq_curr = (aq.json() or {}).get('current') or {}
                    aqi_val = aq_curr.get('us_aqi')
                    pm25_val = aq_curr.get('pm2_5')
            except Exception:
                pass

            obs_time = str(curr.get('time', ''))
            obs_hour_prefix = obs_time[:13] if len(obs_time) >= 13 else ''
            h_times = hourly.get('time') or []
            h_temps = hourly.get('temperature_2m') or []
            h_rain = hourly.get('precipitation_probability') or []
            h_codes = hourly.get('weather_code') or []
            start_idx = 0
            if obs_hour_prefix:
                for idx, ht in enumerate(h_times):
                    if str(ht)[:13] >= obs_hour_prefix:
                        start_idx = idx
                        break
            hourly_slots: list[dict[str, Any]] = []
            for idx in range(start_idx, min(start_idx + 8, len(h_times))):
                ht_str = str(h_times[idx])
                hh_mm = ht_str.split('T')[1][:5] if 'T' in ht_str else ht_str[-5:]
                h_cond, h_icon = _wmo_label_and_icon(h_codes[idx] if idx < len(h_codes) else None)
                hourly_slots.append({
                    'time': hh_mm,
                    'temp_c': h_temps[idx] if idx < len(h_temps) else None,
                    'rain_pct': h_rain[idx] if idx < len(h_rain) else None,
                    'condition': h_cond,
                    'icon_kind': h_icon,
                })

            cond_label, icon_kind = _wmo_label_and_icon(curr.get('weather_code'))
            sunrises = daily.get('sunrise') or []
            sunsets = daily.get('sunset') or []
            d_codes = daily.get('weather_code') or []

            record_provider_outcome('open_meteo', True)
            return {
                'place': place or f'{round(lat, 2)}, {round(lon, 2)}',
                'latitude': lat,
                'longitude': lon,
                'timezone': wdata.get('timezone', ''),
                'observed_at': obs_time,
                'temperature_c': curr.get('temperature_2m'),
                'feels_like_c': curr.get('apparent_temperature'),
                'humidity_pct': curr.get('relative_humidity_2m'),
                'precipitation_mm': curr.get('precipitation'),
                'wind_kmh': curr.get('wind_speed_10m'),
                'weather_code': curr.get('weather_code'),
                'condition': cond_label,
                'icon_kind': icon_kind,
                'sunrise': str(sunrises[0]).split('T')[-1][:5] if sunrises else '',
                'sunset': str(sunsets[0]).split('T')[-1][:5] if sunsets else '',
                'hourly': hourly_slots,
                'us_aqi': aqi_val,
                'pm2_5': pm25_val,
                'daily_dates': daily.get('time', [])[:7],
                'daily_max_c': daily.get('temperature_2m_max', [])[:7],
                'daily_min_c': daily.get('temperature_2m_min', [])[:7],
                'rain_prob_pct': daily.get('precipitation_probability_max', [])[:7],
                'daily_weather_codes': d_codes[:7],
                'daily_sunrise': [str(s).split('T')[-1][:5] for s in sunrises[:7]],
                'daily_sunset': [str(s).split('T')[-1][:5] for s in sunsets[:7]],
                'source_url': f'https://open-meteo.com/en/docs#latitude={lat}&longitude={lon}',
                'retrieved_at': datetime.datetime.now(datetime.timezone.utc).isoformat(),
            }
    except Exception as exc:
        record_provider_outcome('open_meteo', False, str(exc))
        return None


_NEARBY_SYNONYM_MAP = (
    ('hospital', ('hospital', 'hospitals', 'clinic', 'clinics', 'medical', 'emergency')),
    ('restaurant', ('restaurant', 'restaurants', 'food', 'dining', 'eatery', 'eateries', 'dinner', 'lunch')),
    ('cafe', ('cafe', 'cafes', 'coffee')),
    ('pharmacy', ('pharmacy', 'pharmacies', 'chemist', 'medical store')),
    ('atm', ('atm', 'atms', 'bank', 'banks')),
    ('hotel', ('hotel', 'hotels', 'stay', 'lodging')),
    ('petrol', ('petrol', 'fuel', 'gas station', 'ev charging')),
)


def _haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    from math import radians, sin, cos, sqrt, atan2
    r = 6371.0
    dlat = radians(lat2 - lat1)
    dlon = radians(lon2 - lon1)
    a = sin(dlat / 2) ** 2 + cos(radians(lat1)) * cos(radians(lat2)) * sin(dlon / 2) ** 2
    return round(r * 2 * atan2(sqrt(a), sqrt(1 - a)), 2)


def fetch_nearby_places_osm(
    query: str,
    location_ctx: dict[str, Any] | None = None,
    timeout_s: float = 5.0,
) -> dict[str, Any] | None:
    """Resolve nearby places ('restaurants near me', 'nearby hospitals') via Nominatim using authorized user coords."""
    q = ' '.join(str(query or '').split()).strip()
    ql = q.lower()

    category = ''
    for canon, terms in _NEARBY_SYNONYM_MAP:
        if any(re.search(rf'\b{re.escape(t)}\b', ql) for t in terms):
            category = canon
            break
    if not category:
        cleaned = re.sub(r'\b(near me|nearby|around me|close to me|in my area|find|show|best|top|nearest)\b', ' ', ql).strip()
        category = ' '.join(cleaned.split()[:3]) or 'places'

    # Check explicit city in query
    m = re.search(r'\bin\s+([A-Za-z][A-Za-z\s\-]{1,36})(?:\?|$)', q, re.I)
    explicit_city = ''
    if m:
        cand = ' '.join(t for t in m.group(1).split() if t.lower() not in ('my', 'area', 'city', 'location')).strip()
        if len(cand) >= 2:
            explicit_city = cand[:40]

    has_coords = (
        not explicit_city
        and location_ctx is not None
        and location_ctx.get('authorized')
        and location_ctx.get('internal_lat') is not None
        and location_ctx.get('internal_lon') is not None
    )
    if not explicit_city and not has_coords:
        return None

    try:
        params: dict[str, Any] = {'format': 'jsonv2', 'addressdetails': 1, 'limit': 6}
        ref_lat = ref_lon = None
        place_label = explicit_city
        if has_coords and location_ctx:
            ref_lat = float(location_ctx['internal_lat'])
            ref_lon = float(location_ctx['internal_lon'])
            place_label = str(location_ctx.get('display_location') or location_ctx.get('city') or 'your area')
            delta = 0.08  # ~8-9 km bounding box
            params['q'] = f'{category} near {location_ctx.get("city") or ""}'.strip() or category
            params['viewbox'] = f'{ref_lon - delta},{ref_lat + delta},{ref_lon + delta},{ref_lat - delta}'
            params['bounded'] = 1
        else:
            params['q'] = f'{category} in {explicit_city}'

        with httpx.Client(timeout=timeout_s, follow_redirects=False) as client:
            r = client.get(
                'https://nominatim.openstreetmap.org/search',
                params=params,
                headers={'User-Agent': 'NexusAI-LocationAssistant/1.0 (+https://nexusai.app)'},
            )
            if r.status_code != 200:
                return None
            items = r.json() or []
            # If bounded viewbox returned too few, widen slightly without strict bounded=1
            if not items and has_coords and location_ctx and location_ctx.get('city'):
                params.pop('bounded', None)
                params['q'] = f'{category} in {location_ctx["city"]}'
                r2 = client.get(
                    'https://nominatim.openstreetmap.org/search',
                    params=params,
                    headers={'User-Agent': 'NexusAI-LocationAssistant/1.0 (+https://nexusai.app)'},
                )
                if r2.status_code == 200:
                    items = r2.json() or []

        places_out: list[dict[str, Any]] = []
        seen_names: set[str] = set()
        for it in items:
            disp = str(it.get('display_name') or '')
            name = str(it.get('name') or disp.split(',')[0] or '').strip()
            if not name or name.lower() in seen_names:
                continue
            seen_names.add(name.lower())
            addr_parts = [p.strip() for p in disp.split(',')[1:4] if p.strip()]
            dist_km = None
            if ref_lat is not None and ref_lon is not None:
                try:
                    dist_km = _haversine_km(ref_lat, ref_lon, float(it['lat']), float(it['lon']))
                except Exception:
                    dist_km = None
            places_out.append({
                'name': name,
                'category': str(it.get('type') or category).replace('_', ' ').title(),
                'address': ', '.join(addr_parts),
                'distance_km': dist_km,
            })
        if ref_lat is not None:
            places_out.sort(key=lambda x: (x['distance_km'] is None, x['distance_km'] or 9999.0))
        return {
            'query_category': category,
            'area_label': place_label,
            'places': places_out[:6],
            'attribution': 'OpenStreetMap contributors',
            'retrieved_at': datetime.datetime.now(datetime.timezone.utc).isoformat(),
        }
    except Exception:
        return None


def fetch_fx_or_crypto_snapshot(query: str, timeout_s: float = 8.0) -> dict[str, Any] | None:
    q = (query or '').lower()
    out: dict[str, Any] = {'fx': None, 'crypto': None}

    # Check Forex pairs (free Frankfurter ECB API, zero keys)
    fx_match = re.search(r'\b(usd|eur|gbp|inr|jpy|aud|cad|aed|sgd)\s*(?:to|in|vs|/)\s*(usd|eur|gbp|inr|jpy|aud|cad|aed|sgd)\b', q, re.I)
    if fx_match and not is_circuit_open('frankfurter'):
        base_c = fx_match.group(1).upper()
        quote_c = fx_match.group(2).upper()
        if base_c != quote_c:
            try:
                with httpx.Client(timeout=timeout_s, follow_redirects=False) as client:
                    r = client.get('https://api.frankfurter.dev/v1/latest', params={'from': base_c, 'to': quote_c})
                    if r.status_code == 200:
                        d = r.json() or {}
                        rate = (d.get('rates') or {}).get(quote_c)
                        if rate is not None:
                            out['fx'] = {
                                'pair': f'{base_c}/{quote_c}',
                                'rate': rate,
                                'date': d.get('date', ''),
                                'source_url': 'https://www.frankfurter.dev/',
                            }
                            record_provider_outcome('frankfurter', True)
            except Exception as exc:
                record_provider_outcome('frankfurter', False, str(exc))

    # Check major crypto rates via CoinGecko free public simple/price API
    coin_map = {
        'bitcoin': 'bitcoin', 'btc': 'bitcoin',
        'ethereum': 'ethereum', 'eth': 'ethereum',
        'solana': 'solana', 'sol': 'solana',
        'dogecoin': 'dogecoin', 'doge': 'dogecoin',
        'ripple': 'ripple', 'xrp': 'ripple',
    }
    matched_coins = sorted({cid for tok, cid in coin_map.items() if re.search(rf'\b{tok}\b', q)})
    if matched_coins and not is_circuit_open('coingecko'):
        try:
            with httpx.Client(timeout=timeout_s, follow_redirects=False) as client:
                r = client.get(
                    'https://api.coingecko.com/api/v3/simple/price',
                    params={
                        'ids': ','.join(matched_coins[:4]),
                        'vs_currencies': 'usd,inr',
                        'include_24hr_change': 'true',
                        'include_last_updated_at': 'true',
                    },
                )
                if r.status_code == 200:
                    data = r.json() or {}
                    if data:
                        out['crypto'] = {
                            'prices': data,
                            'source_url': 'https://www.coingecko.com/',
                        }
                        record_provider_outcome('coingecko', True)
                elif r.status_code == 429:
                    record_provider_outcome('coingecko', False, 'HTTP 429 rate limited')
        except Exception as exc:
            record_provider_outcome('coingecko', False, str(exc))

    # Check live stock indices / major equities / commodities via free Yahoo Finance chart API
    stock_map = [
        (r'\bnifty(?:\s*50)?\b', '^NSEI', 'NIFTY 50'),
        (r'\bsensex\b', '^BSESN', 'BSE SENSEX'),
        (r'\bbank\s*nifty\b', '^NSEBANK', 'NIFTY Bank'),
        (r'\bs&p\s*500\b', '^GSPC', 'S&P 500'),
        (r'\bnasdaq\b', '^IXIC', 'NASDAQ Composite'),
        (r'\bdow\s*jones\b', '^DJI', 'Dow Jones'),
        (r'\bgold\b', 'GC=F', 'Gold Futures'),
        (r'\bsilver\b', 'SI=F', 'Silver Futures'),
        (r'\bapple\b|\baapl\b', 'AAPL', 'Apple (AAPL)'),
        (r'\btesla\b|\btsla\b', 'TSLA', 'Tesla (TSLA)'),
        (r'\bnvidia\b|\bnvda\b', 'NVDA', 'NVIDIA (NVDA)'),
        (r'\bmicrosoft\b|\bmsft\b', 'MSFT', 'Microsoft (MSFT)'),
        (r'\bgoogle\b|\balphabet\b|\bgoogl\b', 'GOOGL', 'Alphabet (GOOGL)'),
        (r'\bamazon\b|\bamzn\b', 'AMZN', 'Amazon (AMZN)'),
        (r'\bmeta\b', 'META', 'Meta (META)'),
        (r'\breliance\b', 'RELIANCE.NS', 'Reliance Industries'),
        (r'\btcs\b', 'TCS.NS', 'Tata Consultancy Services'),
        (r'\bhdfc\b', 'HDFCBANK.NS', 'HDFC Bank'),
        (r'\binfosys\b|\binfy\b', 'INFY.NS', 'Infosys'),
    ]
    matched_stocks = []
    for pat, sym, label in stock_map:
        if re.search(pat, q, re.I):
            matched_stocks.append((sym, label))
    if not matched_stocks and not out.get('crypto') and not out.get('fx') and re.search(r'\b(stock|share|nse|bse|etf|index|ticker)\b', q, re.I):
        clean_co = re.sub(
            r'\b(what|is|the|current|live|today|now|stock|share|price|value|rate|of|in|for|nse|bse|market|quote|on)\b',
            '',
            q,
            flags=re.I,
        )
        clean_co = ' '.join(clean_co.split()).strip(' ?.,')
        if 2 <= len(clean_co) <= 45 and not is_circuit_open('yahoo_finance'):
            try:
                with httpx.Client(timeout=min(3.0, timeout_s), follow_redirects=False, headers={'User-Agent': 'Mozilla/5.0'}) as client:
                    sr = client.get('https://query1.finance.yahoo.com/v1/finance/search', params={'q': clean_co, 'quotesCount': 2, 'newsCount': 0})
                    if sr.status_code == 200:
                        for qt in (sr.json().get('quotes') or [])[:2]:
                            sym = qt.get('symbol')
                            nm = qt.get('shortname') or qt.get('longname') or sym
                            if sym and qt.get('quoteType') in ('EQUITY', 'INDEX', 'ETF', 'COMMODITY', 'CURRENCY'):
                                matched_stocks.append((sym, f'{nm} ({sym})'))
                                break
            except Exception:
                pass
    if matched_stocks and not is_circuit_open('yahoo_finance'):
        stocks_out = []
        try:
            with httpx.Client(timeout=timeout_s, follow_redirects=False, headers={'User-Agent': 'Mozilla/5.0'}) as client:
                for sym, label in matched_stocks[:3]:
                    r = client.get(f'https://query1.finance.yahoo.com/v8/finance/chart/{quote_plus(sym)}', params={'interval': '1d', 'range': '2d'})
                    if r.status_code == 200:
                        meta = ((r.json().get('chart') or {}).get('result') or [{}])[0].get('meta') or {}
                        price = meta.get('regularMarketPrice')
                        prev = meta.get('chartPreviousClose') or meta.get('previousClose')
                        if price is not None:
                            chg_pct = ((float(price) - float(prev)) / float(prev) * 100.0) if prev else None
                            stocks_out.append({
                                'symbol': sym,
                                'name': label,
                                'currency': meta.get('currency') or '',
                                'price': round(float(price), 2),
                                'change_pct': round(chg_pct, 2) if chg_pct is not None else None,
                                'exchange': meta.get('exchangeName') or '',
                                'source_url': f'https://finance.yahoo.com/quote/{sym}',
                            })
            if stocks_out:
                out['stocks'] = stocks_out
                record_provider_outcome('yahoo_finance', True)
        except Exception as exc:
            record_provider_outcome('yahoo_finance', False, str(exc))

    return out if (out['fx'] or out['crypto'] or out.get('stocks')) else None


def search_bing_news_rss(
    queries: list[str],
    max_results: int = 8,
    timeout_s: float = 4.0,
) -> list[dict[str, Any]]:
    """
    Free, keyless Bing News RSS retriever (`https://www.bing.com/news/search?q=...&format=rss`)
    executing queries concurrently for fast live coverage even when DDGS or Gemini Grounding throttle.
    """
    if not queries or is_circuit_open('bing_news_rss'):
        return []
    t_now = datetime.datetime.now(datetime.timezone.utc).isoformat()
    headers = {'User-Agent': 'Mozilla/5.0 (compatible; NexusAI/2.0)'}

    def _fetch_one(clean_q: str) -> list[dict[str, Any]]:
        rows_out: list[dict[str, Any]] = []
        with httpx.Client(timeout=min(3.4, timeout_s), follow_redirects=True, headers=headers) as client:
            resp = client.get(f'https://www.bing.com/news/search?q={quote_plus(clean_q)}&format=rss')
            if resp.status_code != 200:
                raise RuntimeError(f'HTTP {resp.status_code}')
            feed = feedparser.parse(resp.text)
            for row in (getattr(feed, 'entries', None) or [])[:max_results]:
                raw_link = str(row.get('link') or '').strip()
                target_u = raw_link
                if 'bing.com/news/apiclick' in raw_link:
                    qs = parse_qs(urlparse(raw_link).query)
                    if qs.get('url'):
                        target_u = qs['url'][0]
                ok_url, clean_url, _ = validate_public_url(target_u)
                if not ok_url:
                    continue
                dom = _domain_of(clean_url)
                cred_label, cred_score = _credibility_score(dom)
                pub_raw = str(row.get('published') or '').strip()
                pub_iso = pub_raw
                if pub_raw:
                    try:
                        dt = email.utils.parsedate_to_datetime(pub_raw)
                        if dt.tzinfo is None:
                            dt = dt.replace(tzinfo=datetime.timezone.utc)
                        pub_iso = dt.astimezone(datetime.timezone.utc).isoformat()
                    except Exception:
                        pass
                thumb = None
                raw_img = str(row.get('news_image') or '').strip()
                if raw_img:
                    ok_im, clean_im, _ = validate_public_url(raw_img)
                    if ok_im:
                        thumb = clean_im
                publisher = str(row.get('news_source') or dom)[:90]
                snippet = sanitize_untrusted_web_text(row.get('summary') or row.get('description') or '', max_chars=480)
                rows_out.append({
                    'title': str(row.get('title') or dom)[:200],
                    'publisher': publisher,
                    'url': clean_url,
                    'canonical_url': _canonical_url(clean_url),
                    'domain': dom,
                    'snippet': snippet,
                    'published_at': pub_iso[:64],
                    'retrieved_at': t_now,
                    'thumbnail_url': thumb,
                    'provider': 'bing_news_rss',
                    'credibility': cred_label,
                    'credibility_score': max(0.75, cred_score),
                    'query': clean_q,
                })
        return rows_out

    clean_list = [' '.join(str(q or '').split()).strip() for q in queries[:2] if str(q or '').strip()]
    futs = [(_SHARED_EXECUTOR.submit(_fetch_one, cq), cq) for cq in clean_list]
    if futs:
        futures_wait([f for f, _ in futs], timeout=min(3.6, timeout_s))

    results: list[dict[str, Any]] = []
    any_ok = False
    last_err = ''
    for fut, _ in futs:
        if not fut.done():
            fut.cancel()
            last_err = 'Bing News RSS timed out'
            continue
        try:
            items = fut.result()
            any_ok = True
            results.extend(items)
        except Exception as exc:
            last_err = str(exc)

    record_provider_outcome('bing_news_rss', any_ok, last_err if not any_ok else '')
    return results


def search_ddgs(
    queries: list[str],
    max_results: int = 8,
    include_news: bool = True,
    timelimit: str | None = None,
    news_only: bool = False,
) -> list[dict[str, Any]]:
    if not queries or is_circuit_open('ddgs'):
        return []
    from ddgs import DDGS

    results: list[dict[str, Any]] = []
    per_query = max(3, min(8, max_results))
    t_now = datetime.datetime.now(datetime.timezone.utc).isoformat()
    any_ok = False
    last_err = ''

    def _run_one(q: str, news: bool):
        with DDGS(timeout=3.5) as ddgs:
            if news:
                kwargs = {'max_results': per_query}
                if timelimit in ('d', 'w', 'm'):
                    kwargs['timelimit'] = timelimit
                return list(ddgs.news(q, **kwargs))
            return list(ddgs.text(q, max_results=per_query))

    futures = []
    # Run at most 2 text + 1 news (or 2 news) cleanly in parallel without saturating workers
    text_limit = 2 if not news_only else 0
    news_limit = 2 if news_only else (1 if include_news else 0)
    for idx, q in enumerate(queries[:2]):
        if idx < text_limit:
            futures.append((_SHARED_EXECUTOR.submit(_run_one, q, False), 'text', q))
        if idx < news_limit:
            futures.append((_SHARED_EXECUTOR.submit(_run_one, q, True), 'news', q))

    if futures:
        futures_wait([f for f, _, _ in futures], timeout=3.3)

    for fut, kind, q in futures:
        if not fut.done():
            fut.cancel()
            last_err = 'DDGS request timed out (4.2s budget)'
            continue
        try:
            rows = fut.result()
            any_ok = True
            for row in rows or []:
                url = row.get('href') or row.get('url') or ''
                ok_url, clean_url, _ = validate_public_url(url)
                if not ok_url:
                    continue
                dom = _domain_of(clean_url)
                cred_label, cred_score = _credibility_score(dom)
                pub = row.get('date') or ''
                snippet = row.get('body') or row.get('snippet') or ''
                raw_img = str(row.get('image') or '').strip()
                thumb_url = None
                if raw_img:
                    ok_img, clean_img, _ = validate_public_url(raw_img)
                    if ok_img:
                        thumb_url = clean_img
                publisher = str(row.get('source') or dom)[:90]
                results.append({
                    'title': str(row.get('title') or dom)[:200],
                    'publisher': publisher,
                    'url': clean_url,
                    'canonical_url': _canonical_url(clean_url),
                    'domain': dom,
                    'snippet': sanitize_untrusted_web_text(snippet, max_chars=500),
                    'published_at': str(pub)[:64],
                    'retrieved_at': t_now,
                    'thumbnail_url': thumb_url,
                    'provider': f'ddgs_{kind}',
                    'credibility': cred_label,
                    'credibility_score': cred_score,
                    'query': q,
                })
        except Exception as exc:
            last_err = str(exc)

    record_provider_outcome('ddgs', any_ok, last_err if not any_ok else '')
    return results


def search_tavily(queries: list[str], max_results: int = 6, timeout_s: float = 10.0) -> list[dict[str, Any]]:
    cfg = get_search_config()
    key = os.getenv('TAVILY_API_KEY', '').strip()
    if not key or cfg['enable_paid_apis'] or not queries or is_circuit_open('tavily'):
        return []
    t_now = datetime.datetime.now(datetime.timezone.utc).isoformat()
    out = []
    try:
        with httpx.Client(timeout=timeout_s, follow_redirects=False) as client:
            resp = client.post(
                'https://api.tavily.com/search',
                json={
                    'api_key': key,
                    'query': queries[0],
                    'search_depth': 'basic',
                    'max_results': min(8, max_results),
                    'include_answer': False,
                },
            )
            if resp.status_code != 200:
                record_provider_outcome('tavily', False, f'HTTP {resp.status_code}')
                return []
            data = resp.json() or {}
            record_provider_outcome('tavily', True)
            for row in data.get('results') or []:
                ok_url, clean_url, _ = validate_public_url(row.get('url', ''))
                if not ok_url:
                    continue
                dom = _domain_of(clean_url)
                cred_label, cred_score = _credibility_score(dom)
                out.append({
                    'title': str(row.get('title') or dom)[:200],
                    'url': clean_url,
                    'canonical_url': _canonical_url(clean_url),
                    'domain': dom,
                    'snippet': sanitize_untrusted_web_text(row.get('content', ''), max_chars=700),
                    'published_at': str(row.get('published_date') or '')[:64],
                    'retrieved_at': t_now,
                    'provider': 'tavily',
                    'credibility': cred_label,
                    'credibility_score': cred_score,
                    'query': queries[0],
                })
    except Exception as exc:
        record_provider_outcome('tavily', False, str(exc))
    return out


_GEMINI_GROUNDING_MODELS_DEFAULT = ('gemini-2.5-flash-lite', 'gemini-3.5-flash-lite', 'gemini-2.5-flash')


def _candidate_grounding_models() -> list[str]:
    pref = os.getenv('GEMINI_GROUNDING_MODEL', '').strip()
    ordered = []
    for m in ([pref] if pref else []) + list(_GEMINI_GROUNDING_MODELS_DEFAULT):
        if m and m not in ordered:
            # Skip models previously observed as 404 NOT_FOUND for this project key
            if not cache.get(f'nexus:gemini_model_404:{m}'):
                ordered.append(m)
    return ordered or list(_GEMINI_GROUNDING_MODELS_DEFAULT)


def _extract_grounding_metadata(resp, fallback_query: str) -> tuple[list[dict[str, Any]], list[str], int]:
    t_now = datetime.datetime.now(datetime.timezone.utc).isoformat()
    sources: list[dict[str, Any]] = []
    web_queries: list[str] = []
    supports_count = 0

    cands = getattr(resp, 'candidates', None) or []
    if not cands:
        return sources, web_queries, supports_count
    gm = getattr(cands[0], 'grounding_metadata', None)
    if not gm:
        return sources, web_queries, supports_count

    web_queries = [str(q) for q in (getattr(gm, 'web_search_queries', None) or []) if str(q).strip()]
    supports = list(getattr(gm, 'grounding_supports', None) or [])
    supports_count = len(supports)

    # Map verified grounding_supports segments onto their chunk indices for rich factual snippets
    chunk_snippets: dict[int, list[str]] = {}
    for sup in supports:
        seg = getattr(sup, 'segment', None)
        seg_text = str(getattr(seg, 'text', '') or '').strip() if seg else ''
        indices = list(getattr(sup, 'grounding_chunk_indices', None) or [])
        if seg_text and indices:
            for idx in indices:
                try:
                    chunk_snippets.setdefault(int(idx), []).append(seg_text)
                except Exception:
                    pass

    for c_idx, chunk in enumerate(getattr(gm, 'grounding_chunks', None) or []):
        web = getattr(chunk, 'web', None)
        if not web:
            continue
        uri = str(getattr(web, 'uri', '') or '').strip()
        title = str(getattr(web, 'title', '') or '').strip()
        if not uri:
            continue
        dom = _domain_of(uri) or title.lower()
        cred_label, cred_score = _credibility_score(dom)
        sup_text = ' '.join(chunk_snippets.get(c_idx, [])[:3])
        sources.append({
            'title': (title or dom)[:200],
            'url': uri,
            'canonical_url': _canonical_url(uri),
            'domain': dom,
            'snippet': sanitize_untrusted_web_text(sup_text, max_chars=420) if sup_text else '',
            'published_at': '',
            'retrieved_at': t_now,
            'provider': 'google_grounding',
            'credibility': cred_label,
            'credibility_score': min(1.0, cred_score + 0.12),
            'query': ', '.join(web_queries[:2]) or fallback_query,
        })
    return sources, web_queries, supports_count


def probe_gemini_grounding_eligibility(force_refresh: bool = False) -> dict[str, Any]:
    """
    Lightweight runtime check verifying model availability (`404 NOT_FOUND` vs `200 OK`)
    and Google Search Grounding quota/eligibility (`eligible_ok` vs `429 RESOURCE_EXHAUSTED`)
    across candidate Gemini models without enabling paid billing.
    """
    cache_key = 'nexus:gemini_grounding_probe:v1'
    if not force_refresh:
        cached = _cache_get(cache_key)
        if isinstance(cached, dict):
            return cached

    cfg = get_search_config()
    key = os.getenv('GEMINI_API_KEY', '').strip()
    if not key or not cfg['enable_google_grounding']:
        res = {
            'grounding_eligible': False,
            'active_model': '',
            'http_status': None,
            'status': 'disabled_or_unconfigured',
            'summary': 'GEMINI_API_KEY missing or Google Search Grounding disabled.',
            'models_checked': {},
        }
        _cache_set(cache_key, res, 120)
        return res

    results: dict[str, dict[str, Any]] = {}
    eligible_model = ''
    last_http = None
    try:
        from google import genai
        from google.genai import types

        client = genai.Client(api_key=key, http_options=types.HttpOptions(timeout=7000))
        for mid in _GEMINI_GROUNDING_MODELS_DEFAULT:
            try:
                r = client.models.generate_content(
                    model=mid,
                    contents='What is today date in UTC?',
                    config=types.GenerateContentConfig(
                        tools=[types.Tool(google_search=types.GoogleSearch())],
                        temperature=0.0,
                        max_output_tokens=160,
                    ),
                )
                srcs, wqs, sup_cnt = _extract_grounding_metadata(r, 'today date')
                verified = bool(srcs or wqs or sup_cnt)
                results[mid] = {
                    'ok': True,
                    'http_status': 200,
                    'grounding_verified': verified,
                    'queries_count': len(wqs),
                    'chunks_count': len(srcs),
                    'supports_count': sup_cnt,
                }
                if verified and not eligible_model:
                    eligible_model = mid
                    last_http = 200
                    break
            except Exception as exc:
                es = str(exc)
                low = es.lower()
                code = 404 if '404' in es or 'not_found' in low else (429 if '429' in es or 'resource_exhausted' in low else (403 if '403' in es else 500))
                last_http = code
                if code == 404:
                    cache.set(f'nexus:gemini_model_404:{mid}', True, timeout=3600)
                results[mid] = {'ok': False, 'http_status': code, 'error': es[:180]}
    except Exception as exc:
        last_http = 500
        results['sdk'] = {'ok': False, 'http_status': 500, 'error': str(exc)[:180]}

    out = {
        'grounding_eligible': bool(eligible_model),
        'active_model': eligible_model,
        'http_status': 200 if eligible_model else last_http,
        'status': 'eligible_ok' if eligible_model else ('quota_exhausted' if last_http == 429 else 'unavailable'),
        'summary': (
            f'Native Google Search Grounding operational on {eligible_model}'
            if eligible_model
            else (f'Google Search Grounding unavailable on free-tier quota (HTTP {last_http}); free fallback active' if last_http else 'Groundings check failed')
        ),
        'models_checked': results,
        'checked_at': datetime.datetime.now(datetime.timezone.utc).isoformat(),
    }
    _cache_set(cache_key, out, 180)
    return out


def search_gemini_google_grounding(
    query: str,
    timeout_s: float = 6.0,
    diag_out: dict[str, Any] | None = None,
    *,
    history: list[dict] | None = None,
    location_ctx: dict[str, Any] | None = None,
    target_language: str = '',
    user_timezone: str = 'UTC',
) -> dict[str, Any] | None:
    """
    Executes Gemini Google Search Grounding (`types.Tool(google_search=types.GoogleSearch())`)
    prioritizing `gemini-2.5-flash-lite` -> `gemini-3.5-flash-lite` -> `gemini-2.5-flash`,
    inspecting `grounding_metadata` to confirm actual search retrieval before accepting results.
    """
    cfg = get_search_config()
    key = os.getenv('GEMINI_API_KEY', '').strip()
    if not key or not cfg['enable_google_grounding']:
        if diag_out is not None:
            diag_out.update({'status': 'disabled_or_unconfigured', 'http_status': None, 'queries_count': 0, 'chunks_count': 0, 'supports_count': 0})
        return None
    if is_circuit_open('google_grounding'):
        if diag_out is not None:
            diag_out.update({'status': 'circuit_open', 'http_status': 429, 'queries_count': 0, 'chunks_count': 0, 'supports_count': 0})
        return None
    try:
        from google import genai
        from google.genai import types

        client = genai.Client(
            api_key=key,
            http_options=types.HttpOptions(timeout=int(max(4, min(10, timeout_s)) * 1000)),
        )
        ctx_bits = [f'Current UTC time: {datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d %H:%M UTC")} (Timezone: {user_timezone or "UTC"})']
        if location_ctx and location_ctx.get('authorized') and location_ctx.get('display_location'):
            ctx_bits.append(f"Authorized user area: {location_ctx['display_location']}")
        if target_language and target_language not in ('en', 'auto'):
            ctx_bits.append(f'Respond in language code: {target_language}')
        hist_lines = []
        for item in (history or [])[-4:]:
            role = item.get('role', 'user')
            txt = ' '.join(str(item.get('content') or '').split())[:180]
            if txt:
                hist_lines.append(f'{role}: {txt}')
        hist_block = f"Recent conversation context:\n" + '\n'.join(hist_lines) + '\n\n' if hist_lines else ''

        prompt = (
            f"{' | '.join(ctx_bits)}\n\n"
            f"{hist_block}"
            f"Use Google Search to retrieve current, verifiable facts for the user's request:\n{query}\n\n"
            "Write a clear, natural, accurate factual summary grounded in retrieved search results, preserving dates, numbers, and names. "
            "If live data is unavailable, state that honestly."
        )
        last_exc: Exception | None = None
        resp = None
        used_model = ''
        tried_models: list[str] = []
        for model_id in _candidate_grounding_models():
            tried_models.append(model_id)
            try:
                resp = client.models.generate_content(
                    model=model_id,
                    contents=prompt,
                    config=types.GenerateContentConfig(
                        tools=[types.Tool(google_search=types.GoogleSearch())],
                        temperature=0.1,
                        max_output_tokens=1100,
                    ),
                )
                used_model = model_id
                break
            except Exception as exc:
                last_exc = exc
                low_e = str(exc).lower()
                if '404' in low_e or 'not_found' in low_e:
                    cache.set(f'nexus:gemini_model_404:{model_id}', True, timeout=3600)
                    continue
                if any(tok in low_e for tok in ('429', 'resource_exhausted', 'quota', '403', '503', 'unavailable')):
                    continue
                break

        if resp is None:
            raise last_exc or RuntimeError('Gemini Google Grounding unavailable')

        t_now = datetime.datetime.now(datetime.timezone.utc).isoformat()
        text_summary = str(getattr(resp, 'text', '') or '').strip()
        sources, web_queries, supports_count = _extract_grounding_metadata(resp, query)
        grounding_verified = bool(sources or web_queries or supports_count)

        status_lbl = 'eligible_ok' if (grounding_verified and (text_summary or sources)) else 'no_grounding_metadata'
        if diag_out is not None:
            diag_out.update({
                'status': status_lbl,
                'http_status': 200,
                'model': used_model,
                'tried_models': tried_models,
                'grounding_verified': grounding_verified,
                'queries_count': len(web_queries),
                'chunks_count': len(sources),
                'supports_count': supports_count,
            })
        record_provider_outcome('google_grounding', True)
        if not grounding_verified:
            return None
        return {
            'summary': sanitize_untrusted_web_text(text_summary, max_chars=2400),
            'sources': sources,
            'web_queries': web_queries,
            'supports_count': supports_count,
            'model': used_model,
            'grounding_verified': True,
            'retrieved_at': t_now,
        }
    except Exception as exc:
        err_s = str(exc)
        low_err = err_s.lower()
        http_code = None
        for code_tok in (429, 403, 401, 400, 404, 500, 503, 504):
            if str(code_tok) in err_s:
                http_code = code_tok
                break
        if diag_out is not None:
            diag_out.update({
                'status': 'quota_exhausted' if ('429' in err_s or 'resource_exhausted' in low_err or 'quota' in low_err) else ('not_found' if http_code == 404 else 'failed'),
                'http_status': http_code,
                'grounding_verified': False,
                'queries_count': 0,
                'chunks_count': 0,
                'supports_count': 0,
                'error': err_s[:180],
            })
        cd = 300 if any(tok in low_err for tok in ('429', 'resource_exhausted', 'quota', 'permission', 'not supported', '403', '400', 'api key')) else 0
        record_provider_outcome('google_grounding', False, err_s[:180], cooldown_override=cd)
        return None


def _extract_html_content(url: str, html_text: str, ctype: str) -> dict[str, str]:
    title = ''
    published_at = ''
    extracted = ''

    if 'json' in ctype or 'text/plain' in ctype:
        extracted = sanitize_untrusted_web_text(html_text, max_chars=2200)
        return {'title': _domain_of(url), 'published_at': '', 'extracted_text': extracted}

    bounded_html = html_text[:350_000]
    thumbnail_url = None

    # Lightweight head-scan for og:image / twitter:image without building full DOM if trafilatura succeeds
    head_slice = bounded_html[:50_000]
    img_m = (
        re.search(r'<meta[^>]+(?:property|name)=["\'](?:og:image(?::secure_url)?|twitter:image)["\'][^>]+content=["\']([^"\']+)["\']', head_slice, re.I)
        or re.search(r'<meta[^>]+content=["\']([^"\']+)["\'][^>]+(?:property|name)=["\'](?:og:image(?::secure_url)?|twitter:image)["\']', head_slice, re.I)
    )
    if img_m:
        ok_im, clean_im, _ = validate_public_url(img_m.group(1).strip())
        if ok_im:
            thumbnail_url = clean_im

    # Try Trafilatura first for clean article body + metadata
    try:
        import trafilatura
        bare = trafilatura.bare_extraction(bounded_html, url=url, include_comments=False, include_tables=True, with_metadata=True)
        if bare:
            if isinstance(bare, dict):
                title = str(bare.get('title') or '')
                published_at = str(bare.get('date') or '')
                extracted = str(bare.get('text') or '')
                if not thumbnail_url and bare.get('image'):
                    ok_im, clean_im, _ = validate_public_url(str(bare.get('image')))
                    if ok_im:
                        thumbnail_url = clean_im
            else:
                title = str(getattr(bare, 'title', '') or '')
                published_at = str(getattr(bare, 'date', '') or '')
                extracted = str(getattr(bare, 'text', '') or '')
                raw_im = str(getattr(bare, 'image', '') or '')
                if not thumbnail_url and raw_im:
                    ok_im, clean_im, _ = validate_public_url(raw_im)
                    if ok_im:
                        thumbnail_url = clean_im
    except Exception:
        extracted = ''

    # Fallback / title enrichment via BeautifulSoup
    if not extracted or not title:
        try:
            from bs4 import BeautifulSoup
            soup = BeautifulSoup(bounded_html[:220_000], 'lxml')
            if not title and soup.title and soup.title.string:
                title = soup.title.string.strip()
            if not published_at:
                meta_pub = soup.find('meta', attrs={'property': 'article:published_time'}) or soup.find('meta', attrs={'name': 'date'})
                if meta_pub and meta_pub.get('content'):
                    published_at = str(meta_pub.get('content'))[:64]
            if not extracted:
                for tag in soup(['script', 'style', 'noscript', 'nav', 'footer', 'aside']):
                    tag.decompose()
                blocks = [p.get_text(' ', strip=True) for p in soup.find_all(['h1', 'h2', 'h3', 'p', 'li', 'td', 'th'])]
                extracted = '\n'.join(b for b in blocks if len(b) > 20)
        except Exception:
            pass

    return {
        'title': ' '.join(title.split())[:200],
        'published_at': published_at[:64],
        'extracted_text': sanitize_untrusted_web_text(extracted, max_chars=2200),
        'thumbnail_url': thumbnail_url,
    }


async def _fetch_many_pages_async(urls: list[str], timeout_s: float) -> dict[str, dict[str, str]]:
    async def _one(u: str):
        try:
            final_url, status, ctype, body = await safe_async_fetch(u, timeout_seconds=min(8.5, timeout_s))
            if status >= 400 or not body:
                return u, {}
            parsed = _extract_html_content(final_url, body, ctype)
            parsed['final_url'] = final_url
            return u, parsed
        except Exception:
            return u, {}

    tasks = [_one(u) for u in urls]
    pairs = await asyncio.gather(*tasks, return_exceptions=False)
    return {u: info for u, info in pairs if info and (info.get('extracted_text') or info.get('title'))}


def fetch_and_extract_pages(urls: list[str], timeout_s: float = 4.0) -> dict[str, dict[str, str]]:
    clean_urls = []
    seen = set()
    for u in urls:
        ok, norm_u, _ = validate_public_url(u)
        if ok and norm_u not in seen:
            seen.add(norm_u)
            clean_urls.append(norm_u)
    if not clean_urls:
        return {}

    eff_t = min(4.5, float(timeout_s))

    def _runner():
        return asyncio.run(_fetch_many_pages_async(clean_urls[:3], eff_t))

    try:
        return _SHARED_EXECUTOR.submit(_runner).result(timeout=eff_t + 0.8)
    except Exception:
        return {}


_LIVE_DATA_RE = re.compile(
    r'(?:\b\d{1,3}/\d{1,2}\b|\b\d{1,2}\.\d\s*(?:ov|overs)\b|\blive\s+score\b|\bscorecard\b|\bball[\s-]by[\s-]ball\b|\bwon\s+by\b|\btrail(?:s|ing)?\b|\blead(?:s|ing)?\b|\btarget\b|\b\d{1,2}\s*[-–]\s*\d{1,2}\b)',
    re.I,
)
_PREMATCH_NOISE_RE = re.compile(
    r'\b(?:why\s+is\b|not\s+playing|playing\s+xi|probables?|dream11|fantasy\s+tips?|pitch\s+report|weather\s+report\s+for\s+match|preview|prediction|head[\s-]to[\s-]head|tickets?|telecast|when\s+and\s+where\s+to\s+watch)\b',
    re.I,
)


def _freshness_adjustment(published_at: str, blob: str, now_utc: datetime.datetime, intent: str) -> float:
    adj = 0.0
    today_iso = now_utc.strftime('%Y-%m-%d')
    today_human = now_utc.strftime('%d %b').lstrip('0').lower()
    today_human_rev = now_utc.strftime('%b %d').lower().replace(' 0', ' ')
    blob_low = blob.lower()

    if today_iso in blob_low or today_human in blob_low or today_human_rev in blob_low or 'ago' in blob_low:
        adj += 0.22

    pub = str(published_at or '').strip()
    if pub:
        m = re.match(r'^(\d{4})-(\d{2})-(\d{2})', pub)
        if m:
            try:
                pub_dt = datetime.datetime(int(m.group(1)), int(m.group(2)), int(m.group(3)), tzinfo=datetime.timezone.utc)
                age_days = (now_utc - pub_dt).days
                if age_days <= 0:
                    adj += 0.40
                elif age_days == 1:
                    adj += 0.18
                elif age_days <= 3:
                    adj += -0.10 if intent in ('news_politics', 'sports') else 0.08
                elif age_days > 365:
                    adj -= 0.55
                elif age_days > 14 and intent in ('sports', 'news_politics', 'weather', 'finance_crypto'):
                    adj -= 0.35
                elif age_days > 3 and intent in ('sports', 'news_politics'):
                    adj -= 0.25
            except ValueError:
                pass
    return adj


def rank_and_deduplicate_sources(
    sources: list[dict[str, Any]],
    query: str,
    max_results: int = 8,
    intent: str = 'general_web',
) -> list[dict[str, Any]]:
    raw_terms = [t for t in re.findall(r'[a-z0-9\u0900-\u0d7f]+', (query or '').lower()) if len(t) >= 2]
    terms = [t for t in raw_terms if t not in STOPWORDS] or raw_terms
    wants_definition = bool(re.search(r'\b(define|definition|meaning\s+of|synonyms?|antonyms?)\b', query or '', re.I))
    wants_preview = bool(_PREMATCH_NOISE_RE.search(query or ''))
    now_utc = datetime.datetime.now(datetime.timezone.utc)
    by_canon: dict[str, dict[str, Any]] = {}

    for src in sources:
        canon = src.get('canonical_url') or _canonical_url(src.get('url', ''))
        if not canon:
            continue
        dom = (src.get('domain') or _domain_of(canon)).lower()
        is_dict = any(dom == d or dom.endswith('.' + d) for d in DICTIONARY_DOMAINS)
        if is_dict and not wants_definition:
            continue

        title_snip = f"{src.get('title', '')} {src.get('snippet', '')}"
        blob = f"{title_snip} {src.get('extracted_text', '')}".lower()
        matched_count = sum(1 for t in terms if t in blob)
        # Drop completely off-topic hits (like generic dictionary/disambiguation articles) when domain entity terms don't appear
        if (
            len(terms) >= 2
            and matched_count == 0
            and src.get('provider') not in (
                'url_direct', 'open_meteo', 'frankfurter', 'coingecko', 'yahoo_finance',
                'google_grounding', 'feedparser_rss', 'bing_news_rss', 'cricinfo_rss', 'espn_scoreboard', 'bbc_sport_rss',
            )
        ):
            continue

        overlap = matched_count / max(1, len(terms)) if terms else 0.3
        freshness_bonus = _freshness_adjustment(src.get('published_at', ''), title_snip, now_utc, intent)
        content_bonus = 0.14 if src.get('extracted_text') else (0.06 if len(str(src.get('snippet') or '')) >= 45 else -0.22)
        provider_bonus = (
            0.35 if src.get('provider') in ('open_meteo', 'frankfurter', 'coingecko', 'yahoo_finance', 'cricinfo_rss', 'espn_scoreboard')
            else (0.18 if src.get('provider') in ('ddgs_news', 'feedparser_rss', 'bing_news_rss', 'bbc_sport_rss') else (0.12 if src.get('provider') == 'google_grounding' else (0.10 if src.get('provider') == 'url_direct' else 0.0)))
        )
        live_bonus = 0.38 if _LIVE_DATA_RE.search(title_snip) else 0.0
        preview_penalty = -0.35 if (intent == 'sports' and not wants_preview and _PREMATCH_NOISE_RE.search(title_snip)) else 0.0
        dict_penalty = -0.6 if (is_dict and not wants_definition) else 0.0
        score = (src.get('credibility_score', 0.55) * 0.30) + (overlap * 0.42) + freshness_bonus + content_bonus + provider_bonus + live_bonus + preview_penalty + dict_penalty
        enriched = {**src, 'canonical_url': canon, 'relevance_score': round(score, 3)}

        existing = by_canon.get(canon)
        if not existing:
            by_canon[canon] = enriched
        else:
            # Merge richer text/metadata when duplicate URL appears across providers
            if len(enriched.get('extracted_text', '')) > len(existing.get('extracted_text', '')):
                existing['extracted_text'] = enriched['extracted_text']
            if len(enriched.get('snippet', '')) > len(existing.get('snippet', '')):
                existing['snippet'] = enriched['snippet']
            if enriched.get('published_at') and not existing.get('published_at'):
                existing['published_at'] = enriched['published_at']
            if enriched.get('thumbnail_url') and not existing.get('thumbnail_url'):
                existing['thumbnail_url'] = enriched['thumbnail_url']
            if enriched.get('publisher') and not existing.get('publisher'):
                existing['publisher'] = enriched['publisher']
            if enriched.get('relevance_score', 0) > existing.get('relevance_score', 0):
                existing['relevance_score'] = enriched['relevance_score']
            existing['multi_provider_confirmed'] = True

    ranked = sorted(by_canon.values(), key=lambda x: x.get('relevance_score', 0), reverse=True)
    # Assign 1-based citation indexes & content deduplication via snippet prefix fingerprint
    final: list[dict[str, Any]] = []
    seen_fingerprints = set()
    for item in ranked:
        fp_src = (item.get('extracted_text') or item.get('snippet') or item.get('title') or '')[:140].lower()
        fp = hashlib.sha256(fp_src.encode('utf-8', errors='ignore')).hexdigest()[:16] if len(fp_src) > 40 else item['canonical_url']
        if fp in seen_fingerprints:
            continue
        seen_fingerprints.add(fp)
        item['index'] = len(final) + 1
        final.append(item)
        if len(final) >= max_results:
            break
    return final


def deduplicated_cached_search(cache_key: str, ttl_seconds: int, fn):
    cached = _cache_get(cache_key)
    if cached is not None:
        return {**cached, 'cache_hit': True}

    leader = False
    with _INFLIGHT_LOCK:
        evt = _INFLIGHT_EVENTS.get(cache_key)
        if evt is None:
            evt = threading.Event()
            _INFLIGHT_EVENTS[cache_key] = evt
            leader = True

    if not leader:
        evt.wait(timeout=18.0)
        with _INFLIGHT_LOCK:
            res = _INFLIGHT_RESULTS.get(cache_key)
        if res is not None:
            return {**res, 'cache_hit': True}
        return fn()

    try:
        res = fn()
        _cache_set(cache_key, res, ttl_seconds)
        with _INFLIGHT_LOCK:
            _INFLIGHT_RESULTS[cache_key] = res
        return {**res, 'cache_hit': False}
    finally:
        with _INFLIGHT_LOCK:
            _INFLIGHT_EVENTS.pop(cache_key, None)
            # Clean up old shared inflight result gently after waking waiters
            if len(_INFLIGHT_RESULTS) > 32:
                _INFLIGHT_RESULTS.clear()
        evt.set()
