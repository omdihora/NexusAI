import datetime
import json
import os
import re
import threading
import time
from typing import Any

from django.db import close_old_connections, connection, transaction
from django.db.models import Avg, Count, Q
from django.utils import timezone

from apps.assistant.models import (
    AssistantProfile,
    ConsentPreference,
    ConversationSummary,
    MemoryEmbedding,
    MemoryOperationLog,
    MemorySource,
    MemoryVersion,
    UserMemory,
    UserPreference,
)
from services.rag_engine.rag import _dense_cosine, _gemini_embed_texts, cosine_similarity, embed_text
from .memory_config import get_memory_config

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

_THIRD_PARTY_OR_HYPO_RE = re.compile(
    r'\b(?:my\s+(?:friend|brother|sister|father|dad|mother|mom|cousin|colleague|boss|wife|husband|partner|son|daughter|uncle|aunt|teacher|mentor)\b|'
    r'his\s+name|her\s+name|their\s+name|someone\s+(?:named|called)|for\s+example|e\.g\.|suppose\s+(?:my|i|a)|pretend\s+(?:my|i|that)|'
    r'imagine\s+(?:my|i|that)|in\s+(?:a|this)\s+(?:story|novel|fiction|movie|script)|hypothetically|character\s+named|fictional|he\s+said|she\s+said)',
    re.I,
)

_CORRECTION_CUE_RE = re.compile(
    r'\b(?:actually|correction|corrected|instead|wrong|fix\s+my|change\s+my|update\s+my|not\s+[A-Za-z0-9\s\-]{1,25},?\s*(?:it\s*is|it\'?s|i\s*am|my))\b|'
    r'(?:असल\s+में|सही\s+करो|बदल\s+दो|સુધારો|બદલી\s+નાખો|ખરેખર)',
    re.I,
)

HIGH_STAKES_PROFILE_KEYS = frozenset({'full_name', 'date_of_birth', 'reported_age'})
CORE_PROFILE_KEYS = (
    'full_name',
    'date_of_birth',
    'reported_age',
    'assistant_name',
    'occupation',
    'education',
    'city_location',
    'working_hours',
)

_MONTH_MAP = {
    'jan': 1, 'january': 1,
    'feb': 2, 'february': 2,
    'mar': 3, 'march': 3,
    'apr': 4, 'april': 4,
    'may': 5,
    'jun': 6, 'june': 6,
    'jul': 7, 'july': 7,
    'aug': 8, 'august': 8,
    'sep': 9, 'sept': 9, 'september': 9,
    'oct': 10, 'october': 10,
    'nov': 11, 'november': 11,
    'dec': 12, 'december': 12,
}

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


def _log_memory_op(
    *,
    user=None,
    operation: str,
    status: str = 'success',
    provider_used: str = '',
    facts_extracted: int = 0,
    facts_saved: int = 0,
    memories_retrieved: int = 0,
    duration_ms: int = 0,
    error_message: str = '',
):
    """Records sanitized operational metrics ONLY — never private memory contents."""
    try:
        sanitized_err = str(error_message or '')[:240]
        if contains_secret_or_credential(sanitized_err):
            sanitized_err = 'Redacted error detail'
        MemoryOperationLog.objects.create(
            user=user if (user and getattr(user, 'is_authenticated', False)) else None,
            operation=str(operation or 'unknown')[:24],
            status=str(status or 'success')[:16],
            provider_used=str(provider_used or '')[:64],
            facts_extracted=max(0, int(facts_extracted or 0)),
            facts_saved=max(0, int(facts_saved or 0)),
            memories_retrieved=max(0, int(memories_retrieved or 0)),
            duration_ms=max(0, int(duration_ms or 0)),
            error_message=sanitized_err,
        )
    except Exception:
        pass


def get_or_create_assistant_profile(user) -> AssistantProfile:
    prof, _ = AssistantProfile.objects.get_or_create(user=user)
    return prof


def get_or_create_consent(user) -> ConsentPreference:
    cfg = get_memory_config()
    cp, _ = ConsentPreference.objects.get_or_create(
        user=user,
        defaults={'retention_policy': cfg['memory_retention_policy']},
    )
    return cp


def contains_secret_or_credential(text: str) -> bool:
    return bool(_SECRET_GUARD_RE.search(str(text or '')))


def is_sensitive_memory_text(text: str) -> bool:
    return bool(_SENSITIVE_MEMORY_RE.search(str(text or '')))


def compute_age_from_dob(dob_iso: str, today_local: datetime.date | None = None) -> int | None:
    if not dob_iso:
        return None
    try:
        born = datetime.date.fromisoformat(str(dob_iso).strip()[:10])
    except ValueError:
        return None
    ref = today_local or timezone.localdate()
    if born > ref or born.year < 1900:
        return None
    return ref.year - born.year - ((ref.month, ref.day) < (born.month, born.day))


def _parse_dob_to_iso(raw_dob: str) -> str | None:
    s = str(raw_dob or '').strip()
    if not s:
        return None
    # ISO YYYY-MM-DD
    m = re.match(r'^(\d{4})[-/\.](\d{1,2})[-/\.](\d{1,2})$', s)
    if m:
        y, mo, d = int(m.group(1)), int(m.group(2)), int(m.group(3))
        try:
            return datetime.date(y, mo, d).isoformat()
        except ValueError:
            return None
    # DD/MM/YYYY or DD-MM-YYYY
    m = re.match(r'^(\d{1,2})[-/\.](\d{1,2})[-/\.](\d{4})$', s)
    if m:
        d, mo, y = int(m.group(1)), int(m.group(2)), int(m.group(3))
        try:
            return datetime.date(y, mo, d).isoformat()
        except ValueError:
            return None
    # 30th September 2004 / 30 Sep 2004
    m = re.match(r'^(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+),?\s+(\d{4})$', s, re.I)
    if m and m.group(2).lower() in _MONTH_MAP:
        d, mo, y = int(m.group(1)), _MONTH_MAP[m.group(2).lower()], int(m.group(3))
        try:
            return datetime.date(y, mo, d).isoformat()
        except ValueError:
            return None
    # September 30, 2004 / Sep 30th 2004
    m = re.match(r'^([A-Za-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$', s, re.I)
    if m and m.group(1).lower() in _MONTH_MAP:
        mo, d, y = _MONTH_MAP[m.group(1).lower()], int(m.group(2)), int(m.group(3))
        try:
            return datetime.date(y, mo, d).isoformat()
        except ValueError:
            return None
    return None


def _is_quoted_or_hypothetical_clause(text: str) -> bool:
    t = str(text or '').strip()
    if not t:
        return True
    if _THIRD_PARTY_OR_HYPO_RE.search(t):
        return True
    if (t.startswith('"') and t.endswith('"')) or (t.startswith("'") and t.endswith("'")):
        return True
    return False


def _detect_language_hint(text: str) -> str:
    t = str(text or '')
    if re.search(r'[\u0A80-\u0AFF]', t):
        return 'gu'
    if re.search(r'[\u0900-\u097F]', t):
        return 'hi'
    low = t.lower()
    if re.search(r'\b(?:mera\s+naam|meri\s+umar|main\s+.*hoon|janamdin|yaad\s+rakho|tumhara\s+naam)\b', low):
        return 'hi-Latn'
    if re.search(r'\b(?:maru\s+naam|mari\s+umar|hu\s+.*chu|yaad\s+rakho|tamaru\s+naam)\b', low):
        return 'gu-Latn'
    return 'en'


