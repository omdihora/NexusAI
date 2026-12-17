import json
import os
import time
import requests
from apps.analytics.models import APIUsageRecord

_CACHE = {
    'openrouter': (None, 0.0),
    'groq': (None, 0.0),
    'gemini': (None, 0.0),
    'sambanova': (None, 0.0),
    'nvidia': (None, 0.0),
    'ollama': (None, 0.0),
}

PROVIDERS = {
    'openrouter': {
        'name': 'OpenRouter',
        'url': 'https://openrouter.ai/api/v1/chat/completions',
        'models_url': 'https://openrouter.ai/api/v1/models',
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
        'default_model': 'openai/gpt-oss-20b',
        'description': 'High-speed LPU inference (requires CONFIRM_GROQ_FREE=true).',
        'requires_confirm': True,
        'confirm_env': 'CONFIRM_GROQ_FREE',
    },
    'gemini': {
        'name': 'Google Gemini',
        'url': 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
        'models_url': 'https://generativelanguage.googleapis.com/v1beta/models',
        'key_env': 'GEMINI_API_KEY',
        'default_model': 'gemini-2.5-flash',
        'description': 'Gemini free-tier API (requires CONFIRM_GEMINI_FREE=true).',
        'requires_confirm': True,
        'confirm_env': 'CONFIRM_GEMINI_FREE',
    },
    'nvidia': {
        'name': 'NVIDIA NIM',
        'url': 'https://integrate.api.nvidia.com/v1/chat/completions',
        'models_url': 'https://integrate.api.nvidia.com/v1/models',
        'key_env': 'NVIDIA_API_KEY',
        'default_model': 'qwen/qwen4-35b-a3b',
        'description': 'NVIDIA NIM developer endpoint (requires CONFIRM_NVIDIA_FREE=true).',
        'requires_confirm': True,
        'confirm_env': 'CONFIRM_NVIDIA_FREE',
    },
    'sambanova': {
        'name': 'SambaNova',
        'url': 'https://api.sambanova.ai/v1/chat/completions',
        'models_url': 'https://api.sambanova.ai/v1/models',
        'key_env': 'SAMBANOVA_API_KEY',
        'default_model': 'GLM-5.3',
        'description': 'SambaNova Cloud (requires CONFIRM_SAMBANOVA_FREE=true and active balance).',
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
            'description': 'Routes automatically to available zero-cost OpenRouter models.',
            'capabilities': ['general', 'coding', 'reasoning', 'writing', 'multilingual'],
            'context_window': 32768,
            'free_tier': True,
        },
    ],
    'groq': [
        {
            'id': 'openai/gpt-oss-20b',
            'provider': 'groq',
            'name': 'Groq · openai/gpt-oss-20b',
            'description': 'Fast open-weights reasoning and general chat model.',
            'capabilities': ['general', 'coding', 'reasoning', 'math'],
            'context_window': 128000,
            'free_tier': True,
        },
        {
            'id': 'qwen/qwen3.8-27b',
            'provider': 'groq',
            'name': 'Groq · qwen/qwen3.8-27b',
            'description': 'Fast Qwen 3.8 27B chat, coding, and multilingual model.',
            'capabilities': ['general', 'coding', 'writing', 'multilingual', 'translation'],
            'context_window': 128000,
            'free_tier': True,
        },
        {
            'id': 'openai/gpt-oss-120b',
            'provider': 'groq',
            'name': 'Groq · openai/gpt-oss-120b',
            'description': 'Large open-weights reasoning and multilingual model on Groq.',
            'capabilities': ['general', 'coding', 'reasoning', 'research', 'multilingual'],
            'context_window': 128000,
            'free_tier': True,
        },
    ],
    'gemini': [
        {
            'id': 'gemini-2.5-flash',
            'provider': 'gemini',
            'name': 'Gemini · gemini-2.5-flash',
            'description': 'Balanced Google free-tier reasoning & universal multilingual model.',
            'capabilities': ['coding', 'reasoning', 'math', 'research', 'general', 'multilingual', 'translation'],
            'context_window': 1000000,
            'free_tier': True,
        },
        {
            'id': 'gemini-flash-lite-latest',
            'provider': 'gemini',
            'name': 'Gemini · gemini-flash-lite-latest',
            'description': 'Fast Google free-tier Flash Lite multilingual & document model.',
            'capabilities': ['general', 'summarization', 'document_analysis', 'writing', 'multilingual'],
            'context_window': 1000000,
            'free_tier': True,
        },
    ],
    'nvidia': [
        {
            'id': 'qwen/qwen4-35b-a3b',
            'provider': 'nvidia',
            'name': 'NVIDIA · Qwen4 35B A3B',
            'description': 'Fast Qwen4 35B MoE chat, multilingual, and live web synthesis model on NVIDIA NIM.',
            'capabilities': ['general', 'coding', 'reasoning', 'research', 'multilingual'],
            'context_window': 128000,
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
            'free_tier': True,
        },
    ],
}

