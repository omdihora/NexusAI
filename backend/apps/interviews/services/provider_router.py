import json
import os
import re
from typing import Any

import httpx


def _safe_parse_json(raw: str) -> dict[str, Any] | None:
    s = str(raw or '').strip()
    s = re.sub(r'^```[a-zA-Z]*\s*|\s*```$', '', s)
    m = re.search(r'\{[\s\S]*\}', s)
    if not m:
        return None
    try:
        obj = json.loads(m.group(0))
        return obj if isinstance(obj, dict) else None
    except Exception:
        return None


def call_interview_json_llm(
    system_instruction: str,
    payload: dict[str, Any],
    *,
    temperature: float = 0.25,
    max_tokens: int = 1000,
    timeout_sec: float = 18.0,
) -> tuple[dict[str, Any] | None, str, str]:
    """
    Reuses NexusAI's live-verified free-tier providers strictly (zero paid fallback):
      1. Google Gemini (`gemini-3.5-flash-lite` -> `gemini-2.5-flash`)
      2. Groq (`qwen/qwen3.8-27b`)
      3. OpenRouter (`openrouter/free`)
    Returns (parsed_json_or_none, model_used, error_message).
    """
    user_content = json.dumps(payload, ensure_ascii=False)
    last_err = 'No free-tier AI provider available.'

    # 1. Gemini (official google-genai SDK)
    gem_key = os.getenv('GEMINI_API_KEY', '').strip()
    if gem_key and os.getenv('CONFIRM_GEMINI_FREE', 'false').lower() == 'true':
        try:
            from google import genai
            from google.genai import types
            client = genai.Client(
                api_key=gem_key,
                http_options=types.HttpOptions(timeout=int(timeout_sec * 1000)),
            )
            for mid in ('gemini-3.5-flash-lite', 'gemini-2.5-flash'):
                try:
                    resp = client.models.generate_content(
                        model=mid,
                        contents=user_content,
                        config=types.GenerateContentConfig(
                            system_instruction=system_instruction,
                            response_mime_type='application/json',
                            temperature=temperature,
                            max_output_tokens=max_tokens,
                        ),
                    )
                    parsed = _safe_parse_json(str(getattr(resp, 'text', '') or ''))
                    if parsed is not None:
                        return parsed, f'gemini:{mid}', ''
                    last_err = f'gemini:{mid}:invalid_json'
                except Exception as exc:
                    last_err = f'gemini:{mid}:{type(exc).__name__}'
                    continue
        except Exception as exc:
            last_err = f'gemini_init:{type(exc).__name__}'

    # 2. Groq free-tier fallback
    groq_key = os.getenv('GROQ_API_KEY', '').strip()
    if groq_key and os.getenv('CONFIRM_GROQ_FREE', 'false').lower() == 'true':
        try:
            r = httpx.post(
                'https://api.groq.com/openai/v1/chat/completions',
                headers={'Authorization': f'Bearer {groq_key}', 'Content-Type': 'application/json'},
                json={
                    'model': 'qwen/qwen3.8-27b',
                    'messages': [
                        {'role': 'system', 'content': system_instruction},
                        {'role': 'user', 'content': user_content},
                    ],
                    'temperature': temperature,
                    'max_tokens': max_tokens,
                    'response_format': {'type': 'json_object'},
                },
                timeout=timeout_sec,
            )
            if r.status_code == 200:
                txt = r.json()['choices'][0]['message']['content']
                parsed = _safe_parse_json(txt)
                if parsed is not None:
                    return parsed, 'groq:qwen/qwen3.8-27b', ''
            last_err = f'groq:http_{r.status_code}'
        except Exception as exc:
            last_err = f'groq:{type(exc).__name__}'

    # 3. OpenRouter free router fallback
    or_key = os.getenv('OPENROUTER_API_KEY', '').strip()
    if or_key:
        try:
            r = httpx.post(
                'https://openrouter.ai/api/v1/chat/completions',
                headers={'Authorization': f'Bearer {or_key}', 'Content-Type': 'application/json'},
                json={
                    'model': 'openrouter/free',
                    'messages': [
                        {'role': 'system', 'content': system_instruction},
                        {'role': 'user', 'content': user_content},
                    ],
                    'temperature': temperature,
                    'max_tokens': max_tokens,
                },
                timeout=timeout_sec,
            )
            if r.status_code == 200:
                txt = r.json()['choices'][0]['message']['content']
                parsed = _safe_parse_json(txt)
                if parsed is not None:
                    return parsed, 'openrouter:openrouter/free', ''
            last_err = f'openrouter:http_{r.status_code}'
        except Exception as exc:
            last_err = f'openrouter:{type(exc).__name__}'

    return None, '', last_err
