import datetime
import json
import os
import re
import threading
from typing import Any

from django.db import connection
from django.db.models import Q
from django.utils import timezone

from apps.assistant.models import (
    AssistantProfile,
    ConsentPreference,
    ConversationSummary,
    UserMemory,
    UserPreference,
)
from services.rag_engine.rag import _dense_cosine, _gemini_embed_texts, cosine_similarity, embed_text

_SECRET_GUARD_RE = re.compile(
    r'(?:\bpassword\b|\bpasscode\b|\bpin\s*code\b|\botp\b|\bverification\s*code\b|\bapi[\s_-]*key\b|\bsecret[\s_-]*key\b|'
    r'\baccess[\s_-]*token\b|\bbearer\s+[a-z0-9\-._~+/]+=*|\bsk-[A-Za-z0-9]{12,}|\bre_[A-Za-z0-9_]{12,}|'
    r'\bxkeysib-[A-Za-z0-9\-]{16,}|\bAIza[0-9A-Za-z\-_]{20,}|\bghp_[0-9A-Za-z]{20,}|\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})',
    re.I,
)

_SENSITIVE_MEMORY_RE = re.compile(
    r'\b(?:medical\s+(?:diagnosis|condition|history)|disease|medication|prescription|blood\s+pressure|diabetes|'
    r'bank\s+balance|salary|income|net\s+worth|credit\s+score|aadhaar|passport|ssn|social\s+security|pan\s+number)\b',
    re.I,
)

PERSONALITY_PRESETS = {
    'friendly': {
        'label': 'Friendly Companion',
        'communication_style': 'Warm, natural, encouraging, conversational, and clear',
        'tone': 'Friendly & Supportive',
        'characteristics': ['empathetic', 'approachable', 'clear'],
    },
    'professional': {
        'label': 'Professional Assistant',
        'communication_style': 'Crisp, executive-ready, structured, polite, and concise',
        'tone': 'Professional & Objective',
        'characteristics': ['structured', 'precise', 'diplomatic'],
    },
    'study_coach': {
        'label': 'Study Coach',
        'communication_style': 'Patient, Socratic, builds intuition with examples and practice checks',
        'tone': 'Academic & Encouraging',
        'characteristics': ['pedagogical', 'step-by-step', 'patient'],
    },
    'productivity_coach': {
        'label': 'Productivity Coach',
        'communication_style': 'Action-oriented, prioritizes ruthlessly, gives realistic next steps',
        'tone': 'Focused & Practical',
        'characteristics': ['actionable', 'time-aware', 'realistic'],
    },
    'coding_mentor': {
        'label': 'Coding Mentor',
        'communication_style': 'Technical, highlights edge cases, clean architecture, and best practices',
        'tone': 'Analytical & Pragmatic',
        'characteristics': ['rigorous', 'clean-code', 'architectural'],
    },
    'motivational': {
        'label': 'Motivational Assistant',
        'communication_style': 'Uplifting, momentum-building, grounded in user wins without clichés',
        'tone': 'Energizing & Grounded',
        'characteristics': ['uplifting', 'resilient', 'celebrates progress'],
    },
    'custom': {
        'label': 'Custom Personality',
        'communication_style': 'Tailored to custom user preferences',
        'tone': 'Custom',
        'characteristics': [],
    },
}


def get_or_create_assistant_profile(user) -> AssistantProfile:
    prof, _ = AssistantProfile.objects.get_or_create(user=user)
    return prof


def get_or_create_consent(user) -> ConsentPreference:
    cp, _ = ConsentPreference.objects.get_or_create(user=user)
    return cp


def contains_secret_or_credential(text: str) -> bool:
    return bool(_SECRET_GUARD_RE.search(str(text or '')))


def is_sensitive_memory_text(text: str) -> bool:
    return bool(_SENSITIVE_MEMORY_RE.search(str(text or '')))


def _canonical_key_for(category: str, key: str, content: str) -> str:
    k = re.sub(r'[^a-z0-9_]+', '_', str(key or '').strip().lower()).strip('_')
    low = str(content or '').lower()
    if category == 'assistant_name' or k in ('assistant_name', 'bot_name', 'ai_name') or re.search(r'(?:assistant|your)\s+name\s+is\b', low):
        return 'assistant_name'
    if k:
        return k[:110]
    # Compact semantic fingerprint
    words = [w for w in re.findall(r'[a-z0-9\u0900-\u0d7f]+', low) if len(w) >= 3][:6]
    return f'{category}:{"_".join(words)}'[:110] if words else ''


