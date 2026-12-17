import os
import threading
import time
from typing import Any


def _env_bool(name: str, default: bool) -> bool:
    raw = os.getenv(name)
    if raw is None or not str(raw).strip():
        return default
    return str(raw).strip().lower() in ('1', 'true', 'yes', 'on')


def _env_int(name: str, default: int, lo: int, hi: int) -> int:
    try:
        val = int(os.getenv(name, str(default)).strip())
        return max(lo, min(hi, val))
    except (TypeError, ValueError):
        return default


def get_search_config() -> dict[str, Any]:
    enable_web = _env_bool('ENABLE_WEB_SEARCH', True)
    enable_auto = _env_bool('ENABLE_AUTO_SEARCH', True)
    enable_rewriting = _env_bool('ENABLE_QUERY_REWRITING', True)
    enable_spell = _env_bool('ENABLE_SPELL_CORRECTION', True)
    enable_semantic = _env_bool('ENABLE_SEMANTIC_ROUTING', True)
    enable_grounding = _env_bool('ENABLE_GOOGLE_GROUNDING', True)
    enable_ddgs = _env_bool('ENABLE_DDGS_FALLBACK', True)
    enable_url = _env_bool('ENABLE_URL_ANALYSIS', True)
    enable_citations = _env_bool('ENABLE_SOURCE_CITATIONS', True)
    enable_validation = _env_bool('ENABLE_SOURCE_VALIDATION', True)
    enable_freshness = _env_bool('ENABLE_FRESHNESS_FILTER', True)
    enable_retry = _env_bool('ENABLE_SEARCH_RETRY', True)
    enable_multilingual = _env_bool('ENABLE_MULTILINGUAL_SEARCH', True)
    enable_paid = _env_bool('ENABLE_PAID_APIS', False)

    default_mode = os.getenv('SEARCH_MODE', 'auto').strip().lower()
    if default_mode not in ('auto', 'always', 'off'):
        default_mode = 'auto'

    try:
        from apps.analytics.models import PlatformSettings
        ps = PlatformSettings.objects.order_by('id').first()
        if ps:
            if hasattr(ps, 'feature_web_search') and not ps.feature_web_search:
                enable_web = False
            if hasattr(ps, 'default_search_mode') and ps.default_search_mode in ('auto', 'always', 'off'):
                default_mode = ps.default_search_mode
    except Exception:
        pass

    gemini_ready = bool(os.getenv('GEMINI_API_KEY', '').strip()) and os.getenv('CONFIRM_GEMINI_FREE', 'false').lower() == 'true'
    tavily_ready = bool(os.getenv('TAVILY_API_KEY', '').strip()) and not enable_paid

    return {
        'enable_web_search': enable_web,
        'enable_auto_search': enable_auto,
        'enable_query_rewriting': enable_rewriting,
        'enable_spell_correction': enable_spell,
        'enable_semantic_routing': enable_semantic,
        'enable_google_grounding': enable_grounding and gemini_ready,
        'enable_ddgs': enable_ddgs,
        'enable_url_analysis': enable_url,
        'enable_source_citations': enable_citations,
        'enable_source_validation': enable_validation,
        'enable_freshness_filter': enable_freshness,
        'enable_search_retry': enable_retry,
        'enable_multilingual_search': enable_multilingual,
        'enable_paid_apis': enable_paid,
        'default_search_mode': default_mode if enable_web else 'off',
        'max_results': _env_int('SEARCH_MAX_RESULTS', 10, 2, 15),
        'max_retries': _env_int('SEARCH_MAX_RETRIES', 2, 0, 3),
        'parallel_queries': _env_int('SEARCH_PARALLEL_QUERIES', 3, 1, 5),
        'timeout_seconds': _env_int('SEARCH_TIMEOUT_SECONDS', 15, 4, 30),
        'cache_ttl_seconds': _env_int('SEARCH_CACHE_TTL', 120, 15, 3600),
        'tavily_configured': tavily_ready,
        'google_grounding_configured': gemini_ready and enable_grounding,
        'daily_google_grounding_free_limit': _env_int('GOOGLE_GROUNDING_DAILY_LIMIT', 450, 10, 5000),
        'daily_tavily_free_limit': _env_int('TAVILY_DAILY_LIMIT', 30, 1, 500),
        'user_per_minute_limit': _env_int('SEARCH_USER_RPM', 12, 2, 60),
    }


_CB_LOCK = threading.Lock()
_CIRCUITS: dict[str, dict[str, Any]] = {}


def is_circuit_open(provider: str) -> bool:
    now = time.time()
    with _CB_LOCK:
        st = _CIRCUITS.get(provider)
        if not st:
            return False
        if st.get('open_until', 0.0) > now:
            return True
        if st.get('open_until', 0.0) > 0:
            st['open_until'] = 0.0
            st['failures'] = 0
        return False


def record_provider_outcome(provider: str, ok: bool, error: str = '', cooldown_override: int = 0):
    now = time.time()
    with _CB_LOCK:
        st = _CIRCUITS.setdefault(provider, {
            'failures': 0,
            'open_until': 0.0,
            'last_error': '',
            'last_ok_at': 0.0,
            'total_ok': 0,
            'total_err': 0,
        })
        if ok:
            st['failures'] = 0
            st['open_until'] = 0.0
            st['last_error'] = ''
            st['last_ok_at'] = now
            st['total_ok'] += 1
        else:
            st['failures'] += 1
            st['total_err'] += 1
            st['last_error'] = str(error)[:180]
            if cooldown_override > 0:
                st['open_until'] = now + float(cooldown_override)
            elif st['failures'] >= 3:
                st['open_until'] = now + 60.0


def get_circuit_snapshots() -> dict[str, dict[str, Any]]:
    now = time.time()
    with _CB_LOCK:
        out = {}
        for k, v in _CIRCUITS.items():
            open_rem = max(0, int(v.get('open_until', 0.0) - now))
            out[k] = {
                'state': 'open' if open_rem > 0 else 'closed',
                'cooldown_seconds': open_rem,
                'consecutive_failures': v.get('failures', 0),
                'last_error': v.get('last_error', ''),
                'total_ok': v.get('total_ok', 0),
                'total_err': v.get('total_err', 0),
            }
        return out