def extract_structured_profile_facts_deterministic(text: str, today_local: datetime.date | None = None) -> list[dict[str, Any]]:
    """
    Fast, zero-latency multilingual (EN/HI/GU/Hinglish/Gujlish) multi-fact extractor.
    Handles single messages containing multiple facts (e.g. name + age + DOB simultaneously).
    Strictly rejects third-party, quoted, and hypothetical statements.
    """
    raw = ' '.join(str(text or '').split()).strip()
    if len(raw) < 4 or contains_secret_or_credential(raw):
        return []
    if _is_quoted_or_hypothetical_clause(raw):
        return []
    # Strip inline quoted examples so facts inside quotes are not extracted
    cleaned = re.sub(r'["“][^"”]{4,}["”]', ' ', raw)
    lang = _detect_language_hint(raw)
    is_corr = bool(_CORRECTION_CUE_RE.search(raw))
    facts: list[dict[str, Any]] = []

    def _add(key: str, category: str, mtype: str, content: str, s_val: dict[str, Any], conf: float = 0.96, imp: float = 0.9):
        if any(f['memory_key'] == key for f in facts):
            return
        facts.append({
            'memory_key': key,
            'category': category,
            'memory_type': mtype,
            'content': content,
            'structured_value': s_val,
            'confidence': conf,
            'importance': imp,
            'language': lang,
            'is_explicit_correction': is_corr,
        })

    # 1. Full name (EN / Hinglish / Gujlish / HI / GU)
    name_patterns = [
        r'(?:\b(?:my\s+(?:full\s+)?name\s+(?:is|to)|change\s+my\s+(?:full\s+)?name\s+to|update\s+my\s+(?:full\s+)?name\s+to|actually\s+my\s+name\s+is|call\s+me)\s+)([A-Za-z][A-Za-z\.\'\-\s]{1,50}?)(?=\s*(?:,|and\b|my\s+age\b|my\s+date\b|my\s+dob\b|my\s+birthday\b|i\s+am\b|i\'?m\b|born\b|from\b|living\b|[.!?;]|$))',
        r'(?:\b(?:mera\s+(?:pura\s+)?naam|maru\s+(?:puru\s+)?naam)\s+)([A-Za-z][A-Za-z\.\'\-\s]{1,40}?)(?=\s*(?:hai\b|che\b|chhe\b|,|ane\b|aur\b|meri\b|mari\b|[.!?;]|$))',
        r'(?:मेरा\s+(?:पूरा\s+)?नाम)\s+([^\s,।.!?]{2,25}(?:\s+[^\s,।.!?]{2,25}){0,2})(?=\s*(?:है|हैं|,|और|मेरी|मेरा|[।.!?]|$))',
        r'(?:મારું\s+(?:પૂરું\s+)?નામ)\s+([^\s,।.!?]{2,25}(?:\s+[^\s,।.!?]{2,25}){0,2})(?=\s*(?:છે|,|અને|મારી|મારો|[।.!?]|$))',
    ]
    for pat in name_patterns:
        m = re.search(pat, cleaned, re.I)
        if m:
            nm = re.sub(r'\s+', ' ', m.group(1)).strip(' .,!?:;\'"-')
            bad = {'what', 'who', 'not', 'here', 'fine', 'good', 'doing', 'asking', 'nexusai', 'jarvis', 'a', 'an', 'the'}
            if len(nm) >= 2 and nm.lower() not in bad and not re.search(r'\d', nm):
                _add(
                    'full_name', 'identity', 'profile',
                    f"The user's full name is {nm}.",
                    {'full_name': nm},
                    conf=0.98, imp=1.0,
                )
                break

    # 2. Date of birth (EN / Hinglish / Gujlish / HI / GU)
    dob_patterns = [
        r'(?:\b(?:my\s+(?:date\s+of\s+birth|dob|birthday|birth\s+date)\s+(?:is|was|to|:)|i\s+was\s+born\s+on)\s+)(\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]+,?\s+\d{4}|[A-Za-z]+\s+\d{1,2}(?:st|nd|rd|th)?,?\s+\d{4}|\d{4}[-/\.]\d{1,2}[-/\.]\d{1,2}|\d{1,2}[-/\.]\d{1,2}[-/\.]\d{4})',
        r'(?:\b(?:mera\s+janamdin|meri\s+birth\s*date|maro\s+janamdivas|mari\s+birth\s*date)\s+(?:hai|che|chhe|is)?\s*)(\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]+,?\s+\d{4}|[A-Za-z]+\s+\d{1,2}(?:st|nd|rd|th)?,?\s+\d{4}|\d{4}[-/\.]\d{1,2}[-/\.]\d{1,2}|\d{1,2}[-/\.]\d{1,2}[-/\.]\d{4})',
        r'(?:मेरी\s+जन्मतिथि|मेरा\s+जन्मदिन|મારી\s+જન્મતારીખ|મારો\s+જન્મદિવસ)\s*(\d{4}[-/\.]\d{1,2}[-/\.]\d{1,2}|\d{1,2}[-/\.]\d{1,2}[-/\.]\d{4}|\d{1,2}\s+[A-Za-z\u0900-\u0AFF]+\s+\d{4})',
    ]
    for pat in dob_patterns:
        m = re.search(pat, cleaned, re.I)
        if m:
            iso = _parse_dob_to_iso(m.group(1))
            if iso:
                age_calc = compute_age_from_dob(iso, today_local)
                s_val = {'date_of_birth': iso}
                if age_calc is not None:
                    s_val['calculated_age'] = age_calc
                _add(
                    'date_of_birth', 'identity', 'profile',
                    f"The user's date of birth is {iso}.",
                    s_val,
                    conf=0.99, imp=1.0,
                )
                break

    # 3. Reported age (EN / Hinglish / Gujlish / HI / GU)
    age_patterns = [
        r'(?:\b(?:my\s+age\s+(?:is|to)|age\s*[:=]|i\s+am|i\'?m)\s+)(\d{1,3})(?:\s*(?:years?\s+old|yrs?\s+old|yo))?(?=\s*(?:,|and\b|my\b|[.!?;]|$))',
        r'(?:\b(?:meri\s+umar|mari\s+umar|meri\s+age|mari\s+age)\s+)(\d{1,3})\b',
        r'(?:मेरी\s+उम्र|મારી\s+ઉંમર)\s*(\d{1,3})\b',
    ]
    for pat in age_patterns:
        m = re.search(pat, cleaned, re.I)
        if m:
            age_n = int(m.group(1))
            if 5 <= age_n <= 120:
                _add(
                    'reported_age', 'identity', 'profile',
                    f"The user reported their age as {age_n} years old.",
                    {'reported_age': age_n, 'reported_on': (today_local or timezone.localdate()).isoformat()},
                    conf=0.95, imp=0.85,
                )
                break

    # 4. Assistant assigned name
    asst_patterns = [
        r'\b(?:your\s+name\s+is|call\s+yourself|from\s+now\s+on\s+(?:you\s+are|i\'?ll\s+call\s+you)|rename\s+(?:yourself|assistant)\s+to|change\s+your\s+name\s+to)\s+([A-Za-z0-9][A-Za-z0-9_\-\s]{1,30})',
        r'\b(?:tumhara\s+naam|tamaru\s+naam)\s+([A-Za-z0-9][A-Za-z0-9_\-]{1,28})\s*(?:hai|che|chhe)?',
        r'(?:तुम्हारा\s+नाम|તમારું\s+નામ)\s+([^\s,।.!?]{2,30})',
    ]
    for pat in asst_patterns:
        m = re.search(pat, cleaned, re.I)
        if m:
            anm = m.group(1).strip(' .!?,')
            if anm:
                _add(
                    'assistant_name', 'assistant_name', 'personality',
                    f"The user assigned the assistant's name as {anm}.",
                    {'assistant_name': anm},
                    conf=0.99, imp=1.0,
                )
                break

    # 5. Working hours
    wh_m = re.search(
        r'\b(?:my\s+working\s+hours\s+are|update\s+my\s+working\s+hours\s+to|i\s+work\s+from)\s+([0-9]{1,2}(?::[0-9]{2})?\s*(?:am|pm)?\s*(?:to|-|–)\s*[0-9]{1,2}(?::[0-9]{2})?\s*(?:am|pm)?)',
        cleaned,
        re.I,
    )
    if wh_m:
        wh = ' '.join(wh_m.group(1).split()).strip(' .,!?')
        _add(
            'working_hours', 'schedule', 'routine',
            f"The user's working hours are {wh}.",
            {'working_hours': wh},
            conf=0.95, imp=0.85,
        )

    # 6. City / location statement
    city_m = re.search(
        r'\b(?:i\s+live\s+in|i\s+am\s+from|i\'?m\s+from|main\s+rehta\s+hoon|hu\s+rahu\s+chu)\s+([A-Za-z][A-Za-z\s]{1,36}?)(?=\s*(?:,|and\b|india\b|[.!?;]|$))',
        cleaned,
        re.I,
    )
    if city_m:
        city = ' '.join(city_m.group(1).split()).strip(' .,!?')
        if city.lower() not in ('here', 'there', 'a', 'the', 'my', 'home', 'office', 'india'):
            _add(
                'city_location', 'identity', 'profile',
                f"The user lives in {city}.",
                {'city': city},
                conf=0.92, imp=0.8,
            )

    # 7. Occupation / Education
    occ_m = re.search(
        r'\b(?:i\s+work\s+as\s+(?:an?\s+)?|my\s+(?:job|profession|occupation)\s+is\s+(?:an?\s+)?)([A-Za-z][A-Za-z0-9\s\-/]{2,55}?)(?=\s*(?:,|and\b|at\b|[.!?;]|$))',
        cleaned,
        re.I,
    )
    if occ_m:
        occ = occ_m.group(1).strip(' .,!?')
        _add(
            'occupation', 'identity', 'profile',
            f"The user works as {occ}.",
            {'occupation': occ},
            conf=0.93, imp=0.85,
        )

    edu_m = re.search(
        r'\b(?:i\s+(?:am\s+)?study(?:ing)?\s+|i\s+am\s+a\s+student\s+of\s+)([A-Za-z0-9][A-Za-z0-9\s\-\.\+]{2,60}?)(?=\s*(?:,|and\b|at\b|in\b|[.!?;]|$))',
        cleaned,
        re.I,
    )
    if edu_m:
        edu = edu_m.group(1).strip(' .,!?')
        if edu.lower() not in ('now', 'today', 'hard', 'for'):
            _add(
                'education', 'education', 'profile',
                f"The user studies {edu}.",
                {'education': edu},
                conf=0.92, imp=0.85,
            )

    return facts


