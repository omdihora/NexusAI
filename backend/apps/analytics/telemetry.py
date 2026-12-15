import hashlib
import hmac
import json
from datetime import timedelta
from django.conf import settings
from django.db import transaction
from django.db.models import Sum
from django.utils import timezone
from apps.accounts.models import UserProfile, UserSessionMeta
from apps.analytics.models import APIUsageRecord, AdminAuditLog, PlatformSettings, UserActivityEvent

SENSITIVE_KEYS = {
    'password', 'new_password', 'current_password', 'token', 'access_token',
    'refresh_token', 'secret', 'api_key', 'apikey', 'authorization', 'cookie',
    'csrf', 'csrftoken', 'embedding', 'encrypted_embedding', 'frames', 'image',
    'face_image', 'content', 'extracted_text', 'message', 'messages', 'prompt',
    'otp', 'code', 'totp_code', 'credential', 'private_key', 'raw_bytes',
    'client_liveness', 'admin_2fa_secret_encrypted',
}

ESSENTIAL_CATEGORIES = {'auth', 'security', 'admin', 'error', 'privacy'}


def client_ip(request) -> str:
    xff = request.META.get('HTTP_X_FORWARDED_FOR', '')
    return (xff.split(',')[0].strip() if xff else request.META.get('REMOTE_ADDR', ''))[:64]


def hash_ip(ip: str) -> str:
    if not ip:
        return ''
    key = str(getattr(settings, 'SECRET_KEY', 'nexus')).encode('utf-8')
    return hmac.new(key, ip.encode('utf-8'), hashlib.sha256).hexdigest()[:24]


def parse_user_agent(ua: str) -> tuple[str, str, str]:
    s = (ua or '').lower()
    if not s:
        return 'Unknown', 'Unknown', 'Desktop'
    if 'bot' in s or 'curl' in s or 'python-requests' in s or 'urllib' in s or 'headless' in s:
        device = 'API / Client'
    elif 'ipad' in s or 'tablet' in s:
        device = 'Tablet'
    elif 'mobile' in s or 'android' in s or 'iphone' in s:
        device = 'Mobile'
    else:
        device = 'Desktop'

    if 'edg/' in s:
        browser = 'Edge'
    elif 'opr/' in s or 'opera' in s:
        browser = 'Opera'
    elif 'firefox/' in s:
        browser = 'Firefox'
    elif 'chrome/' in s or 'crios/' in s:
        browser = 'Chrome'
    elif 'safari/' in s:
        browser = 'Safari'
    elif 'curl' in s:
        browser = 'cURL'
    elif 'python' in s:
        browser = 'Python Client'
    else:
        browser = 'Other Browser'

    if 'windows' in s:
        os_name = 'Windows'
    elif 'mac os' in s or 'macintosh' in s:
        os_name = 'macOS' if device == 'Desktop' else 'iOS'
    elif 'iphone' in s or 'ipad' in s:
        os_name = 'iOS'
    elif 'android' in s:
        os_name = 'Android'
    elif 'linux' in s:
        os_name = 'Linux'
    else:
        os_name = 'Other OS'

    return browser, os_name, device


def extract_approx_location(request) -> str:
    ip = client_ip(request)
    if ip in ('127.0.0.1', '::1', 'localhost', ''):
        return 'Local Development'
    city = request.META.get('HTTP_X_VERCEL_IP_CITY') or request.META.get('HTTP_CF_IPCITY') or ''
    country = (
        request.META.get('HTTP_CF_IPCOUNTRY')
        or request.META.get('HTTP_X_VERCEL_IP_COUNTRY')
        or request.META.get('HTTP_X_COUNTRY_CODE')
        or ''
    )
    parts = [p.strip() for p in (city, country) if p and p.strip().upper() != 'XX']
    return ', '.join(parts)[:120] if parts else 'Undisclosed / Proxy'


