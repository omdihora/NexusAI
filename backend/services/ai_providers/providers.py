from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from email.utils import parsedate_to_datetime
import json
import os
import random
import re
import threading
import time
import requests
from django.utils import timezone
from apps.analytics.models import APIUsageRecord, ProviderModelHealth

_CACHE_LOCK = threading.Lock()
_CACHE = {
    'openrouter': (None, 0.0),
    'groq': (None, 0.0),
    'gemini': (None, 0.0),
    'sambanova': (None, 0.0),
    'nvidia': (None, 0.0),
    'ollama': (None, 0.0),
}
_MEM_HEALTH_LOCK = threading.Lock()
_MEM_HEALTH: dict[tuple[str, str], dict] = {}
_QUOTA_CACHE: dict[str, tuple[dict, float]] = {}

_DISCOVERY_TTL = 600
_TRANSIENT_COOLDOWN_SECONDS = 45
_RATE_LIMIT_COOLDOWN_SECONDS = 60

PROVIDERS = {
    'openrouter': {
        'name': 'OpenRouter',
        'url': 'https://openrouter.ai/api/v1/chat/completions',
        'models_url': 'https://openrouter.ai/api/v1/models',
        'key_check_url': 'https://openrouter.ai/api/v1/key',
        'key_env': 'OPENROUTER_API_KEY',
        'default_model': 'openrouter/free',
        'description': 'Automatic routing across verified zero-cost OpenRouter models.',
        'requires_confirm': False,
    },
    'groq': {
        'name': 'Groq',
        'url': 'https://api.groq.com/openai/v1/chat/completions',
        'models_url': 'https://api.groq.com/openai/v1/models',
        'key_env': 'GROQ_API_KEY',
        'default_model': 'qwen/qwen3.8-27b',
        'description': 'High-speed LPU inference on Groq free tier.',
        'requires_confirm': True,
        'confirm_env': 'CONFIRM_GROQ_FREE',
    },
    'gemini': {
        'name': 'Google Gemini',
        'url': 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
        'models_url': 'https://generativelanguage.googleapis.com/v1beta/models',
        'key_env': 'GEMINI_API_KEY',
        'default_model': 'gemini-2.5-flash',
        'description': 'Google Gen AI SDK & Gemini free-tier models.',
        'requires_confirm': True,
        'confirm_env': 'CONFIRM_GEMINI_FREE',
    },
    'nvidia': {
        'name': 'NVIDIA NIM',
        'url': 'https://integrate.api.nvidia.com/v1/chat/completions',
        'models_url': 'https://integrate.api.nvidia.com/v1/models',
        'key_env': 'NVIDIA_API_KEY',
        'default_model': 'qwen/qwen4-35b-a3b',
        'description': 'NVIDIA NIM developer free-credit endpoint.',
        'requires_confirm': True,
        'confirm_env': 'CONFIRM_NVIDIA_FREE',
    },
    'sambanova': {
        'name': 'SambaNova',
        'url': 'https://api.sambanova.ai/v1/chat/completions',
        'models_url': 'https://api.sambanova.ai/v1/models',
        'key_env': 'SAMBANOVA_API_KEY',
        'default_model': 'GLM-5.3',
        'description': 'SambaNova Cloud (requires active free balance or billing plan).',
        'requires_confirm': True,
        'confirm_env': 'CONFIRM_SAMBANOVA_FREE',
    },
    'ollama': {
        'name': 'Ollama (Local)',
        'url': os.getenv('OLLAMA_BASE_URL', 'http://localhost:11434').rstrip('/') + '/v1/chat/completions',
        'default_model': 'llama3.2',
        'description': '100% local private models served by Ollama on your computer.',
        'requires_confirm': False,
    },
}

STATIC_FREE_MODELS = {
    'openrouter': [
        {
            'id': 'openrouter/free',
            'provider': 'openrouter',
            'name': 'OpenRouter · Free Router',
            'description': 'Routes automatically to healthy zero-cost OpenRouter models.',
            'capabilities': ['general', 'coding', 'reasoning', 'writing', 'multilingual'],
            'context_window': 200000,
            'supports_streaming': True,
            'supports_multimodal': True,
            'supports_tools': True,
            'free_tier': True,
        },
        {
            'id': 'z-ai/glm-5.3:free',
            'provider': 'openrouter',
            'name': 'OpenRouter · GLM-5.3 (free)',
            'description': 'Zero-cost GLM-5.3 reasoning, coding, and multilingual model.',
            'capabilities': ['general', 'coding', 'reasoning', 'multilingual'],
            'context_window': 1048576,
            'supports_streaming': True,
            'supports_multimodal': False,
            'supports_tools': True,
            'free_tier': True,
        },
        {
            'id': 'nvidia/nemotron-3.5-lightning:free',
            'provider': 'openrouter',
            'name': 'OpenRouter · Nemotron 3.5 Lightning (free)',
            'description': 'Fast zero-cost NVIDIA Nemotron 3.5 chat & tool-calling model.',
            'capabilities': ['general', 'coding', 'writing', 'multilingual'],
            'context_window': 1000000,
            'supports_streaming': True,
            'supports_multimodal': False,
            'supports_tools': True,
            'free_tier': True,
        },
        {
            'id': 'nvidia/nemotron-3.5-super-vl:free',
            'provider': 'openrouter',
            'name': 'OpenRouter · Nemotron 3.5 Super VL (free)',
            'description': 'Zero-cost vision & long-context reasoning model.',
            'capabilities': ['general', 'reasoning', 'multimodal', 'document_analysis'],
            'context_window': 1000000,
            'supports_streaming': True,
            'supports_multimodal': True,
            'supports_tools': False,
            'free_tier': True,
        },
        {
            'id': 'nvidia/nemotron-3-ultra-550b-a55b:free',
            'provider': 'openrouter',
            'name': 'OpenRouter · Nemotron 3 Ultra 550B (free)',
            'description': 'Frontier-scale zero-cost open-weights reasoning model.',
            'capabilities': ['general', 'coding', 'reasoning', 'math', 'research'],
            'context_window': 1000000,
            'supports_streaming': True,
            'supports_multimodal': False,
            'supports_tools': False,
            'free_tier': True,
        },
        {
            'id': 'recursive/flint-v1.1:free',
            'provider': 'openrouter',
            'name': 'OpenRouter · Flint 1.1 (free)',
            'description': 'Zero-cost fast structured chat & coding model.',
            'capabilities': ['general', 'coding', 'reasoning'],
            'context_window': 262144,
            'supports_streaming': True,
            'supports_multimodal': False,
            'supports_tools': False,
            'free_tier': True,
        },
    ],
    'groq': [
        {
            'id': 'qwen/qwen3.8-27b',
            'provider': 'groq',
            'name': 'Groq · qwen/qwen3.8-27b',
            'description': 'Fast Qwen 3.8 27B chat, coding, and multilingual model on LPU.',
            'capabilities': ['general', 'coding', 'writing', 'multilingual', 'translation'],
            'context_window': 131072,
            'supports_streaming': True,
            'supports_multimodal': False,
            'supports_tools': True,
            'free_tier': True,
        },
        {
            'id': 'openai/gpt-oss-20b',
            'provider': 'groq',
            'name': 'Groq · openai/gpt-oss-20b',
            'description': 'Fast open-weights reasoning and general chat model.',
            'capabilities': ['general', 'coding', 'reasoning', 'math'],
            'context_window': 131072,
            'supports_streaming': True,
            'supports_multimodal': False,
            'supports_tools': True,
            'free_tier': True,
        },
        {
            'id': 'openai/gpt-oss-120b',
            'provider': 'groq',
            'name': 'Groq · openai/gpt-oss-120b',
            'description': 'Large open-weights reasoning, synthesis, and multilingual model.',
            'capabilities': ['general', 'coding', 'reasoning', 'research', 'multilingual'],
            'context_window': 131072,
            'supports_streaming': True,
            'supports_multimodal': False,
            'supports_tools': True,
            'free_tier': True,
        },
    ],
    'gemini': [
        {
            'id': 'gemini-2.5-flash-lite',
            'provider': 'gemini',
            'name': 'Gemini · gemini-2.5-flash-lite',
            'description': 'Fast Google Flash-Lite model with native Search Grounding where project-eligible.',
            'capabilities': ['general', 'summarization', 'multilingual', 'research', 'multimodal'],
            'context_window': 1048576,
            'supports_streaming': True,
            'supports_multimodal': True,
            'supports_tools': True,
            'free_tier': True,
        },
        {
            'id': 'gemini-3.5-flash-lite',
            'provider': 'gemini',
            'name': 'Gemini · gemini-3.5-flash-lite',
            'description': 'Low-latency Google free-tier Flash Lite multilingual & document model.',
            'capabilities': ['general', 'summarization', 'document_analysis', 'writing', 'multilingual', 'multimodal'],
            'context_window': 1048576,
            'supports_streaming': True,
            'supports_multimodal': True,
            'supports_tools': True,
            'free_tier': True,
        },
        {
            'id': 'gemini-2.5-flash',
            'provider': 'gemini',
            'name': 'Gemini · gemini-2.5-flash',
            'description': 'Balanced Google free-tier reasoning, vision & multilingual model.',
            'capabilities': ['coding', 'reasoning', 'math', 'research', 'general', 'multilingual', 'translation', 'multimodal'],
            'context_window': 1048576,
            'supports_streaming': True,
            'supports_multimodal': True,
            'supports_tools': True,
            'free_tier': True,
        },
        {
            'id': 'gemini-3.5-flash',
            'provider': 'gemini',
            'name': 'Gemini · gemini-3.5-flash',
            'description': 'Gemini 3.5 Flash high-accuracy reasoning, math & multimodal model.',
            'capabilities': ['general', 'coding', 'reasoning', 'math', 'multilingual', 'multimodal'],
            'context_window': 1048576,
            'supports_streaming': True,
            'supports_multimodal': True,
            'supports_tools': True,
            'free_tier': True,
        },
    ],
    'nvidia': [
        {
            'id': 'qwen/qwen4-35b-a3b',
            'provider': 'nvidia',
            'name': 'NVIDIA · Qwen4 35B A3B',
            'description': 'Fast Qwen4 35B MoE chat, coding & multilingual model on NVIDIA NIM.',
            'capabilities': ['general', 'coding', 'reasoning', 'research', 'multilingual'],
            'context_window': 131072,
            'supports_streaming': True,
            'supports_multimodal': False,
            'supports_tools': True,
            'free_tier': True,
        },
        {
            'id': 'nvidia/nemotron-3.5-lightning-30b-a3b',
            'provider': 'nvidia',
            'name': 'NVIDIA · Nemotron 3.5 Lightning 30B',
            'description': 'High-throughput NVIDIA Nemotron 3.5 instruction & coding model.',
            'capabilities': ['general', 'coding', 'writing', 'multilingual'],
            'context_window': 131072,
            'supports_streaming': True,
            'supports_multimodal': False,
            'supports_tools': True,
            'free_tier': True,
        },
        {
            'id': 'nvidia/nemotron-3.5-super-vl-120b-a12b',
            'provider': 'nvidia',
            'name': 'NVIDIA · Nemotron 3.5 Super VL 120B',
            'description': 'Large NVIDIA Nemotron reasoning & vision-language model.',
            'capabilities': ['general', 'reasoning', 'research', 'multimodal'],
            'context_window': 131072,
            'supports_streaming': True,
            'supports_multimodal': True,
            'supports_tools': False,
            'free_tier': True,
        },
        {
            'id': 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning',
            'provider': 'nvidia',
            'name': 'NVIDIA · Nemotron 3 Nano Omni Reasoning',
            'description': 'NVIDIA Nemotron reasoning & math model.',
            'capabilities': ['general', 'reasoning', 'math', 'coding'],
            'context_window': 131072,
            'supports_streaming': True,
            'supports_multimodal': True,
            'supports_tools': True,
            'free_tier': True,
        },
    ],
    'sambanova': [
        {
            'id': 'GLM-5.3',
            'provider': 'sambanova',
            'name': 'SambaNova · GLM-5.3',
            'description': 'GLM 5.3 served on SambaNova Cloud.',
            'capabilities': ['general', 'coding', 'reasoning'],
            'context_window': 128000,
            'supports_streaming': True,
            'supports_multimodal': False,
            'supports_tools': False,
            'free_tier': True,
        },
    ],
}