def _canonical_key_for(category: str, key: str, content: str) -> str:
    k = re.sub(r'[^a-z0-9_]+', '_', str(key or '').strip().lower()).strip('_')
    low = str(content or '').lower()
    if category == 'assistant_name' or k in ('assistant_name', 'bot_name', 'ai_name') or re.search(r'(?:assistant|your)\s+name\s+is\b', low):
        return 'assistant_name'
    if k in ('name', 'user_name', 'full_name', 'fullname'):
        return 'full_name'
    if k in ('dob', 'date_of_birth', 'birthday', 'birth_date'):
        return 'date_of_birth'
    if k in ('age', 'reported_age', 'user_age'):
        return 'reported_age'
    if k in ('work_hours', 'working_hours', 'schedule_hours'):
        return 'working_hours'
    if k in ('city', 'location', 'hometown', 'city_location'):
        return 'city_location'
    if k:
        return k[:110]
    words = [w for w in re.findall(r'[a-z0-9\u0900-\u0d7f]+', low) if len(w) >= 3][:6]
    return f'{category}:{"_".join(words)}'[:110] if words else ''


def _infer_memory_type(category: str, memory_key: str) -> str:
    if memory_key in CORE_PROFILE_KEYS and memory_key != 'assistant_name' and memory_key != 'working_hours':
        return 'profile'
    if category == 'assistant_name' or memory_key == 'assistant_name':
        return 'personality'
    if category == 'identity':
        return 'profile'
    if category == 'preference':
        return 'preference'
    if category == 'goal':
        return 'goal'
    if category == 'habit':
        return 'habit'
    if category == 'schedule':
        return 'routine'
    return 'semantic'


def _sync_pgvector_column(mem: UserMemory, emb_rec: MemoryEmbedding | None = None):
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
            if emb_rec is not None:
                cur.execute(
                    """
                    DO $$
                    BEGIN
                        IF EXISTS (
                            SELECT 1 FROM information_schema.columns
                            WHERE table_schema = 'public' AND table_name = 'memory_embeddings' AND column_name = 'embedding_pgvec'
                        ) THEN
                            UPDATE public.memory_embeddings SET embedding_pgvec = %s::vector WHERE id = %s;
                        END IF;
                    EXCEPTION WHEN OTHERS THEN
                        NULL;
                    END
                    $$;
                    """,
                    [vec_literal, emb_rec.id],
                )
    except Exception:
        pass


def _is_high_stakes_conflict(existing: UserMemory, new_key: str, new_sval: dict[str, Any], new_content: str) -> bool:
    if new_key not in HIGH_STAKES_PROFILE_KEYS:
        return False
    old_sv = existing.structured_value if isinstance(existing.structured_value, dict) else {}
    if new_key == 'full_name':
        o = str(old_sv.get('full_name') or '').strip().lower()
        n = str(new_sval.get('full_name') or '').strip().lower()
        return bool(o and n and o != n)
    if new_key == 'date_of_birth':
        o = str(old_sv.get('date_of_birth') or '').strip()
        n = str(new_sval.get('date_of_birth') or '').strip()
        return bool(o and n and o != n)
    if new_key == 'reported_age':
        o = old_sv.get('reported_age')
        n = new_sval.get('reported_age')
        return bool(o is not None and n is not None and int(o) != int(n))
    return existing.content.strip().lower() != new_content.strip().lower()