_VERIFIED_PROVIDER_IDS = {
    'openrouter': {'openrouter/free'},
    'groq': {'openai/gpt-oss-20b', 'qwen/qwen3.8-27b', 'openai/gpt-oss-120b'},
    'gemini': {'gemini-2.5-flash', 'gemini-flash-lite-latest'},
    'nvidia': {'qwen/qwen4-35b-a3b'},
}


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


def _fetch_openrouter_free_models() -> list[dict]:
    cached, ts = _CACHE['openrouter']
    now = time.time()
    if cached is not None and now - ts < 600:
        return cached
    models = list(STATIC_FREE_MODELS['openrouter'])
    key = os.getenv('OPENROUTER_API_KEY', '').strip()
    if key:
        try:
            resp = requests.get(
                PROVIDERS['openrouter']['models_url'],
                headers={'Authorization': f'Bearer {key}'},
                timeout=4,
            )
            if resp.status_code == 200:
                live_free_ids = set()
                for item in resp.json().get('data', []):
                    pricing = item.get('pricing') or {}
                    mid = item.get('id', '')
                    if str(pricing.get('prompt')) == '0' and str(pricing.get('completion')) == '0' and mid:
                        live_free_ids.add(mid)
                filtered = [
                    m for m in STATIC_FREE_MODELS['openrouter']
                    if m['id'] == 'openrouter/free' or m['id'] in live_free_ids
                ]
                if filtered:
                    models = filtered
        except Exception:
            pass
    _CACHE['openrouter'] = (models, now)
    return models


def _fetch_verified_models(pid: str) -> list[dict]:
    cached, ts = _CACHE[pid]
    now = time.time()
    if cached is not None and now - ts < 600:
        return cached
    allowed = _VERIFIED_PROVIDER_IDS.get(pid)
    models = list(STATIC_FREE_MODELS[pid])
    key = os.getenv(PROVIDERS[pid]['key_env'], '').strip()
    if key and pid in ('groq', 'nvidia'):
        try:
            resp = requests.get(
                PROVIDERS[pid]['models_url'],
                headers={'Authorization': f'Bearer {key}'},
                timeout=4,
            )
            if resp.status_code == 200:
                live_ids = {item.get('id', '') for item in resp.json().get('data', [])}
                filtered = [m for m in STATIC_FREE_MODELS[pid] if not allowed or m['id'] in (live_ids & allowed)]
                if filtered:
                    models = filtered
        except Exception:
            pass
    elif key and pid == 'gemini':
        try:
            resp = requests.get(f"{PROVIDERS['gemini']['models_url']}?key={key}", timeout=4)
            if resp.status_code == 200:
                live_ids = {item.get('name', '').replace('models/', '') for item in resp.json().get('models', [])}
                filtered = [m for m in STATIC_FREE_MODELS['gemini'] if m['id'] in (live_ids & allowed)]
                if filtered:
                    models = filtered
        except Exception:
            pass
    _CACHE[pid] = (models, now)
    return models


def _fetch_ollama_models() -> list[dict]:
    cached, ts = _CACHE['ollama']
    now = time.time()
    if cached is not None and now - ts < 30:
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
                        'context_window': None,
                        'free_tier': True,
                    })
    except Exception:
        found = []
    _CACHE['ollama'] = (found, now)
    return found


def catalog() -> dict:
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

        if pid == 'openrouter':
            plist = _fetch_openrouter_free_models()
        elif pid == 'ollama':
            plist = _fetch_ollama_models()
        else:
            plist = _fetch_verified_models(pid)

        providers_out.append({
            'id': pid,
            'name': cfg['name'],
            'description': cfg['description'],
            'available': True,
            'status_reason': status_reason,
            'default_model': plist[0]['id'] if plist else cfg['default_model'],
            'free_only': True,
        })
        for m in plist:
            models_out.append({
                **m,
                'provider_name': cfg['name'],
                'available': True,
                'status_reason': status_reason,
            })
    return {'providers': providers_out, 'models': models_out}


def _verify_zero_cost(provider: str, model_id: str | None) -> str:
    enabled, reason = is_provider_enabled(provider)
    if not enabled:
        raise ValueError(f'Provider not enabled ({reason}). Configure a verified free-tier key first.')
    cat = catalog()['models']
    allowed_ids = [m['id'] for m in cat if m['provider'] == provider]
    chosen = model_id or (allowed_ids[0] if allowed_ids else PROVIDERS[provider]['default_model'])
    if chosen not in allowed_ids:
        if provider == 'openrouter':
            chosen = 'openrouter/free'
        elif allowed_ids:
            chosen = allowed_ids[0]
        else:
            raise ValueError('No verified free models available for this provider.')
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
    payload = {
        'model': model_id,
        'messages': messages,
        'max_tokens': max(max_tokens, 2048) if provider in ('openrouter', 'groq', 'nvidia') else max_tokens,
        'temperature': temperature,
        'stream': stream,
    }
    if provider == 'openrouter':
        payload['reasoning'] = {'effort': 'low', 'exclude': True}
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
            error_message=error_message[:255],
            detected_language=detected_lang,
            target_language=target_lang,
            is_translation=is_trans,
        )
    except Exception:
        pass