_STATIC_BY_KEY = {
    (pid, m['id']): m
    for pid, mlist in STATIC_FREE_MODELS.items()
    for m in mlist
}

_GROQ_NON_CHAT_RE = re.compile(r'(?:whisper|orpheus|prompt-guard|safeguard|allam-)', re.I)
_NVIDIA_NON_CHAT_RE = re.compile(r'(?:embed|rerank|nvclip|gliner|pii|guard|topic-control|detector|nemoretriever|starcoder2|ising-calibration|riva-translate|google/gemma-3-)', re.I)
_GEMINI_NON_CHAT_RE = re.compile(r'(?:tts|image|nano-banana|lyria|transcribe|robotics|computer-use|antigravity|embedding|aqa)', re.I)
_OPENROUTER_NON_CHAT_RE = re.compile(r'(?:toolcall|lyria-)', re.I)
_REASONING_MODEL_RE = re.compile(r'(?:gpt-oss|reasoning|glm-5|nemotron-3-ultra|deepseek-r)', re.I)


def mask_api_key(key: str) -> str:
    raw = str(key or '').strip()
    if not raw:
        return 'Not configured'
    if len(raw) <= 10:
        return f'{raw[:2]}••••{raw[-2:]}' if len(raw) > 4 else '••••'
    return f'{raw[:6]}••••{raw[-4:]}'


def _is_test_placeholder_key(key: str) -> bool:
    low = str(key or '').strip().lower()
    return not low or low.endswith('-test') or low in ('test', 'dummy', 'fake')


def is_provider_enabled(provider_id: str) -> tuple[bool, str]:
    if provider_id == 'ollama':
        models = _fetch_ollama_models()
        if models:
            return True, 'Local Ollama detected'
        return False, 'Ollama not running locally'
    cfg = PROVIDERS.get(provider_id)
    if not cfg:
        return False, 'Unknown provider'
    key = os.getenv(cfg['key_env'], '').strip()
    if not key:
        return False, f"Missing {cfg['key_env']}"
    if cfg.get('requires_confirm'):
        if os.getenv(cfg['confirm_env'], 'false').lower() != 'true':
            return False, f"Set {cfg['confirm_env']}=true after confirming free tier"
    return True, 'Configured'


def _parse_retry_after(header_val: str | None, body_text: str = '') -> int:
    if header_val:
        val = str(header_val).strip()
        if val.isdigit():
            return max(1, min(300, int(val)))
        try:
            dt = parsedate_to_datetime(val)
            delta = int(dt.timestamp() - time.time())
            if delta > 0:
                return min(300, delta)
        except Exception:
            pass
    m = re.search(r'retry\s+(?:in|after)\s+(\d+(?:\.\d+)?)\s*(?:s|sec|seconds?)', str(body_text or ''), re.I)
    if m:
        return max(1, min(300, int(float(m.group(1)))))
    return 0


def classify_api_error(
    status_code: int,
    resp_text: str = '',
    retry_after_header: str | None = None,
    exc: Exception | None = None,
) -> dict:
    body = str(resp_text or '')
    low = body.lower()
    retry_secs = _parse_retry_after(retry_after_header, body)

    if exc is not None and status_code == 0:
        if isinstance(exc, requests.Timeout) or 'timed out' in str(exc).lower() or 'timeout' in str(exc).lower():
            return {
                'category': 'timeout',
                'message': 'Upstream AI provider timed out. Trying next available free model if enabled.',
                'retryable': True,
                'disable_model': False,
                'cooldown_seconds': _TRANSIENT_COOLDOWN_SECONDS,
                'retry_after': 0,
            }
        return {
            'category': 'network_error',
            'message': 'Network error reaching AI provider. No paid fallback was used.',
            'retryable': True,
            'disable_model': False,
            'cooldown_seconds': _TRANSIENT_COOLDOWN_SECONDS,
            'retry_after': 0,
        }

    if status_code == 401 or 'invalid_api_key' in low or 'incorrect api key' in low or 'api key not valid' in low:
        return {
            'category': 'invalid_credentials',
            'message': f'Provider authentication failed (HTTP {status_code}). Check your API key in backend/.env.',
            'retryable': False,
            'disable_model': True,
            'cooldown_seconds': 300,
            'retry_after': 0,
        }

    if status_code == 403 or 'permission_denied' in low:
        return {
            'category': 'permission_denied',
            'message': f'Provider access forbidden (HTTP {status_code}). Check API key permissions.',
            'retryable': False,
            'disable_model': False,
            'cooldown_seconds': 180,
            'retry_after': 0,
        }

    if status_code == 402 or 'payment_method_required' in low or 'insufficient_quota' in low or 'balance_units":0' in low or 'credit balance' in low:
        return {
            'category': 'insufficient_credits',
            'message': 'Provider requires billing / has 0 free balance (HTTP 402). Blocked by zero-cost policy.',
            'retryable': False,
            'disable_model': True,
            'cooldown_seconds': 1800,
            'retry_after': 0,
        }

    if status_code in (404, 410) or 'no longer available' in low or 'end of life' in low or 'model_not_found' in low:
        return {
            'category': 'unsupported_model',
            'message': f'Model is deprecated or unsupported on this endpoint (HTTP {status_code}). Disabled until next discovery.',
            'retryable': False,
            'disable_model': True,
            'cooldown_seconds': 1800,
            'retry_after': 0,
        }

    if status_code == 400:
        return {
            'category': 'invalid_request',
            'message': 'Model rejected request parameters or requires unsupported tool schema (HTTP 400).',
            'retryable': False,
            'disable_model': 'toolcall' in low or "requires a non-empty 'tools'" in low,
            'cooldown_seconds': 900 if 'tools' in low else 0,
            'retry_after': 0,
        }

    if status_code == 429 or 'resource_exhausted' in low or 'rate limit' in low or 'temporarily rate-limited' in low:
        cd = retry_secs or _RATE_LIMIT_COOLDOWN_SECONDS
        hint = f' Retry in ~{retry_secs}s.' if retry_secs else ' Wait briefly or switch to another free provider.'
        return {
            'category': 'rate_limit',
            'message': f'Free-tier rate limit or quota reached (HTTP 429).{hint} No paid fallback was used.',
            'retryable': retry_secs > 0 and retry_secs <= 2,
            'disable_model': False,
            'cooldown_seconds': cd,
            'retry_after': retry_secs,
        }

    if status_code in (500, 502, 503, 504):
        no_cap = 'no serving capacity' in low or 'model_no_serving_capacity' in low
        return {
            'category': 'server_error',
            'message': f'Upstream provider temporarily unavailable (HTTP {status_code}). No paid fallback was used.',
            'retryable': not no_cap,
            'disable_model': False,
            'cooldown_seconds': 180 if no_cap else _TRANSIENT_COOLDOWN_SECONDS,
            'retry_after': 0,
        }

    return {
        'category': 'provider_error',
        'message': f'Provider unavailable (HTTP {status_code}). No paid fallback was used.',
        'retryable': False,
        'disable_model': False,
        'cooldown_seconds': 30,
        'retry_after': 0,
    }


def _format_provider_error(status_code: int, resp_text: str) -> str:
    return classify_api_error(status_code, resp_text)['message']


def _sanitize_error_snippet(raw: str) -> str:
    s = str(raw or '').strip()
    # Scrub any Bearer token or key-like query strings defensively
    s = re.sub(r'Bearer\s+[A-Za-z0-9._\-]+', 'Bearer [REDACTED]', s, flags=re.I)
    s = re.sub(r'([?&]key=)[^&\s]+', r'\1[REDACTED]', s, flags=re.I)
    return s[:240]