def upsert_user_memory(
    user,
    content: str,
    *,
    category: str = 'general',
    memory_key: str = '',
    memory_type: str = '',
    structured_value: dict[str, Any] | None = None,
    confidence: float = 0.92,
    importance: float = 0.7,
    source_type: str = 'explicit',
    source_conversation=None,
    source_message=None,
    source_excerpt: str = '',
    language: str = 'en',
    allow_sensitive: bool = False,
    is_explicit_correction: bool = False,
    provider_used: str = '',
) -> dict[str, Any]:
    t0 = time.monotonic()
    cfg = get_memory_config()
    if not cfg['enable_persistent_memory']:
        return {'saved': False, 'verified': False, 'reason': 'feature_disabled'}

    clean = ' '.join(str(content or '').split()).strip()
    if not clean or len(clean) < 2:
        return {'saved': False, 'verified': False, 'reason': 'empty_content'}
    if contains_secret_or_credential(clean):
        _log_memory_op(user=user, operation='save', status='blocked', error_message='secret_blocked')
        return {'saved': False, 'verified': False, 'reason': 'secret_blocked', 'message': 'Secrets, passwords, OTPs, and tokens are never stored in AI memory.'}

    consent = get_or_create_consent(user)
    if not consent.memory_enabled:
        return {'saved': False, 'verified': False, 'reason': 'memory_disabled', 'message': 'AI Memory is currently disabled in Privacy Settings.'}

    sensitive = category == 'sensitive' or is_sensitive_memory_text(clean)
    if sensitive and not (allow_sensitive or consent.sensitive_memory_consent):
        return {
            'saved': False,
            'verified': False,
            'reason': 'requires_sensitive_consent',
            'message': 'Saving sensitive personal details requires explicit Sensitive Memory Consent in Privacy Settings.',
        }

    eff_cat = category if category in dict(UserMemory.CATEGORY_CHOICES) else 'general'
    canon_key = _canonical_key_for(eff_cat, memory_key, clean)
    eff_type = memory_type or _infer_memory_type(eff_cat, canon_key)
    s_val = dict(structured_value or {})

    if canon_key == 'assistant_name':
        extracted_name = str(s_val.get('assistant_name') or '').strip()
        if not extracted_name:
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
            s_val['assistant_name'] = extracted_name[:64]
            clean = f"The user assigned the assistant's name as {extracted_name[:64]}."

    sparse_vec = embed_text(clean)
    dense_vec: list[float] = []
    if cfg['enable_semantic_memory']:
        try:
            dense_list = _gemini_embed_texts([clean])
            if dense_list and isinstance(dense_list[0], list):
                dense_vec = dense_list[0][:512]
        except Exception:
            dense_vec = []

    try:
        with transaction.atomic():
            existing = None
            if canon_key:
                existing = UserMemory.objects.filter(user=user, memory_key=canon_key, is_active=True).order_by('-updated_at').first()
            if not existing and cfg['enable_memory_deduplication'] and source_type != 'inferred':
                for cand in UserMemory.objects.filter(user=user, is_active=True, category=eff_cat)[:40]:
                    if cand.content.lower() == clean.lower() or cosine_similarity(sparse_vec, cand.sparse_vector or {}) >= 0.90:
                        existing = cand
                        break

            # Conflict check for high-stakes profile facts without explicit correction
            if (
                existing
                and not is_explicit_correction
                and source_type != 'corrected'
                and _is_high_stakes_conflict(existing, canon_key, s_val, clean)
            ):
                existing.conflict_status = 'pending_clarification'
                existing.conflict_note = f"A conflicting statement was detected for {canon_key}. Please confirm which value is accurate."
                existing.save(update_fields=['conflict_status', 'conflict_note', 'updated_at'])
                _log_memory_op(
                    user=user,
                    operation='conflict',
                    status='pending',
                    provider_used=provider_used,
                    facts_extracted=1,
                    facts_saved=0,
                    duration_ms=int((time.monotonic() - t0) * 1000),
                )
                return {
                    'saved': False,
                    'verified': True,
                    'conflict': True,
                    'reason': 'conflict_pending_clarification',
                    'existing_memory': serialize_memory(existing),
                    'candidate_value': s_val or {'content': clean},
                }

            action = 'updated' if existing else 'created'
            if existing:
                # Skip duplicate version bump if identical content and structured value
                prev_content = existing.content
                prev_sval = dict(existing.structured_value or {})
                changed = (prev_content.strip() != clean.strip()) or (bool(s_val) and prev_sval != s_val)
                existing.content = clean[:1000]
                existing.category = eff_cat
                existing.memory_type = eff_type
                existing.confidence = max(float(confidence), float(existing.confidence or 0.0))
                existing.importance = max(float(importance), float(existing.importance or 0.0))
                if s_val:
                    existing.structured_value = s_val
                existing.source_type = 'corrected' if (source_type == 'corrected' or is_explicit_correction) else source_type
                if source_conversation is not None:
                    existing.source_conversation = source_conversation
                existing.is_sensitive = sensitive
                existing.conflict_status = 'none'
                existing.conflict_note = ''
                if changed:
                    existing.version = int(existing.version or 1) + 1
                existing.sparse_vector = sparse_vec
                if dense_vec:
                    existing.embedding_vector = dense_vec
                existing.save()
                mem = existing
                if changed:
                    MemoryVersion.objects.create(
                        user=user,
                        memory=mem,
                        memory_key=canon_key,
                        version_number=mem.version,
                        previous_content=prev_content[:1000],
                        new_content=clean[:1000],
                        previous_structured_value=prev_sval,
                        new_structured_value=dict(mem.structured_value or {}),
                        change_reason='corrected' if (is_explicit_correction or source_type == 'corrected') else 'updated',
                        source_message_id=getattr(source_message, 'id', None),
                    )
                elif not changed:
                    action = 'unchanged'
            else:
                mem = UserMemory.objects.create(
                    user=user,
                    category=eff_cat,
                    memory_key=canon_key,
                    memory_type=eff_type,
                    content=clean[:1000],
                    structured_value=s_val,
                    confidence=min(1.0, max(0.1, float(confidence))),
                    importance=min(1.0, max(0.1, float(importance))),
                    version=1,
                    conflict_status='none',
                    conflict_note='',
                    source_type=source_type,
                    source_conversation=source_conversation,
                    is_sensitive=sensitive,
                    is_active=True,
                    sparse_vector=sparse_vec,
                    embedding_vector=dense_vec,
                )
                MemoryVersion.objects.create(
                    user=user,
                    memory=mem,
                    memory_key=canon_key,
                    version_number=1,
                    previous_content='',
                    new_content=clean[:1000],
                    previous_structured_value={},
                    new_structured_value=dict(s_val),
                    change_reason='created',
                    source_message_id=getattr(source_message, 'id', None),
                )

            emb_rec, _ = MemoryEmbedding.objects.update_or_create(
                memory=mem,
                defaults={
                    'user': user,
                    'embedding_model': 'gemini-embedding-001' if dense_vec else 'sparse-tfidf',
                    'dimensions': len(dense_vec) if dense_vec else 0,
                    'embedding_vector': dense_vec,
                    'sparse_vector': sparse_vec,
                },
            )
            if source_conversation is not None or source_message is not None or source_excerpt:
                MemorySource.objects.create(
                    user=user,
                    memory=mem,
                    conversation=source_conversation,
                    message=source_message,
                    excerpt=(source_excerpt or clean)[:400],
                    language=(language or 'en')[:24],
                )
            if canon_key and eff_cat in ('assistant_name', 'preference', 'identity', 'schedule', 'education'):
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

        # Verify write persisted cleanly in DB
        verified_mem = UserMemory.objects.filter(pk=mem.pk, user=user, is_active=True).first()
        if not verified_mem:
            _log_memory_op(user=user, operation='save', status='failed', error_message='post_write_verification_failed')
            return {'saved': False, 'verified': False, 'reason': 'verification_failed'}

        _sync_pgvector_column(verified_mem, emb_rec)
        _log_memory_op(
            user=user,
            operation='update' if action == 'updated' else 'save',
            status='success',
            provider_used=provider_used or 'deterministic',
            facts_extracted=1,
            facts_saved=0 if action == 'unchanged' else 1,
            duration_ms=int((time.monotonic() - t0) * 1000),
        )
        return {
            'saved': True,
            'verified': True,
            'action': action,
            'memory': serialize_memory(verified_mem),
        }
    except Exception as exc:
        _log_memory_op(
            user=user,
            operation='save',
            status='failed',
            provider_used=provider_used,
            duration_ms=int((time.monotonic() - t0) * 1000),
            error_message=type(exc).__name__ + ': ' + str(exc)[:180],
        )
        return {'saved': False, 'verified': False, 'reason': 'db_error', 'message': 'Database error while saving memory.'}