def _sync_pgvector_column(mem: UserMemory):
    if connection.vendor != 'postgresql' or not mem.embedding_vector:
        return
    try:
        vec_literal = '[' + ','.join(str(float(x)) for x in mem.embedding_vector[:512]) + ']'
        with connection.cursor() as cur:
            cur.execute(
                """
                DO $$
                BEGIN
                    IF EXISTS (
                        SELECT 1 FROM information_schema.columns
                        WHERE table_schema = 'public' AND table_name = 'user_memories' AND column_name = 'embedding_pgvec'
                    ) THEN
                        UPDATE public.user_memories SET embedding_pgvec = %s::vector WHERE id = %s;
                    END IF;
                EXCEPTION WHEN OTHERS THEN
                    NULL;
                END
                $$;
                """,
                [vec_literal, mem.id],
            )
    except Exception:
        pass


def upsert_user_memory(
    user,
    content: str,
    *,
    category: str = 'general',
    memory_key: str = '',
    confidence: float = 0.92,
    source_type: str = 'explicit',
    source_conversation=None,
    allow_sensitive: bool = False,
) -> dict[str, Any]:
    clean = ' '.join(str(content or '').split()).strip()
    if not clean or len(clean) < 2:
        return {'saved': False, 'reason': 'empty_content'}
    if contains_secret_or_credential(clean):
        return {'saved': False, 'reason': 'secret_blocked', 'message': 'Secrets, passwords, OTPs, and tokens are never stored in AI memory.'}

    consent = get_or_create_consent(user)
    if not consent.memory_enabled:
        return {'saved': False, 'reason': 'memory_disabled', 'message': 'AI Memory is currently disabled in Privacy Settings.'}

    sensitive = category == 'sensitive' or is_sensitive_memory_text(clean)
    if sensitive and not (allow_sensitive and consent.sensitive_memory_consent) and not consent.sensitive_memory_consent:
        return {
            'saved': False,
            'reason': 'requires_sensitive_consent',
            'message': 'Saving sensitive personal details requires explicit Sensitive Memory Consent in Privacy Settings.',
        }

    eff_cat = category if category in dict(UserMemory.CATEGORY_CHOICES) else 'general'
    canon_key = _canonical_key_for(eff_cat, memory_key, clean)

    # Sync AssistantProfile name + UserPreference automatically when assistant name or style is updated
    if canon_key == 'assistant_name':
        m_name = re.search(
            r'(?:assistant(?:\'s)?\s+name\s+(?:is|as)|your\s+name\s+is|called|तुम्हारा\s+नाम|તમારું\s+નામ|name\s*[:=])\s+([^\n.,!?]{2,40})',
            clean,
            re.I,
        )
        extracted_name = (m_name.group(1).strip(' .!?,') if m_name else clean[:40]).strip()
        if extracted_name:
            prof = get_or_create_assistant_profile(user)
            prof.assistant_name = extracted_name[:64]
            prof.save(update_fields=['assistant_name', 'updated_at'])
            clean = f"The user assigned the assistant's name as {extracted_name[:64]}."

    sparse_vec = embed_text(clean)
    dense_list = _gemini_embed_texts([clean])
    dense_vec = dense_list[0] if dense_list else []

    existing = None
    if canon_key:
        existing = UserMemory.objects.filter(user=user, memory_key=canon_key, is_active=True).order_by('-updated_at').first()
    if not existing and source_type != 'inferred':
        # Check semantic duplicate / near-contradiction among active same-category memories
        for cand in UserMemory.objects.filter(user=user, is_active=True, category=eff_cat)[:40]:
            if cand.content.lower() == clean.lower() or cosine_similarity(sparse_vec, cand.sparse_vector or {}) >= 0.88:
                existing = cand
                break

    action = 'updated' if existing else 'created'
    if existing:
        existing.content = clean[:1000]
        existing.category = eff_cat
        existing.confidence = max(float(confidence), existing.confidence)
        existing.source_type = 'corrected' if source_type == 'corrected' else source_type
        if source_conversation is not None:
            existing.source_conversation = source_conversation
        existing.is_sensitive = sensitive
        existing.sparse_vector = sparse_vec
        if dense_vec:
            existing.embedding_vector = dense_vec
        existing.save()
        mem = existing
    else:
        mem = UserMemory.objects.create(
            user=user,
            category=eff_cat,
            memory_key=canon_key,
            content=clean[:1000],
            confidence=min(1.0, max(0.1, float(confidence))),
            source_type=source_type,
            source_conversation=source_conversation,
            is_sensitive=sensitive,
            is_active=True,
            sparse_vector=sparse_vec,
            embedding_vector=dense_vec,
        )
    _sync_pgvector_column(mem)

    if canon_key and eff_cat in ('assistant_name', 'preference', 'identity', 'schedule'):
        UserPreference.objects.update_or_create(
            user=user,
            key=canon_key[:80],
            defaults={
                'value': clean[:500],
                'category': eff_cat[:32],
                'confidence': mem.confidence,
                'source_conversation': source_conversation,
            },
        )
    return {'saved': True, 'action': action, 'memory': serialize_memory(mem)}