def _get_mem_health(provider: str, model_id: str) -> dict | None:
    with _MEM_HEALTH_LOCK:
        return dict(_MEM_HEALTH[(provider, model_id)]) if (provider, model_id) in _MEM_HEALTH else None


def _is_model_blocked(provider: str, model_id: str) -> tuple[bool, str]:
    now_ts = time.time()
    mem = _get_mem_health(provider, model_id)
    if mem:
        if not mem.get('available_for_selection', True):
            return True, mem.get('last_error') or mem.get('status') or 'unavailable'
        if float(mem.get('circuit_open_until_ts') or 0) > now_ts:
            return True, mem.get('last_error') or 'circuit open'
        if float(mem.get('retry_after_until_ts') or 0) > now_ts:
            return True, mem.get('last_error') or 'rate limited'
    return False, ''


def _sync_health_from_db():
    try:
        now = timezone.now()
        rows = ProviderModelHealth.objects.all()
        with _MEM_HEALTH_LOCK:
            for row in rows:
                _MEM_HEALTH[(row.provider, row.model_id)] = {
                    'status': row.status,
                    'available_for_selection': row.available_for_selection,
                    'last_error': row.last_error,
                    'circuit_open_until_ts': row.circuit_open_until.timestamp() if (row.circuit_open_until and row.circuit_open_until > now) else 0.0,
                    'retry_after_until_ts': row.retry_after_until.timestamp() if (row.retry_after_until and row.retry_after_until > now) else 0.0,
                    'consecutive_failures': row.consecutive_failures,
                    'last_latency_ms': row.last_latency_ms,
                }
    except Exception:
        pass


def record_model_outcome(
    provider: str,
    model_id: str,
    *,
    success: bool,
    latency_ms: int = 0,
    error_category: str = '',
    error_message: str = '',
    disable_model: bool = False,
    cooldown_seconds: int = 0,
    meta: dict | None = None,
    quota_info: dict | None = None,
    mark_checked: bool = False,
):
    if not provider or not model_id:
        return
    now = timezone.now()
    now_ts = time.time()
    clean_err = _sanitize_error_snippet(error_message)

    if success:
        status = 'operational'
        avail = True
        consec = 0
        retry_until = None
        circuit_until = None
    else:
        avail = not disable_model
        prev = _get_mem_health(provider, model_id) or {}
        consec = int(prev.get('consecutive_failures') or 0) + 1
        if error_category == 'insufficient_credits':
            status = 'quota_exhausted'
        elif error_category == 'invalid_credentials':
            status = 'unauthorized'
        elif error_category == 'unsupported_model':
            status = 'deprecated'
        elif error_category == 'rate_limit':
            status = 'rate_limited'
        elif disable_model:
            status = 'unavailable'
        else:
            status = 'degraded'
        retry_until = (now + timedelta(seconds=cooldown_seconds)) if (error_category == 'rate_limit' and cooldown_seconds > 0) else None
        open_circuit = consec >= 3 or cooldown_seconds >= 120
        circuit_until = (now + timedelta(seconds=max(cooldown_seconds, _TRANSIENT_COOLDOWN_SECONDS))) if open_circuit else None

    with _MEM_HEALTH_LOCK:
        _MEM_HEALTH[(provider, model_id)] = {
            'status': status,
            'available_for_selection': avail,
            'last_error': '' if success else clean_err,
            'circuit_open_until_ts': circuit_until.timestamp() if circuit_until else 0.0,
            'retry_after_until_ts': retry_until.timestamp() if retry_until else 0.0,
            'consecutive_failures': consec,
            'last_latency_ms': int(latency_ms or 0),
        }

    try:
        obj, _ = ProviderModelHealth.objects.get_or_create(
            provider=provider[:32],
            model_id=model_id[:160],
            defaults={
                'display_name': (meta or {}).get('name', f'{provider} · {model_id}')[:180],
                'free_tier': True,
                'context_window': (meta or {}).get('context_window'),
                'capabilities': (meta or {}).get('capabilities') or ['general'],
                'supports_streaming': bool((meta or {}).get('supports_streaming', True)),
                'supports_multimodal': bool((meta or {}).get('supports_multimodal', False)),
                'supports_tools': bool((meta or {}).get('supports_tools', False)),
            },
        )
        obj.status = status
        obj.available_for_selection = avail
        obj.last_latency_ms = max(0, int(latency_ms or 0))
        if mark_checked:
            obj.last_checked_at = now
        if meta:
            if meta.get('name'):
                obj.display_name = str(meta['name'])[:180]
            if meta.get('context_window'):
                obj.context_window = int(meta['context_window'])
            if meta.get('capabilities'):
                obj.capabilities = list(meta['capabilities'])
            if 'supports_streaming' in meta:
                obj.supports_streaming = bool(meta['supports_streaming'])
            if 'supports_multimodal' in meta:
                obj.supports_multimodal = bool(meta['supports_multimodal'])
            if 'supports_tools' in meta:
                obj.supports_tools = bool(meta['supports_tools'])
        if quota_info:
            obj.quota_info = quota_info
        if success:
            obj.error_category = ''
            obj.last_error = ''
            obj.consecutive_failures = 0
            obj.success_count += 1
            obj.retry_after_until = None
            obj.circuit_open_until = None
            obj.last_success_at = now
            if not obj.last_checked_at:
                obj.last_checked_at = now
        else:
            obj.error_category = error_category[:32]
            obj.last_error = clean_err[:255]
            obj.consecutive_failures = consec
            obj.failure_count += 1
            obj.retry_after_until = retry_until
            obj.circuit_open_until = circuit_until
        obj.save()
    except Exception:
        pass


def _infer_capabilities(mid: str, input_mods: list[str] | None = None, supported_params: list[str] | None = None) -> dict:
    low = str(mid or '').lower()
    in_mods = [str(x).lower() for x in (input_mods or [])]
    params = [str(x).lower() for x in (supported_params or [])]
    caps = ['general', 'multilingual']
    if any(k in low for k in ('qwen', 'coder', 'flash', 'gpt-oss', 'glm', 'flint', 'nemotron')):
        caps.append('coding')
    if any(k in low for k in ('reasoning', 'pro', 'ultra', 'gpt-oss', 'glm', 'flash', 'qwen4')):
        caps.append('reasoning')
    if any(k in low for k in ('120b', 'ultra', 'flash', 'qwen4', 'glm')):
        caps.append('research')
    if 'math' not in caps and ('reasoning' in caps):
        caps.append('math')
    multimodal = ('image' in in_mods) or ('video' in in_mods) or ('-vl' in low) or ('omni' in low) or ('gemini-' in low)
    if multimodal and 'multimodal' not in caps:
        caps.append('multimodal')
    tools = ('tools' in params) or ('gemini-' in low) or ('qwen' in low) or ('gpt-oss' in low) or ('lightning' in low)
    return {
        'capabilities': caps,
        'supports_streaming': True,
        'supports_multimodal': multimodal,
        'supports_tools': tools,
    }


def _fetch_openrouter_key_quota(key: str) -> dict:
    cached, ts = _QUOTA_CACHE.get('openrouter', ({}, 0.0))
    now = time.time()
    if cached and (now - ts) < 300:
        return cached
    if _is_test_placeholder_key(key):
        return {}
    try:
        r = requests.get(
            PROVIDERS['openrouter']['key_check_url'],
            headers={'Authorization': f'Bearer {key}'},
            timeout=4,
        )
        if r.status_code == 200:
            data = (r.json() or {}).get('data') or {}
            info = {
                'is_free_tier': bool(data.get('is_free_tier', True)),
                'limit': data.get('limit'),
                'limit_remaining': data.get('limit_remaining'),
                'usage': data.get('usage'),
                'rate_limit': data.get('rate_limit'),
            }
            _QUOTA_CACHE['openrouter'] = (info, now)
            return info
    except Exception:
        pass
    return cached or {}


def _discover_openrouter_models(force_refresh: bool = False) -> list[dict]:
    with _CACHE_LOCK:
        cached, ts = _CACHE['openrouter']
        now = time.time()
        if not force_refresh and cached is not None and (now - ts) < _DISCOVERY_TTL:
            return cached

    models = list(STATIC_FREE_MODELS['openrouter'])
    key = os.getenv('OPENROUTER_API_KEY', '').strip()
    if key and not _is_test_placeholder_key(key):
        try:
            resp = requests.get(
                PROVIDERS['openrouter']['models_url'],
                headers={'Authorization': f'Bearer {key}'},
                timeout=4,
            )
            if resp.status_code == 200:
                live_free = []
                for item in resp.json().get('data', []):
                    pricing = item.get('pricing') or {}
                    mid = str(item.get('id') or '').strip()
                    if not mid or _OPENROUTER_NON_CHAT_RE.search(mid):
                        continue
                    if mid != 'openrouter/free' and (str(pricing.get('prompt')) != '0' or str(pricing.get('completion')) != '0'):
                        continue
                    arch = item.get('architecture') or {}
                    out_mods = [str(x).lower() for x in (arch.get('output_modalities') or ['text'])]
                    if 'text' not in out_mods:
                        continue
                    in_mods = arch.get('input_modalities') or ['text']
                    params = item.get('supported_parameters') or []
                    inferred = _infer_capabilities(mid, in_mods, params)
                    preset = _STATIC_BY_KEY.get(('openrouter', mid), {})
                    live_free.append({
                        'id': mid,
                        'provider': 'openrouter',
                        'name': preset.get('name') or f"OpenRouter · {item.get('name') or mid}",
                        'description': preset.get('description') or (str(item.get('description') or '')[:160] or 'Verified free OpenRouter model.'),
                        'capabilities': preset.get('capabilities') or inferred['capabilities'],
                        'context_window': int(item.get('context_length') or preset.get('context_window') or 32768),
                        'supports_streaming': True,
                        'supports_multimodal': preset.get('supports_multimodal', inferred['supports_multimodal']),
                        'supports_tools': preset.get('supports_tools', inferred['supports_tools']),
                        'free_tier': True,
                    })
                if live_free:
                    # Keep curated verified models ordered first, followed by other live :free discoveries
                    static_ids = [m['id'] for m in STATIC_FREE_MODELS['openrouter']]
                    by_id = {m['id']: m for m in live_free}
                    ordered = [by_id.pop(sid) for sid in static_ids if sid in by_id]
                    ordered.extend(list(by_id.values())[:10])
                    models = ordered
        except Exception:
            pass
    with _CACHE_LOCK:
        _CACHE['openrouter'] = (models, time.time())
    return models