def get_structured_profile_facts(user, today_local: datetime.date | None = None) -> dict[str, Any]:
    """Deterministic SQL read of exact structured profile facts + dynamically calculated age."""
    if not user or not getattr(user, 'is_authenticated', False):
        return {}
    ref = today_local or timezone.localdate()
    rows = list(
        UserMemory.objects.filter(
            user=user,
            is_active=True,
            memory_key__in=CORE_PROFILE_KEYS,
        ).order_by('-updated_at')
    )
    out: dict[str, Any] = {}
    for m in rows:
        k = m.memory_key
        if k in out:
            continue
        sv = m.structured_value if isinstance(m.structured_value, dict) else {}
        if k == 'full_name':
            out['full_name'] = sv.get('full_name') or re.sub(r"^The user's full name is\s+|\.$", '', m.content, flags=re.I).strip()
        elif k == 'date_of_birth':
            dob = sv.get('date_of_birth') or ''
            if not dob:
                dm = re.search(r'(\d{4}-\d{2}-\d{2})', m.content)
                dob = dm.group(1) if dm else ''
            if dob:
                out['date_of_birth'] = dob
                calc = compute_age_from_dob(dob, ref)
                if calc is not None:
                    out['calculated_age'] = calc
        elif k == 'reported_age':
            val = sv.get('reported_age')
            if val is None:
                am = re.search(r'\b(\d{1,3})\b', m.content)
                val = int(am.group(1)) if am else None
            if val is not None:
                out['reported_age'] = val
        elif k == 'assistant_name':
            out['assistant_name'] = sv.get('assistant_name') or ''
        elif k == 'occupation':
            out['occupation'] = sv.get('occupation') or re.sub(r'^The user works as\s+|\.$', '', m.content, flags=re.I).strip()
        elif k == 'education':
            out['education'] = sv.get('education') or re.sub(r'^The user studies\s+|\.$', '', m.content, flags=re.I).strip()
        elif k == 'city_location':
            out['city_location'] = sv.get('city') or re.sub(r'^The user lives in\s+|\.$', '', m.content, flags=re.I).strip()
        elif k == 'working_hours':
            out['working_hours'] = sv.get('working_hours') or re.sub(r"^The user's working hours are\s+|\.$", '', m.content, flags=re.I).strip()
        if m.conflict_status == 'pending_clarification':
            out.setdefault('conflicts', []).append({'memory_key': k, 'note': m.conflict_note})
    # Dynamic authoritative age: prefer DOB calculation over static reported_age
    if out.get('calculated_age') is not None:
        out['current_age'] = out['calculated_age']
    elif out.get('reported_age') is not None:
        out['current_age'] = out['reported_age']
    return out


def _scrub_deleted_text_from_summaries(user, deleted_contents: list[str]):
    if not deleted_contents:
        return
    needles = []
    for txt in deleted_contents:
        clean = ' '.join(str(txt or '').split()).strip()
        if clean:
            needles.append(clean.lower())
            m = re.search(r'(?:name\s+(?:as|is)|dob\s+is|birth\s+is)\s+([A-Za-z0-9\-_\s]{2,40})', clean, re.I)
            if m:
                needles.append(m.group(1).strip(' .').lower())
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
    t0 = time.monotonic()
    deleted_contents: list[str] = []
    count = 0
    if isinstance(memory_id_or_query, int) or str(memory_id_or_query).isdigit():
        mem = UserMemory.objects.filter(user=user, pk=int(memory_id_or_query)).first()
        if mem:
            deleted_contents.append(mem.content)
            mk = mem.memory_key
            if mk == 'assistant_name':
                prof = get_or_create_assistant_profile(user)
                prof.assistant_name = 'NexusAI'
                prof.save(update_fields=['assistant_name', 'updated_at'])
            if mk:
                UserPreference.objects.filter(user=user, key=mk).delete()
                MemoryVersion.objects.filter(user=user, memory_key=mk).delete()
            MemoryEmbedding.objects.filter(user=user, memory=mem).delete()
            MemorySource.objects.filter(user=user, memory=mem).delete()
            mem.delete()
            count = 1
    else:
        q = str(memory_id_or_query or '').strip()
        tokens = [
            t.lower()
            for t in re.findall(r'[A-Za-z0-9\u0900-\u0d7f]{3,}', q)
            if t.lower() not in ('forget', 'delete', 'remove', 'memory', 'this', 'that', 'about')
        ]
        matches = list(UserMemory.objects.filter(user=user, is_active=True)[:200])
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
            mk = m.memory_key
            if mk == 'assistant_name':
                prof = get_or_create_assistant_profile(user)
                prof.assistant_name = 'NexusAI'
                prof.save(update_fields=['assistant_name', 'updated_at'])
            if mk:
                UserPreference.objects.filter(user=user, key=mk).delete()
                MemoryVersion.objects.filter(user=user, memory_key=mk).delete()
            MemoryEmbedding.objects.filter(user=user, memory=m).delete()
            MemorySource.objects.filter(user=user, memory=m).delete()
            m.delete()
            count += 1
    _scrub_deleted_text_from_summaries(user, deleted_contents)
    _log_memory_op(
        user=user,
        operation='delete',
        status='success',
        facts_saved=0,
        duration_ms=int((time.monotonic() - t0) * 1000),
    )
    return {'deleted': count, 'deleted_contents': deleted_contents}


def wipe_all_user_memories(user) -> dict[str, int]:
    t0 = time.monotonic()
    ver_del, _ = MemoryVersion.objects.filter(user=user).delete()
    emb_del, _ = MemoryEmbedding.objects.filter(user=user).delete()
    src_del, _ = MemorySource.objects.filter(user=user).delete()
    mem_del, _ = UserMemory.objects.filter(user=user).delete()
    pref_del, _ = UserPreference.objects.filter(user=user).delete()
    sum_del, _ = ConversationSummary.objects.filter(user=user).delete()
    prof = get_or_create_assistant_profile(user)
    prof.assistant_name = 'NexusAI'
    prof.custom_instructions = ''
    prof.save(update_fields=['assistant_name', 'custom_instructions', 'updated_at'])
    _log_memory_op(
        user=user,
        operation='wipe',
        status='success',
        duration_ms=int((time.monotonic() - t0) * 1000),
    )
    return {
        'deleted_memories': mem_del,
        'deleted_preferences': pref_del,
        'deleted_summaries': sum_del,
        'deleted_versions': ver_del,
        'deleted_embeddings': emb_del,
        'deleted_sources': src_del,
    }