def _scrub_deleted_text_from_summaries(user, deleted_contents: list[str]):
    if not deleted_contents:
        return
    needles = []
    for txt in deleted_contents:
        clean = ' '.join(str(txt or '').split()).strip()
        if clean:
            needles.append(clean.lower())
            # Also extract named tokens like Jarvis if it was assistant_name
            m = re.search(r'name\s+as\s+([A-Za-z0-9\-_]{2,40})', clean, re.I)
            if m:
                needles.append(m.group(1).lower())
    for cs in ConversationSummary.objects.filter(user=user):
        low = (cs.summary_text or '').lower()
        if any(nd in low for nd in needles):
            lines = [ln for ln in cs.summary_text.splitlines() if not any(nd in ln.lower() for nd in needles)]
            if lines:
                cs.summary_text = '\n'.join(lines)
                cs.save(update_fields=['summary_text', 'updated_at'])
            else:
                cs.delete()


def delete_user_memory(user, memory_id_or_query: int | str) -> dict[str, Any]:
    deleted_contents: list[str] = []
    count = 0
    if isinstance(memory_id_or_query, int) or str(memory_id_or_query).isdigit():
        mem = UserMemory.objects.filter(user=user, pk=int(memory_id_or_query)).first()
        if mem:
            deleted_contents.append(mem.content)
            if mem.memory_key == 'assistant_name':
                prof = get_or_create_assistant_profile(user)
                prof.assistant_name = 'NexusAI'
                prof.save(update_fields=['assistant_name', 'updated_at'])
            UserPreference.objects.filter(user=user, key=mem.memory_key).delete()
            mem.delete()
            count = 1
    else:
        q = str(memory_id_or_query or '').strip()
        tokens = [t.lower() for t in re.findall(r'[A-Za-z0-9\u0900-\u0d7f]{3,}', q) if t.lower() not in ('forget', 'delete', 'remove', 'memory', 'this', 'that', 'about')]
        matches = list(UserMemory.objects.filter(user=user, is_active=True)[:100])
        q_sparse = embed_text(q)
        scored = []
        for m in matches:
            text_l = f'{m.memory_key} {m.category} {m.content}'.lower()
            overlap = sum(1 for t in tokens if t in text_l)
            sc = cosine_similarity(q_sparse, m.sparse_vector or {}) + overlap * 0.25
            if sc >= 0.25 or (tokens and overlap >= 1):
                scored.append((sc, m))
        scored.sort(key=lambda x: -x[0])
        for _, m in scored[:3]:
            deleted_contents.append(m.content)
            if m.memory_key == 'assistant_name':
                prof = get_or_create_assistant_profile(user)
                prof.assistant_name = 'NexusAI'
                prof.save(update_fields=['assistant_name', 'updated_at'])
            if m.memory_key:
                UserPreference.objects.filter(user=user, key=m.memory_key).delete()
            m.delete()
            count += 1
    _scrub_deleted_text_from_summaries(user, deleted_contents)
    return {'deleted': count, 'deleted_contents': deleted_contents}