def _discover_openai_compat_models(pid: str, force_refresh: bool = False) -> list[dict]:
    with _CACHE_LOCK:
        cached, ts = _CACHE[pid]
        now = time.time()
        if not force_refresh and cached is not None and (now - ts) < _DISCOVERY_TTL:
            return cached

    models = list(STATIC_FREE_MODELS[pid])
    key = os.getenv(PROVIDERS[pid]['key_env'], '').strip()
    if key and not _is_test_placeholder_key(key):
        try:
            resp = requests.get(
                PROVIDERS[pid]['models_url'],
                headers={'Authorization': f'Bearer {key}'},
                timeout=4,
            )
            if resp.status_code == 200:
                rows = resp.json().get('data', [])
                discovered = []
                for item in rows:
                    mid = str(item.get('id') or '').strip()
                    if not mid:
                        continue
                    if pid == 'groq':
                        if item.get('active') is False or _GROQ_NON_CHAT_RE.search(mid):
                            continue
                    elif pid == 'nvidia':
                        if _NVIDIA_NON_CHAT_RE.search(mid):
                            continue
                    preset = _STATIC_BY_KEY.get((pid, mid), {})
                    inferred = _infer_capabilities(mid)
                    discovered.append({
                        'id': mid,
                        'provider': pid,
                        'name': preset.get('name') or f"{PROVIDERS[pid]['name']} · {mid}",
                        'description': preset.get('description') or f"Live discovered model on {PROVIDERS[pid]['name']}.",
                        'capabilities': preset.get('capabilities') or inferred['capabilities'],
                        'context_window': int(item.get('context_window') or preset.get('context_window') or 131072),
                        'supports_streaming': True,
                        'supports_multimodal': preset.get('supports_multimodal', inferred['supports_multimodal']),
                        'supports_tools': preset.get('supports_tools', inferred['supports_tools']),
                        'free_tier': True,
                    })
                if discovered:
                    static_ids = [m['id'] for m in STATIC_FREE_MODELS[pid]]
                    by_id = {m['id']: m for m in discovered}
                    ordered = [by_id.pop(sid) for sid in static_ids if sid in by_id]
                    if pid in ('groq', 'sambanova'):
                        ordered.extend(list(by_id.values())[:4])
                    else:
                        # Keep curated + top discovered chat models without bloating selector
                        ordered.extend(list(by_id.values())[:6])
                    if ordered:
                        models = ordered
        except Exception:
            pass
    with _CACHE_LOCK:
        _CACHE[pid] = (models, time.time())
    return models


def _discover_gemini_models(force_refresh: bool = False) -> list[dict]:
    with _CACHE_LOCK:
        cached, ts = _CACHE['gemini']
        now = time.time()
        if not force_refresh and cached is not None and (now - ts) < _DISCOVERY_TTL:
            return cached

    models = list(STATIC_FREE_MODELS['gemini'])
    key = os.getenv('GEMINI_API_KEY', '').strip()
    if key and not _is_test_placeholder_key(key):
        try:
            resp = requests.get(
                PROVIDERS['gemini']['models_url'],
                headers={'x-goog-api-key': key},
                timeout=4,
            )
            if resp.status_code == 200:
                discovered = []
                for item in resp.json().get('models', []):
                    methods = item.get('supportedGenerationMethods') or []
                    if 'generateContent' not in methods:
                        continue
                    mid = str(item.get('name') or '').replace('models/', '').strip()
                    if not mid or _GEMINI_NON_CHAT_RE.search(mid):
                        continue
                    preset = _STATIC_BY_KEY.get(('gemini', mid), {})
                    inferred = _infer_capabilities(mid, ['text', 'image'])
                    discovered.append({
                        'id': mid,
                        'provider': 'gemini',
                        'name': preset.get('name') or f"Gemini · {mid}",
                        'description': preset.get('description') or (str(item.get('description') or '')[:160] or 'Live Google Gemini free-tier model.'),
                        'capabilities': preset.get('capabilities') or inferred['capabilities'],
                        'context_window': int(item.get('inputTokenLimit') or preset.get('context_window') or 1048576),
                        'output_token_limit': int(item.get('outputTokenLimit') or 65536),
                        'supports_streaming': True,
                        'supports_multimodal': True,
                        'supports_tools': True,
                        'free_tier': True,
                    })
                if discovered:
                    static_ids = [m['id'] for m in STATIC_FREE_MODELS['gemini']]
                    by_id = {m['id']: m for m in discovered}
                    ordered = [by_id.pop(sid) for sid in static_ids if sid in by_id]
                    # Only include additional gemma/gemini-flash candidates that are genuinely useful & not known-deprecated
                    for extra_id in ('gemma-4-31b-it', 'gemma-4-26b-a4b-it'):
                        if extra_id in by_id:
                            ordered.append(by_id.pop(extra_id))
                    if ordered:
                        models = ordered
        except Exception:
            pass
    with _CACHE_LOCK:
        _CACHE['gemini'] = (models, time.time())
    return models


def _fetch_ollama_models() -> list[dict]:
    with _CACHE_LOCK:
        cached, ts = _CACHE['ollama']
        now = time.time()
        if cached is not None and (now - ts) < 30:
            return cached
    base = os.getenv('OLLAMA_BASE_URL', 'http://localhost:11434').rstrip('/')
    found = []
    try:
        resp = requests.get(f'{base}/api/tags', timeout=0.6)
        if resp.status_code == 200:
            for item in resp.json().get('models', []):
                name = item.get('name')
                if name:
                    found.append({
                        'id': name,
                        'provider': 'ollama',
                        'name': f'Ollama · {name}',
                        'description': 'Locally hosted private model via Ollama.',
                        'capabilities': ['general', 'coding', 'writing'],
                        'context_window': 32768,
                        'supports_streaming': True,
                        'supports_multimodal': False,
                        'supports_tools': False,
                        'free_tier': True,
                    })
    except Exception:
        found = []
    with _CACHE_LOCK:
        _CACHE['ollama'] = (found, time.time())
    return found


def discover_provider_models(provider_id: str, force_refresh: bool = False) -> list[dict]:
    if provider_id == 'openrouter':
        return _discover_openrouter_models(force_refresh=force_refresh)
    if provider_id == 'gemini':
        return _discover_gemini_models(force_refresh=force_refresh)
    if provider_id == 'ollama':
        return _fetch_ollama_models()
    if provider_id in ('groq', 'nvidia', 'sambanova'):
        return _discover_openai_compat_models(provider_id, force_refresh=force_refresh)
    return []


def get_model_context_window(provider: str, model_id: str | None = None) -> int:
    m = _STATIC_BY_KEY.get((provider, str(model_id or '').strip()))
    if m and m.get('context_window'):
        return int(m['context_window'])
    if provider == 'gemini':
        return 1048576
    if provider in ('groq', 'nvidia', 'sambanova'):
        return 131072
    return 32768


def catalog(include_unavailable: bool = False, force_refresh: bool = False) -> dict:
    if not _MEM_HEALTH:
        _sync_health_from_db()

    providers_out = []
    models_out = []
    for pid, cfg in PROVIDERS.items():
        enabled, status_reason = is_provider_enabled(pid)
        if not enabled:
            if pid != 'ollama':
                providers_out.append({
                    'id': pid,
                    'name': cfg['name'],
                    'description': cfg['description'],
                    'available': False,
                    'status_reason': status_reason,
                    'default_model': cfg['default_model'],
                    'free_only': True,
                })
            continue

        plist = discover_provider_models(pid, force_refresh=force_refresh)
        annotated = []
        for m in plist:
            blocked, block_reason = _is_model_blocked(pid, m['id'])
            health = _get_mem_health(pid, m['id']) or {}
            m_avail = not blocked
            if not m_avail and not include_unavailable:
                continue
            annotated.append({
                **m,
                'provider_name': cfg['name'],
                'available': m_avail,
                'status_reason': block_reason if blocked else status_reason,
                'health_status': health.get('status') or 'untested',
                'last_latency_ms': health.get('last_latency_ms') or 0,
            })

        # Keep openrouter/free fallback if all curated were temporarily blocked during local testing
        selectable = [m for m in annotated if m['available']]
        prov_available = bool(selectable) if pid != 'sambanova' else False
        providers_out.append({
            'id': pid,
            'name': cfg['name'],
            'description': cfg['description'],
            'available': bool(selectable),
            'status_reason': status_reason if selectable else 'No operational free models currently available',
            'default_model': selectable[0]['id'] if selectable else cfg['default_model'],
            'free_only': True,
        })
        models_out.extend(annotated)
    return {'providers': providers_out, 'models': models_out}


def _verify_zero_cost(provider: str, model_id: str | None) -> str:
    enabled, reason = is_provider_enabled(provider)
    if not enabled:
        raise ValueError(f'Provider not enabled ({reason}). Configure a verified free-tier key first.')
    cat = catalog()['models']
    allowed_ids = [m['id'] for m in cat if m['provider'] == provider and m['available']]
    chosen = model_id or (allowed_ids[0] if allowed_ids else PROVIDERS[provider]['default_model'])
    if chosen not in allowed_ids:
        # Check if model was blocked explicitly
        blocked, block_reason = _is_model_blocked(provider, chosen)
        if blocked and not allowed_ids:
            raise ValueError(block_reason or 'No operational free models available for this provider.')
        if provider == 'openrouter' and 'openrouter/free' in allowed_ids:
            chosen = 'openrouter/free'
        elif allowed_ids:
            chosen = allowed_ids[0]
        else:
            raise ValueError('No operational free models available for this provider.')
    return chosen