def sanitize_metadata(obj, depth: int = 0):
    if depth >= 3:
        return '[truncated]'
    if isinstance(obj, dict):
        cleaned = {}
        for k, v in list(obj.items())[:25]:
            key = str(k)[:64]
            low = key.lower()
            if low in SENSITIVE_KEYS or any(bad in low for bad in ('password', 'secret', 'token', 'embedding', 'cookie', 'api_key')):
                cleaned[key] = '[redacted]'
            else:
                cleaned[key] = sanitize_metadata(v, depth + 1)
        return cleaned
    if isinstance(obj, (list, tuple)):
        return [sanitize_metadata(item, depth + 1) for item in list(obj)[:12]]
    if isinstance(obj, (bool, int, float)) or obj is None:
        return obj
    txt = str(obj)
    return (txt[:240] + '…') if len(txt) > 240 else txt


def record_activity_event(
    *,
    request=None,
    user=None,
    category: str,
    action: str,
    path: str = '',
    feature: str = '',
    status: str = 'success',
    status_code: int = 200,
    duration_ms: int = 0,
    metadata: dict | None = None,
):
    """
    Records sanitized behavioral/security telemetry.
    Respects UserProfile.analytics_consent for non-essential behavioral analytics
    and UserProfile.search_analytics_consent for identifiable search queries.
    """
    u = user or (request.user if request and getattr(request, 'user', None) and request.user.is_authenticated else None)
    if u and category not in ESSENTIAL_CATEGORIES:
        prof = UserProfile.objects.filter(user=u).only('analytics_consent', 'search_analytics_consent').first()
        if prof and not prof.analytics_consent:
            return None
        if category == 'search' and prof and not prof.search_analytics_consent:
            metadata = {'scope': (metadata or {}).get('scope', feature), 'query_recorded': False, 'consent': False}

    ua = str(request.META.get('HTTP_USER_AGENT', '')) if request else ''
    browser, os_name, device_type = parse_user_agent(ua)
    approx_loc = extract_approx_location(request) if request else ''
    ip_h = hash_ip(client_ip(request)) if request else ''
    sk = (request.session.session_key or '')[:64] if (request and hasattr(request, 'session') and request.session.session_key) else ''

    try:
        return UserActivityEvent.objects.create(
            user=u,
            user_email_snapshot=(u.email if u else '')[:150],
            session_key=sk,
            category=category[:32],
            action=action[:80],
            path=(path or (request.path if request else ''))[:200],
            feature=feature[:64],
            status=status[:16],
            status_code=int(status_code or 200),
            duration_ms=max(0, int(duration_ms or 0)),
            browser=browser[:64],
            os=os_name[:64],
            device_type=device_type[:24],
            approx_location=approx_loc[:120],
            ip_hash=ip_h,
            metadata=sanitize_metadata(metadata or {}),
        )
    except Exception:
        return None


def record_search_query(*, request, user, scope: str, query_text: str):
    q = str(query_text or '').strip()
    if not q or not user or not user.is_authenticated:
        return None
    prof = UserProfile.objects.filter(user=user).only('analytics_consent', 'search_analytics_consent').first()
    if prof and not prof.analytics_consent:
        return None
    consented = bool(prof and prof.search_analytics_consent)
    meta = {
        'scope': scope[:48],
        'query_recorded': consented,
        'query': q[:180] if consented else '[redacted: search consent disabled]',
        'char_length': len(q),
    }
    return record_activity_event(
        request=request,
        user=user,
        category='search',
        action='search.query',
        feature=scope[:64],
        status='success',
        metadata=meta,
    )