def retrieve_relevant_memories(user, query_text: str, *, top_k: int = 10) -> list[dict[str, Any]]:
    """
    Hybrid 3-layer retrieval:
      1) Deterministic SQL for exact profile facts (name, DOB, age, assistant_name, working_hours, occupation, education, city).
      2) Full-text / keyword match across content, category, memory_key.
      3) Dense (gemini-embedding-001 512d) + sparse cosine similarity + recency + importance + confidence.
    """
    t0 = time.monotonic()
    cfg = get_memory_config()
    if not cfg['enable_memory_retrieval'] or not user or not getattr(user, 'is_authenticated', False):
        return []
    consent = get_or_create_consent(user)
    if not consent.memory_enabled:
        return []

    base_qs = UserMemory.objects.filter(user=user, is_active=True)
    if not consent.sensitive_memory_consent:
        base_qs = base_qs.filter(is_sensitive=False)

    # Layer 1: Deterministic exact profile facts
    pinned_rows = list(base_qs.filter(Q(memory_key__in=CORE_PROFILE_KEYS) | Q(category__in=('identity', 'assistant_name', 'preference'))).order_by('-importance', '-updated_at')[:12])
    seen_ids = {m.id for m in pinned_rows}

    q_clean = str(query_text or '').strip()
    tokens = [t.lower() for t in re.findall(r'[A-Za-z0-9\u0900-\u0d7f]{3,}', q_clean) if t.lower() not in ('what', 'that', 'this', 'with', 'from', 'have', 'your', 'about', 'tell', 'know')][:8]

    # Layer 2: Keyword / FTS match
    kw_rows: list[UserMemory] = []
    if tokens:
        kw_q = Q()
        for tok in tokens:
            kw_q |= Q(content__icontains=tok) | Q(memory_key__icontains=tok) | Q(category__icontains=tok)
        kw_rows = list(base_qs.filter(kw_q).exclude(id__in=seen_ids).order_by('-updated_at')[:30])
        seen_ids.update(m.id for m in kw_rows)

    # Layer 3: Candidate pool for semantic similarity
    rest_rows = list(base_qs.exclude(id__in=seen_ids).order_by('-importance', '-confidence', '-updated_at')[:100])
    candidates = pinned_rows + kw_rows + rest_rows
    if not candidates:
        _log_memory_op(user=user, operation='retrieve', status='success', memories_retrieved=0, duration_ms=int((time.monotonic() - t0) * 1000))
        return []

    q_sparse = embed_text(q_clean)
    has_dense = cfg['enable_semantic_memory'] and any(m.embedding_vector for m in candidates)
    q_dense_list = []
    if q_clean and has_dense:
        try:
            q_dense_list = _gemini_embed_texts([q_clean])
        except Exception:
            q_dense_list = []
    q_dense = q_dense_list[0] if q_dense_list else []

    now = timezone.now()
    scored: list[tuple[float, UserMemory]] = []
    for m in candidates:
        sp = cosine_similarity(q_sparse, m.sparse_vector or {})
        dn = _dense_cosine(q_dense, m.embedding_vector or []) if (q_dense and m.embedding_vector) else 0.0
        sem = (0.65 * dn + 0.35 * sp) if q_dense else sp
        kw_boost = 0.25 if m in kw_rows else 0.0
        pin_boost = 0.65 if m.memory_key in CORE_PROFILE_KEYS else (0.35 if m.category in ('assistant_name', 'identity', 'preference') else 0.0)
        recency_days = max(0.0, (now - (m.updated_at or now)).total_seconds() / 86400.0)
        rec_boost = max(0.0, 0.12 * (1.0 / (1.0 + recency_days / 14.0)))
        imp_boost = 0.12 * float(m.importance or 0.7)
        score = sem + kw_boost + pin_boost + rec_boost + imp_boost + (0.08 * float(m.confidence or 0.8))
        if score > 0.10 or m.memory_key in CORE_PROFILE_KEYS:
            scored.append((score, m))

    scored.sort(key=lambda x: -x[0])
    selected = [m for _, m in scored[:top_k]]
    if selected:
        UserMemory.objects.filter(pk__in=[m.pk for m in selected]).update(last_accessed_at=now)

    _log_memory_op(
        user=user,
        operation='retrieve',
        status='success',
        memories_retrieved=len(selected),
        duration_ms=int((time.monotonic() - t0) * 1000),
    )
    return [serialize_memory(m) for m in selected]


def serialize_memory(m: UserMemory) -> dict[str, Any]:
    return {
        'id': m.id,
        'uuid': str(m.uuid),
        'category': m.category,
        'memory_key': m.memory_key,
        'memory_type': getattr(m, 'memory_type', 'semantic') or 'semantic',
        'content': m.content,
        'structured_value': getattr(m, 'structured_value', None) or {},
        'confidence': round(float(m.confidence or 0.0), 2),
        'importance': round(float(getattr(m, 'importance', 0.7) or 0.7), 2),
        'version': int(getattr(m, 'version', 1) or 1),
        'conflict_status': getattr(m, 'conflict_status', 'none') or 'none',
        'conflict_note': getattr(m, 'conflict_note', '') or '',
        'source_type': m.source_type,
        'source_conversation_id': m.source_conversation_id,
        'is_sensitive': m.is_sensitive,
        'last_accessed_at': m.last_accessed_at.isoformat() if m.last_accessed_at else None,
        'created_at': m.created_at.isoformat() if m.created_at else None,
        'updated_at': m.updated_at.isoformat() if m.updated_at else None,
    }