def _build_request(provider: str, model_id: str, messages: list[dict], temperature: float, max_tokens: int, stream: bool):
    cfg = PROVIDERS[provider]
    url = cfg['url']
    headers = {'Content-Type': 'application/json'}
    if provider == 'ollama':
        base = os.getenv('OLLAMA_BASE_URL', 'http://localhost:11434').rstrip('/')
        url = f'{base}/v1/chat/completions'
    else:
        headers['Authorization'] = f"Bearer {os.environ[cfg['key_env']].strip()}"
    if provider == 'openrouter':
        headers['HTTP-Referer'] = os.getenv('FRONTEND_URL', 'http://localhost:5173')
        headers['X-Title'] = 'Nexus AI'

    is_reasoning = bool(_REASONING_MODEL_RE.search(model_id))
    eff_max_tokens = max(max_tokens, 256 if is_reasoning else max_tokens)
    if provider in ('openrouter', 'groq', 'nvidia') and max_tokens >= 512:
        eff_max_tokens = max(eff_max_tokens, 2048)

    payload = {
        'model': model_id,
        'messages': messages,
        'max_tokens': eff_max_tokens,
        'temperature': temperature,
        'stream': stream,
    }
    if provider == 'openrouter':
        payload['reasoning'] = {'effort': 'low', 'exclude': True}
    elif provider == 'groq' and is_reasoning:
        payload['reasoning_effort'] = 'low'
    return url, headers, payload


def _extract_message_text(msg: dict) -> str:
    if not isinstance(msg, dict):
        return ''
    return msg.get('content') or ''


def _extract_lang_fields(lang_meta: dict | None) -> tuple[str, str, bool]:
    if not isinstance(lang_meta, dict):
        return '', '', False
    detected = lang_meta.get('detected_language')
    if not detected and isinstance(lang_meta.get('detected'), dict):
        detected = lang_meta['detected'].get('code', '')
    target = lang_meta.get('target_language')
    if not target and isinstance(lang_meta.get('target'), dict):
        target = lang_meta['target'].get('code', '')
    is_trans = bool(lang_meta.get('is_translation', False))
    return str(detected or '')[:24], str(target or '')[:24], is_trans


def _log_usage(
    user,
    provider: str,
    model_id: str,
    endpoint: str,
    status_code: int,
    duration_ms: int,
    success: bool,
    usage: dict | None = None,
    error_message: str = '',
    lang_meta: dict | None = None,
):
    usage = usage or {}
    detected_lang, target_lang, is_trans = _extract_lang_fields(lang_meta)
    try:
        APIUsageRecord.objects.create(
            user=user if getattr(user, 'is_authenticated', False) else None,
            provider=provider,
            model_id=model_id,
            endpoint=endpoint,
            status_code=status_code,
            duration_ms=duration_ms,
            prompt_tokens=int(usage.get('prompt_tokens') or 0),
            completion_tokens=int(usage.get('completion_tokens') or 0),
            success=success,
            error_message=_sanitize_error_snippet(error_message)[:255],
            detected_language=detected_lang,
            target_language=target_lang,
            is_translation=is_trans,
        )
    except Exception:
        pass


def _backoff_sleep(attempt: int, retry_after_s: int = 0):
    if retry_after_s > 0:
        time.sleep(min(2.5, float(retry_after_s)))
    else:
        delay = min(1.8, (0.35 * (2 ** attempt)) + random.uniform(0.05, 0.25))
        time.sleep(delay)


def _gemini_messages_to_contents(messages: list[dict]):
    from google.genai import types

    sys_parts = []
    contents = []
    for msg in messages:
        role = str(msg.get('role') or 'user').lower()
        txt = str(msg.get('content') or '').strip()
        if not txt:
            continue
        if role == 'system':
            sys_parts.append(txt)
            continue
        g_role = 'model' if role == 'assistant' else 'user'
        if contents and contents[-1].role == g_role:
            prev_txt = ''.join(getattr(p, 'text', '') or '' for p in (contents[-1].parts or []))
            contents[-1] = types.Content(role=g_role, parts=[types.Part.from_text(text=f'{prev_txt}\n\n{txt}')])
        else:
            contents.append(types.Content(role=g_role, parts=[types.Part.from_text(text=txt)]))
    if not contents:
        contents.append(types.Content(role='user', parts=[types.Part.from_text(text='Hello')]))
    return '\n\n'.join(sys_parts) or None, contents


def _parse_gemini_sdk_exception(exc: Exception) -> tuple[int, dict]:
    raw = str(exc)
    code = getattr(exc, 'code', None) or getattr(exc, 'status_code', None) or 0
    if not code:
        m = re.search(r'\b(400|401|402|403|404|410|429|500|502|503|504)\b', raw)
        if m:
            code = int(m.group(1))
    info = classify_api_error(int(code or 0), raw, exc=exc if not code else None)
    return int(code or 503), info


def _reply_gemini_sdk(model_id: str, messages: list[dict], temperature: float, max_tokens: int, user=None, endpoint: str = 'chat', lang_meta: dict | None = None, mark_checked: bool = False) -> dict:
    from google import genai
    from google.genai import types

    key = os.getenv('GEMINI_API_KEY', '').strip()
    client = genai.Client(
        api_key=key,
        http_options=types.HttpOptions(timeout=12000 if mark_checked else 45000),
    )
    sys_instr, contents = _gemini_messages_to_contents(messages)
    # Note: older Gemma models on Gemini API do not accept system_instruction directly
    if sys_instr and model_id.lower().startswith('gemma'):
        first_txt = ''.join(getattr(p, 'text', '') or '' for p in (contents[0].parts or []))
        contents[0] = types.Content(role='user', parts=[types.Part.from_text(text=f'[Instructions]\n{sys_instr}\n\n{first_txt}')])
        sys_instr = None

    cfg = types.GenerateContentConfig(
        system_instruction=sys_instr,
        temperature=float(temperature),
        max_output_tokens=int(max(max_tokens, 64)),
    )
    attempts = 1 if mark_checked else 2
    for attempt in range(attempts):
        t0 = time.monotonic()
        try:
            resp = client.models.generate_content(model=model_id, contents=contents, config=cfg)
            dur = int((time.monotonic() - t0) * 1000)
            txt = str(getattr(resp, 'text', '') or '')
            if not txt.strip():
                if attempt + 1 < attempts:
                    _backoff_sleep(attempt)
                    continue
                record_model_outcome('gemini', model_id, success=False, latency_ms=dur, error_category='empty_response', error_message='Empty model response', mark_checked=mark_checked)
                _log_usage(user, 'gemini', model_id, endpoint, 502, dur, False, error_message='Empty model response', lang_meta=lang_meta)
                raise ValueError('Gemini returned an empty response. Try again or select another free model.')
            um = getattr(resp, 'usage_metadata', None)
            usage = {
                'prompt_tokens': getattr(um, 'prompt_token_count', 0) or 0 if um else 0,
                'completion_tokens': getattr(um, 'candidates_token_count', 0) or 0 if um else 0,
            }
            record_model_outcome('gemini', model_id, success=True, latency_ms=dur, mark_checked=mark_checked)
            _log_usage(user, 'gemini', model_id, endpoint, 200, dur, True, usage=usage, lang_meta=lang_meta)
            return {
                'content': txt,
                'provider': 'gemini',
                'model': model_id,
                'duration_ms': dur,
                'token_count': usage['prompt_tokens'] + usage['completion_tokens'],
            }
        except ValueError:
            raise
        except Exception as exc:
            dur = int((time.monotonic() - t0) * 1000)
            status_code, info = _parse_gemini_sdk_exception(exc)
            if info['retryable'] and attempt + 1 < attempts:
                _backoff_sleep(attempt, info.get('retry_after', 0))
                continue
            record_model_outcome(
                'gemini',
                model_id,
                success=False,
                latency_ms=dur,
                error_category=info['category'],
                error_message=info['message'],
                disable_model=info['disable_model'],
                cooldown_seconds=info['cooldown_seconds'],
                mark_checked=mark_checked,
            )
            _log_usage(user, 'gemini', model_id, endpoint, status_code, dur, False, error_message=info['message'], lang_meta=lang_meta)
            raise ValueError(info['message'])


def _stream_gemini_sdk(model_id: str, messages: list[dict], temperature: float, max_tokens: int, user=None, lang_meta: dict | None = None):
    from google import genai
    from google.genai import types

    key = os.getenv('GEMINI_API_KEY', '').strip()
    client = genai.Client(
        api_key=key,
        http_options=types.HttpOptions(timeout=55000),
    )
    sys_instr, contents = _gemini_messages_to_contents(messages)
    if sys_instr and model_id.lower().startswith('gemma'):
        first_txt = ''.join(getattr(p, 'text', '') or '' for p in (contents[0].parts or []))
        contents[0] = types.Content(role='user', parts=[types.Part.from_text(text=f'[Instructions]\n{sys_instr}\n\n{first_txt}')])
        sys_instr = None

    cfg = types.GenerateContentConfig(
        system_instruction=sys_instr,
        temperature=float(temperature),
        max_output_tokens=int(max(max_tokens, 64)),
    )
    attempts = 2
    t0 = time.monotonic()
    usage_dict = {}
    emitted = False
    for attempt in range(attempts):
        try:
            for chunk in client.models.generate_content_stream(model=model_id, contents=contents, config=cfg):
                um = getattr(chunk, 'usage_metadata', None)
                if um:
                    usage_dict = {
                        'prompt_tokens': getattr(um, 'prompt_token_count', 0) or 0,
                        'completion_tokens': getattr(um, 'candidates_token_count', 0) or 0,
                    }
                piece = getattr(chunk, 'text', None)
                if piece:
                    emitted = True
                    yield piece
            if emitted or attempt + 1 >= attempts:
                break
        except Exception as exc:
            dur = int((time.monotonic() - t0) * 1000)
            status_code, info = _parse_gemini_sdk_exception(exc)
            if not emitted and info['retryable'] and attempt + 1 < attempts:
                _backoff_sleep(attempt, info.get('retry_after', 0))
                continue
            record_model_outcome(
                'gemini',
                model_id,
                success=False,
                latency_ms=dur,
                error_category=info['category'],
                error_message=info['message'],
                disable_model=info['disable_model'],
                cooldown_seconds=info['cooldown_seconds'],
            )
            _log_usage(user, 'gemini', model_id, 'chat_stream', status_code, dur, False, error_message=info['message'], lang_meta=lang_meta)
            raise ValueError(info['message'])

    dur = int((time.monotonic() - t0) * 1000)
    if emitted:
        record_model_outcome('gemini', model_id, success=True, latency_ms=dur)
        _log_usage(user, 'gemini', model_id, 'chat_stream', 200, dur, True, usage=usage_dict, lang_meta=lang_meta)