def wipe_all_user_memories(user) -> dict[str, int]:
    mem_del, _ = UserMemory.objects.filter(user=user).delete()
    pref_del, _ = UserPreference.objects.filter(user=user).delete()
    sum_del, _ = ConversationSummary.objects.filter(user=user).delete()
    prof = get_or_create_assistant_profile(user)
    prof.assistant_name = 'NexusAI'
    prof.custom_instructions = ''
    prof.save(update_fields=['assistant_name', 'custom_instructions', 'updated_at'])
    return {'deleted_memories': mem_del, 'deleted_preferences': pref_del, 'deleted_summaries': sum_del}


def retrieve_relevant_memories(user, query_text: str, *, top_k: int = 8) -> list[dict[str, Any]]:
    if not user or not getattr(user, 'is_authenticated', False):
        return []
    consent = get_or_create_consent(user)
    if not consent.memory_enabled:
        return []

    qs = UserMemory.objects.filter(user=user, is_active=True)
    if not consent.sensitive_memory_consent:
        qs = qs.filter(is_sensitive=False)
    candidates = list(qs.order_by('-confidence', '-updated_at')[:120])
    if not candidates:
        return []

    q_clean = str(query_text or '').strip()
    q_sparse = embed_text(q_clean)
    has_dense = any(m.embedding_vector for m in candidates)
    q_dense_list = _gemini_embed_texts([q_clean]) if (q_clean and has_dense) else []
    q_dense = q_dense_list[0] if q_dense_list else []

    now = timezone.now()
    scored: list[tuple[float, UserMemory]] = []
    for m in candidates:
        sp = cosine_similarity(q_sparse, m.sparse_vector or {})
        dn = _dense_cosine(q_dense, m.embedding_vector or []) if (q_dense and m.embedding_vector) else 0.0
        sem = (0.65 * dn + 0.35 * sp) if q_dense else sp
        recency_days = max(0.0, (now - (m.updated_at or now)).total_seconds() / 86400.0)
        rec_boost = max(0.0, 0.12 * (1.0 / (1.0 + recency_days / 14.0)))
        pin_boost = 0.45 if m.category in ('assistant_name', 'identity', 'preference') else 0.0
        score = sem + rec_boost + pin_boost + (0.08 * float(m.confidence or 0.8))
        if score > 0.08 or m.category in ('assistant_name', 'identity'):
            scored.append((score, m))

    scored.sort(key=lambda x: -x[0])
    selected = [m for _, m in scored[:top_k]]
    if selected:
        UserMemory.objects.filter(pk__in=[m.pk for m in selected]).update(last_accessed_at=now)
    return [serialize_memory(m) for m in selected]


def serialize_memory(m: UserMemory) -> dict[str, Any]:
    return {
        'id': m.id,
        'uuid': str(m.uuid),
        'category': m.category,
        'memory_key': m.memory_key,
        'content': m.content,
        'confidence': round(float(m.confidence or 0.0), 2),
        'source_type': m.source_type,
        'source_conversation_id': m.source_conversation_id,
        'is_sensitive': m.is_sensitive,
        'last_accessed_at': m.last_accessed_at.isoformat() if m.last_accessed_at else None,
        'created_at': m.created_at.isoformat() if m.created_at else None,
        'updated_at': m.updated_at.isoformat() if m.updated_at else None,
    }