def _call_lightweight_memory_extractor(user_text: str, assistant_text: str, today_local: datetime.date | None = None) -> tuple[dict[str, Any], str, str]:
    """
    Structured JSON fact extraction using Gemini (3.5-flash-lite -> 2.5-flash) with automatic
    free-tier fallback to Groq and OpenRouter. Returns (parsed_json, provider_used, error_msg).
    """
    ref_date = (today_local or timezone.localdate()).isoformat()
    prompt = (
        f"Current date: {ref_date}.\n"
        "Extract ONLY genuine, reusable long-term personal facts or preferences stated by the USER about THEMSELVES "
        "(e.g. full_name, date_of_birth as YYYY-MM-DD, reported_age integer, occupation, education, city_location, working_hours, "
        "assistant_name, skills, interests, goals, habits, language/style preferences, projects). "
        "Support English, Hindi, Gujarati, Hinglish, and Gujlish inputs.\n"
        "STRICT RULES:\n"
        "- Extract MULTIPLE facts from a single message when present.\n"
        "- NEVER extract facts about other people (friends, siblings, fictional characters), hypothetical examples, or quoted text.\n"
        "- NEVER extract passwords, API keys, OTPs, tokens, or transient greetings.\n"
        "- Set is_explicit_correction=true ONLY if the user explicitly corrects/updates an earlier fact.\n"
        "Return STRICT JSON ONLY:\n"
        '{"memories":[{"category":"identity|assistant_name|preference|goal|habit|schedule|skill|education|interest|sensitive","memory_type":"profile|semantic|preference|goal|habit|routine|personality","key":"full_name|date_of_birth|reported_age|occupation|education|city_location|working_hours|assistant_name|short_snake_key","content":"Third-person concise fact","structured_value":{},"confidence":0.95,"importance":0.85,"is_explicit_correction":false}],"topics":["topic"],"summary":"1-2 sentence neutral summary of what user asked and outcome"}\n\n'
        f"User message: {user_text[:1400]}\nAssistant reply snippet: {assistant_text[:600]}"
    )

    last_err = ''
    # 1. Gemini free tier (official google-genai SDK)
    gem_key = os.getenv('GEMINI_API_KEY', '').strip()
    if gem_key and os.getenv('CONFIRM_GEMINI_FREE', 'false').lower() == 'true':
        try:
            from google import genai
            from google.genai import types
            client = genai.Client(api_key=gem_key, http_options=types.HttpOptions(timeout=7000))
            for mid in ('gemini-3.5-flash-lite', 'gemini-2.5-flash'):
                try:
                    resp = client.models.generate_content(
                        model=mid,
                        contents=prompt,
                        config=types.GenerateContentConfig(
                            temperature=0.0,
                            max_output_tokens=600,
                            response_mime_type='application/json',
                        ),
                    )
                    raw = str(getattr(resp, 'text', '') or '').strip()
                    data = _safe_parse_json_obj(raw)
                    if data is not None:
                        return data, f'gemini:{mid}', ''
                except Exception as exc:
                    last_err = f'gemini:{mid}:{type(exc).__name__}'
                    continue
        except Exception as exc:
            last_err = f'gemini_init:{type(exc).__name__}'

    # 2. Groq free-tier fallback
    groq_key = os.getenv('GROQ_API_KEY', '').strip()
    if groq_key and os.getenv('CONFIRM_GROQ_FREE', 'false').lower() == 'true':
        try:
            import httpx
            for mid in ('qwen/qwen3.8-27b', 'llama-3.3-70b-versatile'):
                try:
                    r = httpx.post(
                        'https://api.groq.com/openai/v1/chat/completions',
                        headers={'Authorization': f'Bearer {groq_key}', 'Content-Type': 'application/json'},
                        json={
                            'model': mid,
                            'messages': [{'role': 'user', 'content': prompt}],
                            'temperature': 0.0,
                            'max_tokens': 550,
                        },
                        timeout=7.0,
                    )
                    if r.status_code == 200:
                        txt = r.json()['choices'][0]['message']['content']
                        data = _safe_parse_json_obj(txt)
                        if data is not None:
                            return data, f'groq:{mid}', ''
                    last_err = f'groq:{mid}:http_{r.status_code}'
                except Exception as exc:
                    last_err = f'groq:{mid}:{type(exc).__name__}'
                    continue
        except Exception as exc:
            last_err = f'groq_init:{type(exc).__name__}'

    # 3. OpenRouter free router fallback
    or_key = os.getenv('OPENROUTER_API_KEY', '').strip()
    if or_key:
        try:
            import httpx
            r = httpx.post(
                'https://openrouter.ai/api/v1/chat/completions',
                headers={'Authorization': f'Bearer {or_key}', 'Content-Type': 'application/json'},
                json={
                    'model': 'openrouter/free',
                    'messages': [{'role': 'user', 'content': prompt}],
                    'temperature': 0.0,
                    'max_tokens': 550,
                },
                timeout=8.0,
            )
            if r.status_code == 200:
                txt = r.json()['choices'][0]['message']['content']
                data = _safe_parse_json_obj(txt)
                if data is not None:
                    return data, 'openrouter:free', ''
            last_err = f'openrouter:http_{r.status_code}'
        except Exception as exc:
            last_err = f'openrouter:{type(exc).__name__}'

    return {'memories': [], 'topics': [], 'summary': ''}, 'none', last_err


def _safe_parse_json_obj(raw: str) -> dict[str, Any] | None:
    s = str(raw or '').strip()
    s = re.sub(r'^```[a-zA-Z]*\s*|\s*```$', '', s)
    m = re.search(r'\{[\s\S]*\}', s)
    if not m:
        return None
    try:
        data = json.loads(m.group(0))
        return data if isinstance(data, dict) else None
    except Exception:
        return None


def extract_and_persist_memories_sync(
    user,
    conversation,
    user_text: str,
    assistant_text: str,
    *,
    user_message=None,
    is_temporary: bool = False,
    use_llm: bool = True,
) -> dict[str, Any]:
    """
    Synchronous, verified extraction + persistence pipeline executed BEFORE returning chat response / SSE done.
    Guarantees Render free-tier workers never silently drop writes in daemon threads.
    """
    t0 = time.monotonic()
    cfg = get_memory_config()
    if not cfg['enable_persistent_memory'] or not cfg['enable_auto_memory_extraction']:
        return {'status': 'skipped', 'reason': 'disabled_by_config', 'saved_count': 0, 'memories_saved': [], 'conflicts': []}
    if is_temporary or (conversation is not None and getattr(conversation, 'is_temporary', False)):
        return {'status': 'skipped', 'reason': 'temporary_chat', 'saved_count': 0, 'memories_saved': [], 'conflicts': []}
    if not user or not getattr(user, 'is_authenticated', False):
        return {'status': 'skipped', 'reason': 'unauthenticated', 'saved_count': 0, 'memories_saved': [], 'conflicts': []}

    consent = get_or_create_consent(user)
    if not consent.memory_enabled or not getattr(consent, 'auto_memory_extraction', True):
        return {'status': 'skipped', 'reason': 'consent_disabled', 'saved_count': 0, 'memories_saved': [], 'conflicts': []}

    raw_u = ' '.join(str(user_text or '').split()).strip()
    if len(raw_u) < 4 or contains_secret_or_credential(raw_u):
        return {'status': 'skipped', 'reason': 'too_short_or_secret', 'saved_count': 0, 'memories_saved': [], 'conflicts': []}

    saved_items: list[dict[str, Any]] = []
    conflicts: list[dict[str, Any]] = []
    failed_count = 0
    seen_keys: set[str] = set()
    lang = _detect_language_hint(raw_u)

    # Layer 1: Deterministic multi-fact extractor (instant, guaranteed even offline/rate-limited)
    det_facts = extract_structured_profile_facts_deterministic(raw_u) if cfg['enable_structured_profile_memory'] else []
    for fact in det_facts:
        r = upsert_user_memory(
            user,
            fact['content'],
            category=fact['category'],
            memory_key=fact['memory_key'],
            memory_type=fact['memory_type'],
            structured_value=fact['structured_value'],
            confidence=fact['confidence'],
            importance=fact['importance'],
            source_type='corrected' if fact.get('is_explicit_correction') else 'explicit',
            source_conversation=conversation,
            source_message=user_message,
            source_excerpt=raw_u[:360],
            language=fact.get('language') or lang,
            is_explicit_correction=bool(fact.get('is_explicit_correction')),
            provider_used='deterministic',
        )
        seen_keys.add(fact['memory_key'])
        if r.get('saved') and r.get('verified'):
            if r.get('action') in ('created', 'updated'):
                saved_items.append(r['memory'])
        elif r.get('conflict'):
            conflicts.append({'memory_key': fact['memory_key'], 'note': r.get('existing_memory', {}).get('conflict_note', '')})
        elif r.get('reason') == 'db_error':
            failed_count += 1

    # Layer 2: Structured LLM extractor (Gemini -> Groq -> OpenRouter) for nuanced facts & rolling summary
    provider_used = 'deterministic'
    llm_err = ''
    extracted: dict[str, Any] = {'memories': [], 'topics': [], 'summary': ''}
    if use_llm and not _is_quoted_or_hypothetical_clause(raw_u) and len(raw_u) >= 8:
        extracted, provider_used, llm_err = _call_lightweight_memory_extractor(raw_u, str(assistant_text or '')[:700])
        for item in (extracted.get('memories') or [])[:6]:
            if not isinstance(item, dict):
                continue
            content = str(item.get('content') or '').strip()
            if not content:
                continue
            cat = str(item.get('category') or 'general').strip().lower()
            key = _canonical_key_for(cat, str(item.get('key') or ''), content)
            if key in seen_keys:
                continue
            mtype = str(item.get('memory_type') or _infer_memory_type(cat, key)).strip().lower()
            sval = item.get('structured_value') if isinstance(item.get('structured_value'), dict) else {}
            if key == 'date_of_birth' and sval.get('date_of_birth'):
                iso = _parse_dob_to_iso(str(sval['date_of_birth']))
                if iso:
                    sval['date_of_birth'] = iso
            conf = float(item.get('confidence') or 0.86)
            imp = float(item.get('importance') or 0.72)
            is_corr = bool(item.get('is_explicit_correction')) or bool(_CORRECTION_CUE_RE.search(raw_u))
            r = upsert_user_memory(
                user,
                content,
                category=cat,
                memory_key=key,
                memory_type=mtype,
                structured_value=sval,
                confidence=conf,
                importance=imp,
                source_type='corrected' if is_corr else 'inferred',
                source_conversation=conversation,
                source_message=user_message,
                source_excerpt=raw_u[:360],
                language=lang,
                is_explicit_correction=is_corr,
                provider_used=provider_used,
            )
            seen_keys.add(key)
            if r.get('saved') and r.get('verified'):
                if r.get('action') in ('created', 'updated'):
                    saved_items.append(r['memory'])
            elif r.get('conflict'):
                conflicts.append({'memory_key': key, 'note': r.get('existing_memory', {}).get('conflict_note', '')})
            elif r.get('reason') == 'db_error':
                failed_count += 1

    # Save rolling ConversationSummary only when chat history consent is enabled
    summary_txt = str(extracted.get('summary') or '').strip()
    if (
        summary_txt
        and conversation is not None
        and getattr(consent, 'chat_history_enabled', True)
        and not contains_secret_or_credential(summary_txt)
    ):
        try:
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
        except Exception:
            pass

    status = 'failed' if (failed_count > 0 and not saved_items) else ('conflict' if conflicts else ('saved' if saved_items else 'no_new_facts'))
    _log_memory_op(
        user=user,
        operation='extract',
        status='failed' if status == 'failed' else 'success',
        provider_used=provider_used,
        facts_extracted=len(det_facts) + len(extracted.get('memories') or []),
        facts_saved=len(saved_items),
        duration_ms=int((time.monotonic() - t0) * 1000),
        error_message=llm_err if (not saved_items and llm_err) else '',
    )
    return {
        'status': status,
        'provider_used': provider_used,
        'saved_count': len(saved_items),
        'memories_saved': [
            {
                'id': m['id'],
                'memory_key': m['memory_key'],
                'category': m['category'],
                'memory_type': m['memory_type'],
                'version': m['version'],
            }
            for m in saved_items
        ],
        'conflicts': conflicts,
        'failed_count': failed_count,
    }