def reply(
    provider: str,
    messages: list[dict],
    model_id: str | None = None,
    temperature: float = 0.7,
    max_tokens: int = 2048,
    user=None,
    endpoint: str = 'chat',
    lang_meta: dict | None = None,
    verify_model_only: bool = False,
) -> dict:
    chosen_model = (model_id or PROVIDERS[provider]['default_model']) if verify_model_only else _verify_zero_cost(provider, model_id)
    if verify_model_only:
        enabled, reason = is_provider_enabled(provider)
        if not enabled:
            raise ValueError(f'Provider not enabled ({reason}).')

    if provider == 'gemini' and not _is_test_placeholder_key(os.getenv('GEMINI_API_KEY', '')):
        return _reply_gemini_sdk(
            chosen_model,
            messages,
            temperature=temperature,
            max_tokens=max_tokens,
            user=user,
            endpoint=endpoint,
            lang_meta=lang_meta,
            mark_checked=verify_model_only,
        )

    url, headers, payload = _build_request(provider, chosen_model, messages, temperature, max_tokens, stream=False)
    attempts = 1 if verify_model_only else 2
    req_timeout = (6, 10) if verify_model_only else (10, 45)
    for attempt in range(attempts):
        t0 = time.monotonic()
        try:
            r = requests.post(url, headers=headers, json=payload, timeout=req_timeout)
        except requests.RequestException as exc:
            dur = int((time.monotonic() - t0) * 1000)
            info = classify_api_error(0, str(exc), exc=exc)
            if attempt + 1 < attempts and info['retryable']:
                _backoff_sleep(attempt)
                continue
            record_model_outcome(
                provider,
                chosen_model,
                success=False,
                latency_ms=dur,
                error_category=info['category'],
                error_message=info['message'],
                cooldown_seconds=info['cooldown_seconds'],
                mark_checked=verify_model_only,
            )
            _log_usage(user, provider, chosen_model, endpoint, 503, dur, False, error_message=str(exc), lang_meta=lang_meta)
            raise ValueError(info['message'])

        dur = int((time.monotonic() - t0) * 1000)
        r.encoding = 'utf-8'
        if r.status_code != 200:
            hdrs = getattr(r, 'headers', None) or {}
            ra = hdrs.get('Retry-After') if hasattr(hdrs, 'get') else None
            info = classify_api_error(r.status_code, r.text, retry_after_header=ra)
            if attempt + 1 < attempts and info['retryable']:
                _backoff_sleep(attempt, info.get('retry_after', 0))
                continue
            record_model_outcome(
                provider,
                chosen_model,
                success=False,
                latency_ms=dur,
                error_category=info['category'],
                error_message=info['message'],
                disable_model=info['disable_model'],
                cooldown_seconds=info['cooldown_seconds'],
                mark_checked=verify_model_only,
            )
            _log_usage(user, provider, chosen_model, endpoint, r.status_code, dur, False, error_message=info['message'], lang_meta=lang_meta)
            raise ValueError(info['message'])

        data = json.loads(r.content.decode('utf-8', errors='replace'))
        choices = data.get('choices') or [{}]
        content = _extract_message_text(choices[0].get('message') or {})
        if not str(content or '').strip():
            if attempt + 1 < attempts:
                payload['max_tokens'] = max(int(payload.get('max_tokens') or 256), 512)
                _backoff_sleep(attempt)
                continue
            record_model_outcome(
                provider,
                chosen_model,
                success=False,
                latency_ms=dur,
                error_category='empty_response',
                error_message='Empty model response',
                mark_checked=verify_model_only,
            )
            _log_usage(user, provider, data.get('model') or chosen_model, endpoint, 502, dur, False, error_message='Empty model response', lang_meta=lang_meta)
            raise ValueError('Model returned an empty response. Try again or select another free model.')

        usage = data.get('usage') or {}
        actual_model = data.get('model') or chosen_model
        quota_info = _fetch_openrouter_key_quota(os.getenv('OPENROUTER_API_KEY', '').strip()) if provider == 'openrouter' and verify_model_only else None
        record_model_outcome(provider, chosen_model, success=True, latency_ms=dur, quota_info=quota_info, mark_checked=verify_model_only)
        _log_usage(user, provider, actual_model, endpoint, 200, dur, True, usage=usage, lang_meta=lang_meta)
        return {
            'content': content,
            'provider': provider,
            'model': actual_model,
            'duration_ms': dur,
            'token_count': int(usage.get('total_tokens') or (usage.get('prompt_tokens', 0) + usage.get('completion_tokens', 0))),
        }


def stream_reply(
    provider: str,
    messages: list[dict],
    model_id: str | None = None,
    temperature: float = 0.7,
    max_tokens: int = 2048,
    user=None,
    lang_meta: dict | None = None,
):
    chosen_model = _verify_zero_cost(provider, model_id)
    if provider == 'gemini' and not _is_test_placeholder_key(os.getenv('GEMINI_API_KEY', '')):
        yield from _stream_gemini_sdk(
            chosen_model,
            messages,
            temperature=temperature,
            max_tokens=max_tokens,
            user=user,
            lang_meta=lang_meta,
        )
        return

    url, headers, payload = _build_request(provider, chosen_model, messages, temperature, max_tokens, stream=True)
    attempts = 2
    t0 = time.monotonic()
    emitted_content = False
    usage_dict = {}
    for attempt in range(attempts):
        try:
            with requests.post(url, headers=headers, json=payload, stream=True, timeout=(10, 60)) as r:
                r.encoding = 'utf-8'
                if r.status_code != 200:
                    hdrs = getattr(r, 'headers', None) or {}
                    ra = hdrs.get('Retry-After') if hasattr(hdrs, 'get') else None
                    err_body = getattr(r, 'text', '') or ''
                    info = classify_api_error(r.status_code, err_body, retry_after_header=ra)
                    if attempt + 1 < attempts and info['retryable']:
                        _backoff_sleep(attempt, info.get('retry_after', 0))
                        continue
                    dur = int((time.monotonic() - t0) * 1000)
                    record_model_outcome(
                        provider,
                        chosen_model,
                        success=False,
                        latency_ms=dur,
                        error_category=info['category'],
                        error_message=info['message'],
                        disable_model=info['disable_model'],
                        cooldown_seconds=info['cooldown_seconds'],
                    )
                    _log_usage(user, provider, chosen_model, 'chat_stream', r.status_code, dur, False, error_message=info['message'], lang_meta=lang_meta)
                    raise ValueError(info['message'])

                # Always decode raw SSE bytes strictly as UTF-8 so Indic/RTL/Unicode never becomes Latin-1 mojibake
                for raw_line in r.iter_lines(decode_unicode=False):
                    if not raw_line:
                        continue
                    line = raw_line.decode('utf-8', errors='replace') if isinstance(raw_line, (bytes, bytearray)) else str(raw_line)
                    if line.startswith('data:'):
                        data_str = line[5:].strip()
                        if data_str == '[DONE]':
                            break
                        try:
                            parsed = json.loads(data_str)
                        except json.JSONDecodeError:
                            continue
                        if isinstance(parsed.get('usage'), dict):
                            usage_dict = parsed['usage']
                        delta_obj = (parsed.get('choices') or [{}])[0].get('delta') or {}
                        content_delta = delta_obj.get('content')
                        if content_delta:
                            emitted_content = True
                            yield content_delta
            if emitted_content or attempt + 1 >= attempts:
                break
        except ValueError:
            raise
        except requests.RequestException as exc:
            if not emitted_content and attempt + 1 < attempts:
                _backoff_sleep(attempt)
                continue
            dur = int((time.monotonic() - t0) * 1000)
            info = classify_api_error(0, str(exc), exc=exc)
            record_model_outcome(
                provider,
                chosen_model,
                success=False,
                latency_ms=dur,
                error_category=info['category'],
                error_message=info['message'],
                cooldown_seconds=info['cooldown_seconds'],
            )
            _log_usage(user, provider, chosen_model, 'chat_stream', 503, dur, False, error_message=str(exc), lang_meta=lang_meta)
            raise ValueError('Streaming connection interrupted.')

    dur = int((time.monotonic() - t0) * 1000)
    if emitted_content:
        record_model_outcome(provider, chosen_model, success=True, latency_ms=dur)
    _log_usage(user, provider, chosen_model, 'chat_stream', 200, dur, True, usage=usage_dict, lang_meta=lang_meta)