def _format_provider_error(status_code: int, resp_text: str) -> str:
    if status_code == 402:
        return 'Provider requires billing / has 0 free balance (HTTP 402). Blocked by zero-cost policy.'
    if status_code == 429:
        return 'Free-tier rate limit or quota reached (HTTP 429). Wait briefly or switch to another free provider. No paid fallback was used.'
    if status_code in (401, 403):
        return f'Provider authentication failed (HTTP {status_code}). Check your API key in backend/.env.'
    return f'Provider unavailable (HTTP {status_code}). No paid fallback was used.'


def reply(provider: str, messages: list[dict], model_id: str | None = None, temperature: float = 0.7, max_tokens: int = 2048, user=None, endpoint: str = 'chat', lang_meta: dict | None = None) -> dict:
    chosen_model = _verify_zero_cost(provider, model_id)
    url, headers, payload = _build_request(provider, chosen_model, messages, temperature, max_tokens, stream=False)
    attempts = 2 if (provider == 'openrouter' and chosen_model == 'openrouter/free') else 1
    for attempt in range(attempts):
        t0 = time.monotonic()
        try:
            r = requests.post(url, headers=headers, json=payload, timeout=(10, 45))
        except requests.RequestException as exc:
            dur = int((time.monotonic() - t0) * 1000)
            if attempt + 1 < attempts:
                continue
            _log_usage(user, provider, chosen_model, endpoint, 503, dur, False, error_message=str(exc), lang_meta=lang_meta)
            raise ValueError('Network error reaching AI provider. No paid fallback was used.')
        dur = int((time.monotonic() - t0) * 1000)
        r.encoding = 'utf-8'
        if r.status_code != 200:
            if attempt + 1 < attempts and r.status_code in (429, 502, 503):
                continue
            msg = _format_provider_error(r.status_code, r.text)
            _log_usage(user, provider, chosen_model, endpoint, r.status_code, dur, False, error_message=msg, lang_meta=lang_meta)
            raise ValueError(msg)
        data = json.loads(r.content.decode('utf-8', errors='replace'))
        choices = data.get('choices') or [{}]
        content = _extract_message_text(choices[0].get('message') or {})
        if not str(content or '').strip():
            if attempt + 1 < attempts:
                continue
            _log_usage(user, provider, data.get('model') or chosen_model, endpoint, 502, dur, False, error_message='Empty model response', lang_meta=lang_meta)
            raise ValueError('Model returned an empty response. Try again or select another free model.')
        usage = data.get('usage') or {}
        actual_model = data.get('model') or chosen_model
        _log_usage(user, provider, actual_model, endpoint, 200, dur, True, usage=usage, lang_meta=lang_meta)
        return {
            'content': content,
            'provider': provider,
            'model': actual_model,
            'duration_ms': dur,
            'token_count': int(usage.get('total_tokens') or (usage.get('prompt_tokens', 0) + usage.get('completion_tokens', 0))),
        }


def stream_reply(provider: str, messages: list[dict], model_id: str | None = None, temperature: float = 0.7, max_tokens: int = 2048, user=None, lang_meta: dict | None = None):
    chosen_model = _verify_zero_cost(provider, model_id)
    url, headers, payload = _build_request(provider, chosen_model, messages, temperature, max_tokens, stream=True)
    attempts = 2 if (provider == 'openrouter' and chosen_model == 'openrouter/free') else 1
    t0 = time.monotonic()
    emitted_content = False
    for attempt in range(attempts):
        try:
            with requests.post(url, headers=headers, json=payload, stream=True, timeout=(10, 60)) as r:
                r.encoding = 'utf-8'
                if r.status_code != 200:
                    if attempt + 1 < attempts and r.status_code in (429, 502, 503):
                        continue
                    dur = int((time.monotonic() - t0) * 1000)
                    msg = _format_provider_error(r.status_code, r.text)
                    _log_usage(user, provider, chosen_model, 'chat_stream', r.status_code, dur, False, error_message=msg, lang_meta=lang_meta)
                    raise ValueError(msg)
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
                continue
            dur = int((time.monotonic() - t0) * 1000)
            _log_usage(user, provider, chosen_model, 'chat_stream', 503, dur, False, error_message=str(exc), lang_meta=lang_meta)
            raise ValueError('Streaming connection interrupted.')
    dur = int((time.monotonic() - t0) * 1000)
    _log_usage(user, provider, chosen_model, 'chat_stream', 200, dur, True, lang_meta=lang_meta)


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

    client = genai.Client(api_key=key)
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
        err_s = str(exc)
        status = 429 if '429' in err_s or 'quota' in err_s.lower() else 503
        msg = _format_provider_error(status, err_s) if status == 429 else f'Gemini multimodal request failed: {err_s[:180]}'
        _log_usage(user, 'gemini', chosen_model, 'chat_multimodal_stream', status, dur, False, error_message=msg, lang_meta=lang_meta)
        raise ValueError(msg)

    dur = int((time.monotonic() - t0) * 1000)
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