def extract_memories_and_summary(user, conversation, user_text: str, assistant_text: str) -> dict[str, Any]:
    """Backwards-compatible wrapper around synchronous verified extraction."""
    return extract_and_persist_memories_sync(user, conversation, user_text, assistant_text, use_llm=True)


def schedule_memory_extraction_async(user, conversation, user_text: str, assistant_text: str):
    """Kept for callers requiring non-blocking dispatch; ensures close_old_connections()."""
    if not user or not getattr(user, 'is_authenticated', False):
        return
    uid = user.id
    cid = conversation.id if conversation else None

    def _worker():
        close_old_connections()
        try:
            from django.contrib.auth.models import User as DjangoUser
            from core.models import Conversation as CoreConv
            u = DjangoUser.objects.filter(pk=uid).first()
            if not u:
                return
            conv = CoreConv.objects.filter(pk=cid, user=u).first() if cid else None
            extract_and_persist_memories_sync(u, conv, user_text, assistant_text, use_llm=True)
        except Exception as exc:
            _log_memory_op(operation='extract', status='failed', error_message=type(exc).__name__)
        finally:
            close_old_connections()

    threading.Thread(target=_worker, daemon=True, name='nexus-mem-extract').start()


def get_memory_health_metrics() -> dict[str, Any]:
    """Privacy-safe operational metrics for Admin Panel ONLY. Zero private memory values."""
    cfg = get_memory_config()
    db_ok = False
    db_latency_ms = 0
    db_err = ''
    t0 = time.monotonic()
    try:
        with connection.cursor() as cur:
            cur.execute('SELECT 1')
            cur.fetchone()
        db_ok = True
        db_latency_ms = int((time.monotonic() - t0) * 1000)
    except Exception as exc:
        db_err = type(exc).__name__

    since_24h = timezone.now() - datetime.timedelta(hours=24)
    ops_24h = MemoryOperationLog.objects.filter(created_at__gte=since_24h)
    by_op = list(
        ops_24h.values('operation', 'status')
        .annotate(count=Count('id'), avg_ms=Avg('duration_ms'))
        .order_by('operation', 'status')
    )
    recent_errors = list(
        MemoryOperationLog.objects.filter(status='failed')
        .order_by('-created_at')
        .values('operation', 'provider_used', 'error_message', 'duration_ms', 'created_at')[:10]
    )
    for err in recent_errors:
        if err.get('created_at'):
            err['created_at'] = err['created_at'].isoformat()

    from core.models import Conversation as CoreConv, Message as CoreMsg
    return {
        'db_connected': db_ok,
        'db_vendor': connection.vendor,
        'db_latency_ms': db_latency_ms,
        'db_error': db_err,
        'config': {
            'enable_persistent_memory': cfg['enable_persistent_memory'],
            'enable_auto_memory_extraction': cfg['enable_auto_memory_extraction'],
            'enable_structured_profile_memory': cfg['enable_structured_profile_memory'],
            'enable_semantic_memory': cfg['enable_semantic_memory'],
            'enable_temporary_chat': cfg['enable_temporary_chat'],
            'enable_paid_apis': cfg['enable_paid_apis'],
            'memory_retention_policy': cfg['memory_retention_policy'],
        },
        'totals': {
            'active_memories': UserMemory.objects.filter(is_active=True).count(),
            'memory_embeddings': MemoryEmbedding.objects.count(),
            'memory_sources': MemorySource.objects.count(),
            'memory_versions': MemoryVersion.objects.count(),
            'conversation_summaries': ConversationSummary.objects.count(),
            'conversations': CoreConv.objects.filter(is_temporary=False).count(),
            'temporary_conversations': CoreConv.objects.filter(is_temporary=True).count(),
            'messages': CoreMsg.objects.count(),
            'memory_enabled_users': ConsentPreference.objects.filter(memory_enabled=True).count(),
            'auto_extract_enabled_users': ConsentPreference.objects.filter(auto_memory_extraction=True).count(),
        },
        'operations_24h': by_op,
        'recent_errors': recent_errors,
    }