def stream_gemini_multimodal(
    history_messages: list[dict],
    user_text: str,
    visual_parts: list[dict],
    document_context: str = '',
    system_instruction: str = '',
    model_id: str | None = None,
    temperature: float = 0.4,
    max_tokens: int = 4096,
    user=None,
    lang_meta: dict | None = None,
):
    """
    Streams multimodal responses (images, scanned PDFs, embedded document figures + text context)
    using the official Google Gen AI SDK (`google-genai`) and verified free Gemini models only.
    """
    chosen_model = _verify_zero_cost('gemini', model_id)
    key = os.getenv('GEMINI_API_KEY', '').strip()
    if not key:
        raise ValueError('GEMINI_API_KEY is required for multimodal vision analysis.')

    from google import genai
    from google.genai import types

    client = genai.Client(
        api_key=key,
        http_options=types.HttpOptions(timeout=55000),
    )
    contents: list[types.Content] = []
    for msg in history_messages:
        role = 'model' if msg.get('role') == 'assistant' else 'user'
        txt = str(msg.get('content') or '').strip()
        if txt:
            contents.append(types.Content(role=role, parts=[types.Part.from_text(text=txt)]))

    current_parts: list[types.Part] = []
    for vp in visual_parts:
        raw = vp.get('image_bytes')
        if raw:
            if vp.get('label'):
                current_parts.append(types.Part.from_text(text=f"[Visual Attachment: {vp['label']}]"))
            current_parts.append(
                types.Part.from_bytes(
                    data=bytes(raw),
                    mime_type=vp.get('mime_type') or 'image/jpeg',
                )
            )
    if document_context:
        current_parts.append(types.Part.from_text(text=document_context))
    current_parts.append(types.Part.from_text(text=user_text))
    contents.append(types.Content(role='user', parts=current_parts))

    cfg = types.GenerateContentConfig(
        system_instruction=system_instruction or None,
        temperature=float(temperature),
        max_output_tokens=int(max_tokens),
    )

    t0 = time.monotonic()
    usage_dict = {}
    try:
        for chunk in client.models.generate_content_stream(
            model=chosen_model,
            contents=contents,
            config=cfg,
        ):
            um = getattr(chunk, 'usage_metadata', None)
            if um:
                usage_dict = {
                    'prompt_tokens': getattr(um, 'prompt_token_count', 0) or 0,
                    'completion_tokens': getattr(um, 'candidates_token_count', 0) or 0,
                }
            piece = getattr(chunk, 'text', None)
            if piece:
                yield piece
    except Exception as exc:
        dur = int((time.monotonic() - t0) * 1000)
        status_code, info = _parse_gemini_sdk_exception(exc)
        record_model_outcome(
            'gemini',
            chosen_model,
            success=False,
            latency_ms=dur,
            error_category=info['category'],
            error_message=info['message'],
            disable_model=info['disable_model'],
            cooldown_seconds=info['cooldown_seconds'],
        )
        _log_usage(user, 'gemini', chosen_model, 'chat_multimodal_stream', status_code, dur, False, error_message=info['message'], lang_meta=lang_meta)
        raise ValueError(info['message'])

    dur = int((time.monotonic() - t0) * 1000)
    record_model_outcome('gemini', chosen_model, success=True, latency_ms=dur)
    _log_usage(user, 'gemini', chosen_model, 'chat_multimodal_stream', 200, dur, True, usage=usage_dict, lang_meta=lang_meta)


def reply_gemini_multimodal(
    history_messages: list[dict],
    user_text: str,
    visual_parts: list[dict],
    document_context: str = '',
    system_instruction: str = '',
    model_id: str | None = None,
    temperature: float = 0.4,
    max_tokens: int = 4096,
    user=None,
    lang_meta: dict | None = None,
) -> dict:
    chosen_model = _verify_zero_cost('gemini', model_id)
    t0 = time.monotonic()
    chunks = list(
        stream_gemini_multimodal(
            history_messages=history_messages,
            user_text=user_text,
            visual_parts=visual_parts,
            document_context=document_context,
            system_instruction=system_instruction,
            model_id=chosen_model,
            temperature=temperature,
            max_tokens=max_tokens,
            user=user,
            lang_meta=lang_meta,
        )
    )
    dur = int((time.monotonic() - t0) * 1000)
    return {
        'content': ''.join(chunks),
        'provider': 'gemini',
        'model': chosen_model,
        'duration_ms': dur,
        'token_count': 0,
    }


def _check_auxiliary_services() -> list[dict]:
    """Validates non-LLM integrations (Resend, Brevo, Google OAuth, Web Search) safely."""
    out = []
    # 1. Resend
    rk = os.getenv('RESEND_API_KEY', '').strip()
    r_status = {'id': 'resend', 'name': 'Resend Email', 'masked_key': mask_api_key(rk), 'configured': bool(rk), 'status': 'unconfigured', 'detail': ''}
    if rk and not _is_test_placeholder_key(rk):
        t0 = time.monotonic()
        try:
            rr = requests.get('https://api.resend.com/domains', headers={'Authorization': f'Bearer {rk}'}, timeout=5)
            ms = int((time.monotonic() - t0) * 1000)
            body = rr.text or ''
            if rr.status_code == 200:
                r_status.update({'status': 'operational', 'latency_ms': ms, 'detail': 'Full API key validated'})
            elif rr.status_code == 401 and 'restricted' in body.lower():
                r_status.update({'status': 'operational', 'latency_ms': ms, 'detail': 'Valid send-only restricted API key'})
            else:
                r_status.update({'status': 'unauthorized' if rr.status_code in (401, 403) else 'degraded', 'latency_ms': ms, 'detail': _sanitize_error_snippet(body)})
        except Exception as exc:
            r_status.update({'status': 'degraded', 'detail': str(exc)[:140]})
    out.append(r_status)

    # 2. Brevo
    bk = os.getenv('BREVO_API_KEY', '').strip()
    b_status = {'id': 'brevo', 'name': 'Brevo Email Relay', 'masked_key': mask_api_key(bk), 'configured': bool(bk), 'status': 'unconfigured', 'detail': ''}
    if bk and not _is_test_placeholder_key(bk):
        t0 = time.monotonic()
        try:
            br = requests.get('https://api.brevo.com/v3/account', headers={'api-key': bk}, timeout=5)
            ms = int((time.monotonic() - t0) * 1000)
            if br.status_code == 200:
                pdata = br.json() or {}
                plans = pdata.get('plan') or []
                credits_txt = ', '.join(f"{p.get('type', 'plan')}: {p.get('credits', '?')} credits" for p in plans[:2])
                b_status.update({'status': 'operational', 'latency_ms': ms, 'detail': credits_txt or 'Account connected'})
            else:
                b_status.update({'status': 'unauthorized' if br.status_code in (401, 403) else 'degraded', 'latency_ms': ms, 'detail': _sanitize_error_snippet(br.text)})
        except Exception as exc:
            b_status.update({'status': 'degraded', 'detail': str(exc)[:140]})
    out.append(b_status)

    # 3. Google OAuth
    gcid = os.getenv('GOOGLE_CLIENT_ID', '').strip()
    is_placeholder_gid = not gcid or gcid.lower().startswith('your-') or gcid.lower().startswith('your_') or 'your-client-id' in gcid.lower()
    g_status = {
        'id': 'google_oauth',
        'name': 'Google OAuth Sign-In',
        'masked_key': 'Placeholder in env' if (gcid and is_placeholder_gid) else mask_api_key(gcid),
        'configured': bool(gcid and not is_placeholder_gid),
        'status': 'operational' if (gcid and not is_placeholder_gid) else 'unconfigured',
        'detail': 'GOOGLE_CLIENT_ID configured' if (gcid and not is_placeholder_gid) else ('Replace placeholder GOOGLE_CLIENT_ID with real Google Client ID' if is_placeholder_gid and gcid else 'Not configured'),
    }
    out.append(g_status)

    # 4. Free Web Search & Native Gemini Grounding Eligibility
    try:
        from services.web_search import get_search_config, get_circuit_snapshots
        from services.web_search.providers import probe_gemini_grounding_eligibility
        scfg = get_search_config()
        g_probe = probe_gemini_grounding_eligibility(force_refresh=False)
        out.append({
            'id': 'gemini_grounding',
            'name': 'Gemini Google Search Grounding',
            'masked_key': mask_api_key(os.getenv('GEMINI_API_KEY', '').strip()),
            'configured': scfg['enable_google_grounding'],
            'status': 'operational' if g_probe.get('grounding_eligible') else ('quota_exhausted' if g_probe.get('http_status') == 429 else 'degraded'),
            'detail': g_probe.get('summary') or 'Not checked yet',
            'probe': g_probe,
        })
        out.append({
            'id': 'web_search',
            'name': 'Live Web Search & News',
            'masked_key': 'Keyless Free-Tier',
            'configured': scfg['enable_web_search'],
            'status': 'operational' if scfg['enable_web_search'] else 'disabled',
            'detail': f"Mode: {scfg['default_search_mode']} · Paid APIs: {'ON' if scfg['enable_paid_apis'] else 'BLOCKED'}",
            'circuits': get_circuit_snapshots(),
        })
    except Exception:
        pass
    return out