def extract_memories_and_summary(user, conversation, user_text: str, assistant_text: str) -> dict[str, Any]:
    """
    Structured long-term memory & rolling conversation summary extractor using existing free Gemini / Groq keys.
    Strictly blocks credentials, requires sensitive consent, deduplicates contradictions, and skips noise.
    """
    consent = get_or_create_consent(user)
    if not consent.memory_enabled:
        return {'saved_count': 0, 'skipped': 'memory_disabled'}

    raw_u = ' '.join(str(user_text or '').split()).strip()
    if len(raw_u) < 6 or contains_secret_or_credential(raw_u):
        return {'saved_count': 0, 'skipped': 'too_short_or_secret'}

    # Deterministic name / explicit memory catch first (instant, zero latency)
    saved_items: list[dict[str, Any]] = []
    name_m = re.search(
        r'\b(?:your\s+name\s+is|call\s+yourself|from\s+now\s+on\s+(?:you\s+are|i\'?ll\s+call\s+you)|rename\s+yourself\s+to|change\s+your\s+name\s+to)\s+([A-Za-z0-9][A-Za-z0-9_\-\s]{1,32})',
        raw_u,
        re.I,
    )
    if name_m:
        nm = name_m.group(1).strip(' .!?,')
        r = upsert_user_memory(
            user,
            f"The user assigned the assistant's name as {nm}.",
            category='assistant_name',
            memory_key='assistant_name',
            confidence=0.99,
            source_type='explicit',
            source_conversation=conversation,
        )
        if r.get('saved'):
            saved_items.append(r['memory'])

    # LLM extraction for structured personal facts & rolling conversation summary
    extracted = _call_lightweight_memory_extractor(raw_u, str(assistant_text or '')[:800])
    for item in (extracted.get('memories') or [])[:4]:
        if not isinstance(item, dict):
            continue
        content = str(item.get('content') or '').strip()
        if not content:
            continue
        cat = str(item.get('category') or 'general').strip().lower()
        key = str(item.get('key') or '').strip()
        conf = float(item.get('confidence') or 0.85)
        r = upsert_user_memory(
            user,
            content,
            category=cat,
            memory_key=key,
            confidence=conf,
            source_type='inferred',
            source_conversation=conversation,
        )
        if r.get('saved'):
            saved_items.append(r['memory'])

    summary_txt = str(extracted.get('summary') or '').strip()
    if summary_txt and conversation is not None and not contains_secret_or_credential(summary_txt):
        last_msg = conversation.messages.order_by('-id').values_list('id', flat=True).first() or 0
        ConversationSummary.objects.update_or_create(
            conversation=conversation,
            defaults={
                'user': user,
                'summary_text': summary_txt[:1500],
                'topics': [str(t)[:40] for t in (extracted.get('topics') or [])[:6]],
                'last_message_id': last_msg,
            },
        )

    return {'saved_count': len(saved_items), 'memories': saved_items}


def _call_lightweight_memory_extractor(user_text: str, assistant_text: str) -> dict[str, Any]:
    prompt = (
        "Extract ONLY genuine, reusable long-term personal facts or preferences explicitly stated by the user "
        "(user's name, profession, study topics, skills, habits, schedule, assistant nickname, language/style preference, goals). "
        "NEVER extract passwords, API keys, OTPs, secrets, transient greetings, or facts not clearly stated.\n"
        "Return STRICT JSON ONLY:\n"
        '{"memories":[{"category":"identity|assistant_name|preference|goal|habit|schedule|skill|education|interest|sensitive","key":"short_snake_key","content":"Third-person concise fact","confidence":0.9}],"topics":["topic"],"summary":"1-2 sentence neutral summary of what user asked and outcome"}\n\n'
        f"User message: {user_text[:1200]}\nAssistant reply snippet: {assistant_text[:600]}"
    )
    gem_key = os.getenv('GEMINI_API_KEY', '').strip()
    if gem_key and os.getenv('CONFIRM_GEMINI_FREE', 'false').lower() == 'true':
        try:
            from google import genai
            from google.genai import types
            client = genai.Client(api_key=gem_key, http_options=types.HttpOptions(timeout=6000))
            for mid in ('gemini-3.5-flash-lite', 'gemini-2.5-flash'):
                try:
                    resp = client.models.generate_content(
                        model=mid,
                        contents=prompt,
                        config=types.GenerateContentConfig(temperature=0.0, max_output_tokens=420),
                    )
                    raw = str(getattr(resp, 'text', '') or '').strip()
                    raw = re.sub(r'^```[a-zA-Z]*\s*|\s*```$', '', raw)
                    m = re.search(r'\{[\s\S]*\}', raw)
                    if m:
                        data = json.loads(m.group(0))
                        if isinstance(data, dict):
                            return data
                except Exception:
                    continue
        except Exception:
            pass
    return {'memories': [], 'topics': [], 'summary': ''}


def schedule_memory_extraction_async(user, conversation, user_text: str, assistant_text: str):
    if not user or not getattr(user, 'is_authenticated', False):
        return
    uid = user.id
    cid = conversation.id if conversation else None

    def _worker():
        try:
            from django.contrib.auth.models import User as DjangoUser
            from core.models import Conversation as CoreConv
            u = DjangoUser.objects.filter(pk=uid).first()
            if not u:
                return
            conv = CoreConv.objects.filter(pk=cid, user=u).first() if cid else None
            extract_memories_and_summary(u, conv, user_text, assistant_text)
        except Exception:
            pass

    threading.Thread(target=_worker, daemon=True, name='nexus-mem-extract').start()