def append_admin_audit(
    *,
    request,
    actor,
    action: str,
    target_user_id: int | None = None,
    target_label: str = '',
    metadata: dict | None = None,
):
    prof = UserProfile.objects.filter(user=actor).only('role').first() if actor else None
    role = prof.role if prof else ('superadmin' if getattr(actor, 'is_superuser', False) else 'admin')
    ip_h = hash_ip(client_ip(request)) if request else ''
    ua = str(request.META.get('HTTP_USER_AGENT', ''))[:200] if request else ''
    clean_meta = sanitize_metadata(metadata or {})
    ts_iso = timezone.now().isoformat()

    with transaction.atomic():
        latest = AdminAuditLog.objects.select_for_update().order_by('-id').values('entry_hash').first()
        prev_hash = latest['entry_hash'] if latest else ('0' * 64)
        entry = AdminAuditLog(
            actor=actor,
            actor_email=(getattr(actor, 'email', '') or 'system')[:150],
            actor_role=role[:32],
            action=action[:80],
            target_user_id=target_user_id,
            target_label=str(target_label)[:160],
            ip_hash=ip_h,
            user_agent=ua,
            metadata=clean_meta,
            prev_hash=prev_hash,
            entry_hash='',
        )
        # Set deterministic timestamp stored inside metadata for chain replayability
        entry.metadata = {**clean_meta, '_ts': ts_iso}
        entry.entry_hash = entry.compute_hash(ts_iso)
        entry.save()
        return entry


def verify_admin_audit_chain(limit: int = 500) -> dict:
    entries = list(AdminAuditLog.objects.order_by('id')[:limit])
    if not entries:
        return {'valid': True, 'checked_count': 0, 'broken_id': None}
    expected_prev = '0' * 64
    for e in entries:
        if e.prev_hash != expected_prev:
            return {'valid': False, 'checked_count': len(entries), 'broken_id': e.id}
        ts_iso = (e.metadata or {}).get('_ts', '')
        recomputed = e.compute_hash(ts_iso)
        if recomputed != e.entry_hash:
            return {'valid': False, 'checked_count': len(entries), 'broken_id': e.id}
        expected_prev = e.entry_hash
    return {'valid': True, 'checked_count': len(entries), 'broken_id': None}


def is_admin_user(user) -> bool:
    if not user or not user.is_authenticated or not user.is_active:
        return False
    prof = UserProfile.objects.filter(user=user).only('role', 'account_status').first()
    if prof and prof.account_status != 'active':
        return False
    if user.is_superuser or user.is_staff:
        return True
    return bool(prof and prof.role in ('moderator', 'admin', 'superadmin'))


def get_user_role(user) -> str:
    if not user or not user.is_authenticated:
        return 'anon'
    prof = UserProfile.objects.filter(user=user).only('role').first()
    if prof and prof.role in ('moderator', 'admin', 'superadmin'):
        return prof.role
    if user.is_superuser:
        return 'superadmin'
    if user.is_staff:
        return 'admin'
    return 'user'


def check_ai_quota_and_feature(user, feature_flag: str | None = None) -> tuple[bool, str, int]:
    """
    Validates PlatformSettings feature toggle and daily AI request / token quotas for user.
    Returns (allowed, error_message, http_status).
    """
    ps = PlatformSettings.get_solo()
    if feature_flag and not getattr(ps, feature_flag, True):
        return False, 'This platform feature is currently disabled by an administrator.', 403

    if is_admin_user(user):
        return True, '', 200

    prof = UserProfile.objects.filter(user=user).only('daily_ai_request_limit', 'daily_token_limit').first()
    req_limit = (prof.daily_ai_request_limit if prof and prof.daily_ai_request_limit > 0 else ps.default_daily_ai_requests)
    tok_limit = (prof.daily_token_limit if prof and prof.daily_token_limit > 0 else ps.default_daily_tokens)

    since = timezone.now() - timedelta(hours=24)
    qs = APIUsageRecord.objects.filter(user=user, created_at__gte=since)
    req_count = qs.count()
    if req_limit > 0 and req_count >= req_limit:
        return False, f'Daily AI request limit ({req_limit}/24h) reached. Contact an administrator to adjust your quota.', 429

    totals = qs.aggregate(p=Sum('prompt_tokens'), c=Sum('completion_tokens'))
    total_toks = int(totals.get('p') or 0) + int(totals.get('c') or 0)
    if tok_limit > 0 and total_toks >= tok_limit:
        return False, f'Daily AI token budget ({tok_limit:,} tokens/24h) reached.', 429

    return True, '', 200