def test_provider_or_model(
    scope: str = 'all',
    provider: str | None = None,
    model_id: str | None = None,
    user=None,
) -> dict:
    """
    Executes genuine lightweight authenticated generation requests against configured AI APIs
    and updates persisted ProviderModelHealth records. Never fakes or hardcodes test outcomes.
    """
    targets: list[tuple[str, dict]] = []
    quota_updates: dict[str, dict] = {}
    if scope == 'model' and provider and model_id:
        enabled, reason = is_provider_enabled(provider)
        if not enabled:
            return {'tested': [], 'auxiliary': [], 'error': f'{provider}: {reason}'}
        discovered = discover_provider_models(provider, force_refresh=True)
        meta = next((m for m in discovered if m['id'] == model_id), _STATIC_BY_KEY.get((provider, model_id), {'id': model_id, 'provider': provider, 'name': f'{provider} · {model_id}'}))
        targets.append((provider, meta))
    else:
        pids = [provider] if (scope == 'provider' and provider and provider in PROVIDERS) else ['openrouter', 'groq', 'gemini', 'nvidia', 'sambanova']
        for pid in pids:
            enabled, _ = is_provider_enabled(pid)
            if not enabled:
                continue
            discovered = discover_provider_models(pid, force_refresh=True)
            if pid == 'openrouter':
                quota_updates['openrouter'] = _fetch_openrouter_key_quota(os.getenv('OPENROUTER_API_KEY', '').strip())
            max_per_prov = 2 if pid == 'openrouter' else (4 if scope == 'all' else 6)
            for m in discovered[:max_per_prov]:
                targets.append((pid, m))

    def _run_probe(item: tuple[str, dict]) -> dict:
        pid, meta = item
        mid = meta['id']
        probe_msgs = [{'role': 'user', 'content': 'Reply with OK only.'}]
        t0 = time.monotonic()
        try:
            res = reply(
                pid,
                probe_msgs,
                model_id=mid,
                temperature=0.0,
                max_tokens=200,
                user=user,
                endpoint='admin_health_test',
                verify_model_only=True,
            )
            ms = res.get('duration_ms') or int((time.monotonic() - t0) * 1000)
            q_info = quota_updates.get(pid)
            record_model_outcome(pid, mid, success=True, latency_ms=ms, meta=meta, quota_info=q_info, mark_checked=True)
            return {
                'provider': pid,
                'model_id': mid,
                'ok': True,
                'status': 'operational',
                'latency_ms': ms,
                'sample': str(res.get('content') or '')[:40],
                'error': '',
            }
        except ValueError as exc:
            ms = int((time.monotonic() - t0) * 1000)
            mem = _get_mem_health(pid, mid) or {}
            return {
                'provider': pid,
                'model_id': mid,
                'ok': False,
                'status': mem.get('status') or 'degraded',
                'latency_ms': ms,
                'sample': '',
                'error': _sanitize_error_snippet(str(exc)),
            }

    results = []
    if targets:
        by_prov: dict[str, list[tuple[str, dict]]] = {}
        for item in targets:
            by_prov.setdefault(item[0], []).append(item)

        def _probe_provider_queue(items: list[tuple[str, dict]]) -> list[dict]:
            prov_res = []
            for idx, it in enumerate(items):
                if idx > 0 and it[0] == 'openrouter':
                    time.sleep(0.5)
                prov_res.append(_run_probe(it))
            return prov_res

        with ThreadPoolExecutor(max_workers=min(5, len(by_prov))) as pool:
            for plist in pool.map(_probe_provider_queue, by_prov.values()):
                results.extend(plist)

    aux = _check_auxiliary_services() if scope == 'all' else []
    return {'tested': results, 'auxiliary': aux}


def get_admin_api_health_overview(days: int = 14) -> dict:
    """
    Aggregates live provider configurations (masked keys), discovered & DB-tracked models,
    latency, token usage, success/failure counts, quotas, and sanitized recent errors.
    """
    from django.db.models import Avg, Count, Q, Sum

    since = timezone.now() - timedelta(days=max(1, min(90, int(days))))
    try:
        usage_rows = list(
            APIUsageRecord.objects.filter(created_at__gte=since)
            .values('provider', 'model_id')
            .annotate(
                calls=Count('id'),
                errors=Count('id', filter=Q(success=False)),
                avg_ms=Avg('duration_ms'),
                tokens=Sum('prompt_tokens') + Sum('completion_tokens'),
            )
        )
    except Exception:
        usage_rows = []
    usage_map = {(r['provider'], r['model_id']): r for r in usage_rows}
    try:
        health_rows = {(h.provider, h.model_id): h for h in ProviderModelHealth.objects.all()}
    except Exception:
        health_rows = {}

    providers_summary = []
    models_summary = []
    seen_pairs = set()

    for pid, cfg in PROVIDERS.items():
        if pid == 'ollama':
            continue
        key = os.getenv(cfg['key_env'], '').strip()
        enabled, reason = is_provider_enabled(pid)
        quota_info = _fetch_openrouter_key_quota(key) if (pid == 'openrouter' and enabled) else {}
        plist = discover_provider_models(pid) if enabled else list(STATIC_FREE_MODELS.get(pid, []))

        op_count = 0
        fail_count = 0
        for m in plist:
            mid = m['id']
            seen_pairs.add((pid, mid))
            h = health_rows.get((pid, mid))
            u = usage_map.get((pid, mid), {})
            st = h.status if h else ('untested' if enabled else 'disabled')
            avail_sel = bool(h.available_for_selection) if h else enabled
            if not enabled:
                avail_sel = False
                st = 'disabled'
            if st == 'operational' and avail_sel:
                op_count += 1
            elif st in ('quota_exhausted', 'unauthorized', 'deprecated', 'unavailable'):
                fail_count += 1

            if h and h.quota_info and not quota_info:
                quota_info = h.quota_info

            models_summary.append({
                'provider': pid,
                'provider_name': cfg['name'],
                'model_id': mid,
                'display_name': (h.display_name if h and h.display_name else m.get('name')) or mid,
                'free_tier': True,
                'context_window': (h.context_window if h and h.context_window else m.get('context_window')),
                'capabilities': (h.capabilities if h and h.capabilities else m.get('capabilities', ['general'])),
                'supports_streaming': h.supports_streaming if h else m.get('supports_streaming', True),
                'supports_multimodal': h.supports_multimodal if h else m.get('supports_multimodal', False),
                'supports_tools': h.supports_tools if h else m.get('supports_tools', False),
                'status': st,
                'available_for_selection': avail_sel,
                'error_category': h.error_category if h else '',
                'last_error': h.last_error if h else '',
                'last_latency_ms': h.last_latency_ms if h else int(round(u.get('avg_ms') or 0)),
                'success_count': h.success_count if h else max(0, int(u.get('calls') or 0) - int(u.get('errors') or 0)),
                'failure_count': h.failure_count if h else int(u.get('errors') or 0),
                'recent_calls': int(u.get('calls') or 0),
                'recent_errors': int(u.get('errors') or 0),
                'recent_tokens': int(u.get('tokens') or 0),
                'last_success_at': h.last_success_at.isoformat() if (h and h.last_success_at) else None,
                'last_checked_at': h.last_checked_at.isoformat() if (h and h.last_checked_at) else None,
            })

        # Also include DB-tracked models removed from static list (so historical 404/410 deprecations show clearly)
        for (h_pid, h_mid), h in health_rows.items():
            if h_pid == pid and (h_pid, h_mid) not in seen_pairs:
                seen_pairs.add((h_pid, h_mid))
                u = usage_map.get((h_pid, h_mid), {})
                models_summary.append({
                    'provider': h_pid,
                    'provider_name': cfg['name'],
                    'model_id': h_mid,
                    'display_name': h.display_name or h_mid,
                    'free_tier': h.free_tier,
                    'context_window': h.context_window,
                    'capabilities': h.capabilities or ['general'],
                    'supports_streaming': h.supports_streaming,
                    'supports_multimodal': h.supports_multimodal,
                    'supports_tools': h.supports_tools,
                    'status': h.status,
                    'available_for_selection': bool(h.available_for_selection and enabled),
                    'error_category': h.error_category,
                    'last_error': h.last_error,
                    'last_latency_ms': h.last_latency_ms,
                    'success_count': h.success_count,
                    'failure_count': h.failure_count,
                    'recent_calls': int(u.get('calls') or 0),
                    'recent_errors': int(u.get('errors') or 0),
                    'recent_tokens': int(u.get('tokens') or 0),
                    'last_success_at': h.last_success_at.isoformat() if h.last_success_at else None,
                    'last_checked_at': h.last_checked_at.isoformat() if h.last_checked_at else None,
                })

        prov_rows = [m for m in models_summary if m['provider'] == pid]
        tot_calls = sum(m['recent_calls'] for m in prov_rows)
        tot_errs = sum(m['recent_errors'] for m in prov_rows)
        tot_toks = sum(m['recent_tokens'] for m in prov_rows)
        lat_vals = [m['last_latency_ms'] for m in prov_rows if m['last_latency_ms'] > 0]
        rl_count = sum(1 for m in prov_rows if m['status'] == 'rate_limited')
        deg_count = sum(1 for m in prov_rows if m['status'] == 'degraded')
        if not enabled:
            prov_status = 'disabled'
        elif op_count > 0:
            prov_status = 'operational'
        elif rl_count > 0:
            prov_status = 'rate_limited'
        elif deg_count > 0:
            prov_status = 'degraded'
        elif fail_count == len(prov_rows) and prov_rows:
            prov_status = 'unavailable'
        else:
            prov_status = 'untested'

        providers_summary.append({
            'id': pid,
            'name': cfg['name'],
            'description': cfg['description'],
            'enabled': enabled,
            'status': prov_status,
            'status_reason': reason,
            'key_env': cfg['key_env'],
            'masked_key': mask_api_key(key),
            'confirm_env': cfg.get('confirm_env', ''),
            'total_models': len(prov_rows),
            'operational_models': op_count,
            'selectable_models': sum(1 for m in prov_rows if m['available_for_selection']),
            'calls': tot_calls,
            'errors': tot_errs,
            'tokens': tot_toks,
            'avg_latency_ms': int(round(sum(lat_vals) / len(lat_vals))) if lat_vals else 0,
            'quota_info': quota_info,
        })

    try:
        recent_errors = list(
            APIUsageRecord.objects.filter(created_at__gte=since, success=False)
            .order_by('-created_at')[:20]
            .values('id', 'provider', 'model_id', 'endpoint', 'status_code', 'error_message', 'duration_ms', 'created_at')
        )
    except Exception:
        recent_errors = []
    return {
        'providers': providers_summary,
        'models': models_summary,
        'auxiliary': _check_auxiliary_services(),
        'recent_errors': recent_errors,
        'summary': {
            'configured_providers': sum(1 for p in providers_summary if p['enabled']),
            'operational_providers': sum(1 for p in providers_summary if p['status'] == 'operational'),
            'selectable_models': sum(1 for m in models_summary if m['available_for_selection']),
            'blocked_models': sum(1 for m in models_summary if not m['available_for_selection']),
            'total_models': len(models_summary),
        },
    }
