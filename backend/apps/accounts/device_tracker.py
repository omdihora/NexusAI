import datetime
import json
import re
import secrets
from typing import Any

from django.conf import settings
from django.core.cache import cache
from django.db import transaction
from django.db.models import F
from django.utils import timezone

from apps.accounts.models import LoginHistory, UserDevice, UserSession, UserSessionMeta
from apps.analytics.models import EmailDeliveryLog
from apps.analytics.telemetry import client_ip, extract_approx_location, hash_ip
from services.email_service import render_security_alert_email, send_nexus_email

_SAFE_ID_RE = re.compile(r'^[A-Za-z0-9_-]{16,64}$')
_SCREEN_RE = re.compile(r'^\d{2,5}x\d{2,5}$')
_RESTRICTED_PLACEHOLDERS = {
    '', 'none', 'null', 'undefined', 'other', 'generic', 'generic smartphone',
    'generic_android', 'generic android', 'k', 'unknown', 'n/a', 'na',
}
_FORBIDDEN_CLIENT_KEYS = {
    'imei', 'mac', 'mac_address', 'serial', 'serial_number', 'hardware_id',
    'gps', 'latitude', 'longitude', 'coords', 'files', 'clipboard',
}


def _clean_val(val: Any, fallback: str, max_len: int) -> str:
    s = ' '.join(str(val or '').split()).strip()
    if not s or s.lower() in _RESTRICTED_PLACEHOLDERS:
        return fallback
    return s[:max_len]


def _parse_client_meta_payload(request) -> dict[str, Any]:
    raw_hdr = str(request.META.get('HTTP_X_NEXUS_DEVICE_META', '') or '').strip()
    parsed = {}
    if raw_hdr and len(raw_hdr) <= 2048:
        try:
            obj = json.loads(raw_hdr)
            if isinstance(obj, dict):
                parsed = obj
        except Exception:
            parsed = {}
    data_obj = None
    try:
        if hasattr(request, 'data') and isinstance(request.data, dict):
            di = request.data.get('device_info')
            if isinstance(di, dict):
                data_obj = di
    except Exception:
        data_obj = None

    merged = {**parsed, **(data_obj or {})}
    # Strip any disallowed hardware/privacy fields if a custom client sends them
    for bad in list(merged.keys()):
        if str(bad).lower() in _FORBIDDEN_CLIENT_KEYS:
            merged.pop(bad, None)
    return merged


def resolve_or_create_device_id(request) -> tuple[str, bool]:
    """
    Retrieves a random first-party device identifier from header/body/cookie,
    or generates a new cryptographically random token (never uses fingerprinting).
    Returns (device_id, was_generated).
    """
    candidates = [
        request.META.get('HTTP_X_NEXUS_DEVICE_ID', ''),
    ]
    try:
        if hasattr(request, 'data') and isinstance(request.data, dict):
            di = request.data.get('device_info')
            if isinstance(di, dict):
                candidates.append(di.get('device_id', ''))
            candidates.append(request.data.get('device_id', ''))
    except Exception:
        pass
    candidates.append(request.COOKIES.get('nexus_did', ''))

    for raw in candidates:
        cand = str(raw or '').strip()
        if _SAFE_ID_RE.match(cand):
            return cand, False
    return secrets.token_urlsafe(24)[:48], True


def attach_device_cookie(response, device_id: str):
    if not device_id or not _SAFE_ID_RE.match(device_id):
        return response
    response.set_cookie(
        'nexus_did',
        device_id,
        max_age=365 * 24 * 60 * 60,
        httponly=True,
        secure=not getattr(settings, 'DEBUG', True),
        samesite='None' if (not getattr(settings, 'DEBUG', True) and getattr(settings, 'CROSS_SITE_COOKIES', False)) else 'Lax',
        path='/',
    )
    return response


def _strip_quotes(raw: str) -> str:
    return str(raw or '').strip().strip('"').strip("'")


def parse_device_metadata(request) -> dict[str, Any]:
    """
    Combines HTTP User-Agent (`python user-agents`), User-Agent Client Hints
    (`Sec-CH-UA-*`), and UAParser.js / browser client hints (`X-Nexus-Device-Meta`).
    Strictly treats all values as unverified client-reported metadata and uses
    'Unknown' / 'Not Available' when restricted by the browser or OS.
    """
    from user_agents import parse as ua_parse

    ua_raw = str(request.META.get('HTTP_USER_AGENT', '') or '')[:512]
    parsed_ua = ua_parse(ua_raw) if ua_raw else None
    client_meta = _parse_client_meta_payload(request)

    # 1. Server-side UA classification (python user-agents)
    ua_cat = 'Unknown'
    if parsed_ua and ua_raw:
        if parsed_ua.is_bot or any(k in ua_raw.lower() for k in ('curl/', 'python-requests', 'httpx/', 'urllib')):
            ua_cat = 'API / Client'
        elif parsed_ua.is_tablet:
            ua_cat = 'Tablet'
        elif parsed_ua.is_mobile:
            ua_cat = 'Mobile'
        elif parsed_ua.is_pc:
            ua_cat = 'Desktop'

    # Normalize Safari/iPadOS where desktop UA might need client hint or UAParser tablet signal
    ch_mobile = _strip_quotes(request.META.get('HTTP_SEC_CH_UA_MOBILE', ''))
    ch_platform = _strip_quotes(request.META.get('HTTP_SEC_CH_UA_PLATFORM', ''))
    ch_plat_ver = _strip_quotes(request.META.get('HTTP_SEC_CH_UA_PLATFORM_VERSION', ''))
    ch_model = _strip_quotes(request.META.get('HTTP_SEC_CH_UA_MODEL', ''))
    ch_brands = str(request.META.get('HTTP_SEC_CH_UA', '') or '')[:200]

    cm_cat = str(client_meta.get('device_category') or '').strip().title()
    if cm_cat in ('Mobile', 'Desktop', 'Tablet', 'Api / Client'):
        device_category = 'API / Client' if cm_cat == 'Api / Client' else cm_cat
    elif ch_mobile == '?1' and ua_cat == 'Unknown':
        device_category = 'Mobile'
    else:
        device_category = ua_cat

    ua_brand = _clean_val(getattr(getattr(parsed_ua, 'device', None), 'brand', None), 'Not Available', 80)
    ua_model = _clean_val(getattr(getattr(parsed_ua, 'device', None), 'model', None), 'Not Available', 120)
    ua_os_name = _clean_val(getattr(getattr(parsed_ua, 'os', None), 'family', None), 'Unknown', 64)
    ua_os_ver = _clean_val(getattr(getattr(parsed_ua, 'os', None), 'version_string', None), 'Not Available', 64)
    ua_br_name = _clean_val(getattr(getattr(parsed_ua, 'browser', None), 'family', None), 'Unknown', 64)
    ua_br_ver = _clean_val(getattr(getattr(parsed_ua, 'browser', None), 'version_string', None), 'Not Available', 64)

    # Merge validated client metadata & Client Hints without ever fabricating restricted fields
    ch_dict = client_meta.get('client_hints') if isinstance(client_meta.get('client_hints'), dict) else {}
    device_brand = _clean_val(client_meta.get('device_brand') or ua_brand, ua_brand, 80)
    device_model = _clean_val(
        ch_model or ch_dict.get('model') or client_meta.get('device_model') or ua_model,
        ua_model,
        120,
    )
    os_name = _clean_val(ch_platform or client_meta.get('os_name') or ua_os_name, ua_os_name, 64)
    if os_name == 'Mac OS X':
        os_name = 'macOS'

    # Windows 11 reports major platformVersion >= 13 in Client Hints while legacy UA says Windows 10.0
    raw_os_ver = _clean_val(client_meta.get('os_version') or ch_dict.get('platformVersion') or ch_plat_ver or ua_os_ver, ua_os_ver, 64)
    if os_name == 'Windows' and raw_os_ver != 'Not Available':
        try:
            maj = int(str(raw_os_ver).split('.')[0])
            if maj >= 13 and (ch_dict.get('platformVersion') or ch_plat_ver):
                raw_os_ver = '11'
            elif ua_os_ver in ('10', '10.0') and raw_os_ver.startswith(('1.', '2.', '3.', '10')):
                raw_os_ver = '10'
        except ValueError:
            pass
    os_version = raw_os_ver

    browser_name = _clean_val(client_meta.get('browser_name') or ua_br_name, ua_br_name, 64)
    if browser_name in ('Mobile Safari', 'Safari'):
        browser_name = 'Safari'
    elif browser_name == 'Edge':
        browser_name = 'Microsoft Edge'
    browser_version = _clean_val(
        ch_dict.get('uaFullVersion') or client_meta.get('browser_version') or ua_br_ver,
        ua_br_ver,
        64,
    )

    # Infer Apple brand strictly when UA explicitly states iPhone/iPad/Mac OS (not guessed on unknown Linux)
    if device_brand == 'Not Available' and device_model in ('iPhone', 'iPad', 'iPod'):
        device_brand = 'Apple'

    screen_raw = str(client_meta.get('screen_resolution') or '').strip()
    screen_resolution = screen_raw if _SCREEN_RE.match(screen_raw) else 'Not Available'

    lang_raw = str(client_meta.get('browser_language') or request.META.get('HTTP_ACCEPT_LANGUAGE', '').split(',')[0].split(';')[0] or '').strip()
    browser_language = lang_raw[:32] if lang_raw else 'Unknown'

    tz_raw = str(client_meta.get('timezone') or '').strip()
    timezone_str = tz_raw[:64] if tz_raw and '/' in tz_raw or tz_raw in ('UTC', 'GMT') else 'UTC'

    hints_saved = {}
    if ch_platform:
        hints_saved['sec_ch_platform'] = ch_platform[:40]
    if ch_plat_ver:
        hints_saved['sec_ch_platform_version'] = ch_plat_ver[:24]
    if ch_model:
        hints_saved['sec_ch_model'] = ch_model[:64]
    if ch_brands:
        hints_saved['sec_ch_ua'] = ch_brands[:180]
    if isinstance(ch_dict, dict):
        for k in ('platform', 'platformVersion', 'model', 'uaFullVersion', 'architecture', 'mobile'):
            if k in ch_dict and ch_dict[k] not in (None, ''):
                hints_saved[k] = str(ch_dict[k])[:64]

    return {
        'device_category': device_category,
        'device_brand': device_brand,
        'device_model': device_model,
        'os_name': os_name,
        'os_version': os_version,
        'browser_name': browser_name,
        'browser_version': browser_version,
        'screen_resolution': screen_resolution,
        'browser_language': browser_language,
        'timezone': timezone_str,
        'user_agent': ua_raw,
        'client_hints': hints_saved,
    }


def _send_new_device_email_throttled(request, user, device: UserDevice, auth_method: str, approx_location: str):
    if not user or not user.email:
        return
    cache_key = f'nexus_newdev_alert:{user.pk}:{device.device_id}'
    if cache.get(cache_key):
        return
    cache.set(cache_key, 1, timeout=900)  # Max once per 15 min per (user, device)

    dev_label = f"{device.device_brand} {device.device_model}".strip()
    if device.device_brand == 'Not Available' and device.device_model == 'Not Available':
        dev_label = f'{device.os_name} {device.device_category}'
    elif device.device_brand == 'Not Available':
        dev_label = device.device_model

    rows = [
        ('Account', user.email),
        ('Device', f'{dev_label} ({device.device_category})'),
        ('Operating System', f'{device.os_name} {device.os_version}'.strip()),
        ('Browser', f'{device.browser_name} {device.browser_version}'.strip()),
        ('Auth Method', auth_method.replace('_', ' ').title()),
        ('Approx. Location', approx_location or 'Undisclosed / Proxy'),
        ('Time (UTC)', timezone.now().strftime('%Y-%m-%d %H:%M UTC')),
    ]
    subject, html_body, text_body = render_security_alert_email(
        user.first_name or 'there',
        'New Device Sign-In Detected',
        'A sign-in to your Nexus AI account succeeded from an unrecognized browser or device.',
        rows,
    )
    try:
        res = send_nexus_email(
            to_email=user.email,
            subject=subject,
            html_body=html_body,
            text_body=text_body,
            category='security_alert',
        )
        EmailDeliveryLog.objects.create(
            user=user,
            recipient_email=user.email[:150],
            category='security_alert',
            resend_email_id=str(res.get('resend_email_id', ''))[:120],
            provider=res.get('provider', 'resend'),
            mode=res.get('mode', 'testing'),
            delivery_status='sent',
            credits_used=res.get('credits_used', 0),
            ip_hash=hash_ip(client_ip(request)),
        )
    except Exception as exc:
        try:
            EmailDeliveryLog.objects.create(
                user=user,
                recipient_email=user.email[:150],
                category='security_alert',
                provider='resend',
                mode='testing',
                delivery_status='error',
                error_detail=str(exc)[:255],
                ip_hash=hash_ip(client_ip(request)),
            )
        except Exception:
            pass


def record_login_and_session(
    request,
    user,
    *,
    auth_method: str,
    outcome: str = 'success',
    reason: str = '',
    session_meta: UserSessionMeta | None = None,
) -> dict[str, Any]:
    """
    Captures client device metadata, recognizes first-party device IDs, updates UserDevice,
    creates UserSession + LoginHistory records, detects suspicious anomalies, and sends
    a rate-limited Resend security alert when a known user signs in from a new device.
    """
    device_id, _ = resolve_or_create_device_id(request)
    meta = parse_device_metadata(request)
    ip_addr = client_ip(request)[:64]
    approx_loc = extract_approx_location(request)[:120]
    sk = (request.session.session_key or '')[:64] if (hasattr(request, 'session') and request.session.session_key) else ''

    device_obj = None
    session_obj = None
    is_new_device = False
    has_prior_device = False
    suspicious_reasons: list[str] = []

    if outcome != 'success':
        if reason:
            suspicious_reasons.append(reason[:120])
        LoginHistory.objects.create(
            user=user if (user and getattr(user, 'pk', None)) else None,
            user_name_snapshot=(getattr(user, 'first_name', '') or '')[:150],
            user_email_snapshot=(getattr(user, 'email', '') or '')[:150],
            auth_method=auth_method[:32],
            outcome=outcome[:24],
            is_new_device=False,
            is_suspicious=outcome == 'suspicious' or ('spoof' in reason.lower()),
            suspicious_reason='; '.join(suspicious_reasons)[:200],
            session_key=sk,
            device_category=meta['device_category'],
            device_brand=meta['device_brand'],
            device_model=meta['device_model'],
            os_name=meta['os_name'],
            os_version=meta['os_version'],
            browser_name=meta['browser_name'],
            browser_version=meta['browser_version'],
            screen_resolution=meta['screen_resolution'],
            browser_language=meta['browser_language'],
            timezone=meta['timezone'],
            ip_address=ip_addr,
            approx_location=approx_loc,
            user_agent=meta['user_agent'],
            metadata={'device_id': device_id, 'metadata_verified': False},
        )
        return {'device_id': device_id, 'is_new_device': False, 'is_suspicious': outcome == 'suspicious'}

    with transaction.atomic():
        has_prior_device = UserDevice.objects.filter(user=user).exclude(device_id=device_id).exists()
        device_obj, created = UserDevice.objects.get_or_create(
            user=user,
            device_id=device_id,
            defaults={
                **meta,
                'metadata_verified': False,
                'is_trusted': False,
                'login_count': 1,
                'last_ip_address': ip_addr,
                'last_approx_location': approx_loc,
            },
        )
        is_new_device = created
        if not created:
            for fld in (
                'device_category', 'device_brand', 'device_model', 'os_name', 'os_version',
                'browser_name', 'browser_version', 'screen_resolution', 'browser_language',
                'timezone', 'user_agent', 'client_hints',
            ):
                setattr(device_obj, fld, meta[fld])
            device_obj.login_count = F('login_count') + 1
            device_obj.last_ip_address = ip_addr
            device_obj.last_approx_location = approx_loc
            device_obj.save()
            device_obj.refresh_from_db()

        # Check suspicious patterns on successful login
        recent_cutoff = timezone.now() - datetime.timedelta(minutes=20)
        recent_fails = LoginHistory.objects.filter(
            user=user,
            outcome__in=('failed', 'suspicious'),
            login_at__gte=recent_cutoff,
        ).count()
        if recent_fails >= 3:
            suspicious_reasons.append(f'{recent_fails} recent failed/blocked login attempts prior to sign-in')

        if has_prior_device and is_new_device:
            prev_login = LoginHistory.objects.filter(user=user, outcome='success').order_by('-login_at').first()
            if (
                prev_login
                and prev_login.login_at >= timezone.now() - datetime.timedelta(hours=2)
                and prev_login.approx_location
                and approx_loc
                and prev_login.approx_location != approx_loc
                and prev_login.approx_location not in ('Local Development', 'Undisclosed / Proxy')
                and approx_loc not in ('Local Development', 'Undisclosed / Proxy')
            ):
                suspicious_reasons.append(
                    f'New device from "{approx_loc}" shortly after login from "{prev_login.approx_location}"'
                )

        if meta['device_category'] == 'API / Client':
            suspicious_reasons.append('Automated or non-standard client User-Agent')

        if sk:
            session_obj, _ = UserSession.objects.update_or_create(
                session_key=sk,
                defaults={
                    'user': user,
                    'device': device_obj,
                    'session_meta': session_meta,
                    'auth_method': auth_method[:32],
                    'status': 'active',
                    'device_category': meta['device_category'],
                    'device_brand': meta['device_brand'],
                    'device_model': meta['device_model'],
                    'os_name': meta['os_name'],
                    'os_version': meta['os_version'],
                    'browser_name': meta['browser_name'],
                    'browser_version': meta['browser_version'],
                    'screen_resolution': meta['screen_resolution'],
                    'browser_language': meta['browser_language'],
                    'timezone': meta['timezone'],
                    'ip_address': ip_addr,
                    'approx_location': approx_loc,
                    'last_path': str(request.path or '')[:160],
                    'logout_at': None,
                },
            )

        lh_obj = LoginHistory.objects.create(
            user=user,
            device=device_obj,
            user_session=session_obj,
            user_name_snapshot=(user.first_name or '')[:150],
            user_email_snapshot=(user.email or '')[:150],
            auth_method=auth_method[:32],
            outcome='success',
            is_new_device=is_new_device,
            is_suspicious=bool(suspicious_reasons),
            suspicious_reason='; '.join(suspicious_reasons)[:200],
            session_key=sk,
            device_category=meta['device_category'],
            device_brand=meta['device_brand'],
            device_model=meta['device_model'],
            os_name=meta['os_name'],
            os_version=meta['os_version'],
            browser_name=meta['browser_name'],
            browser_version=meta['browser_version'],
            screen_resolution=meta['screen_resolution'],
            browser_language=meta['browser_language'],
            timezone=meta['timezone'],
            ip_address=ip_addr,
            approx_location=approx_loc,
            user_agent=meta['user_agent'],
            metadata={'device_id': device_id, 'metadata_verified': False},
        )

    if has_prior_device and is_new_device:
        _send_new_device_email_throttled(request, user, device_obj, auth_method, approx_loc)

    return {
        'device_id': device_id,
        'device': device_obj,
        'session': session_obj,
        'login_history': lh_obj,
        'is_new_device': is_new_device,
        'is_suspicious': bool(suspicious_reasons),
    }


def mark_session_ended(session_key: str, *, status: str = 'logged_out'):
    if not session_key:
        return
    now = timezone.now()
    eff_status = status if status in ('logged_out', 'revoked', 'expired') else 'logged_out'
    UserSession.objects.filter(session_key=session_key).update(
        status=eff_status,
        logout_at=now,
        last_active_at=now,
    )
    LoginHistory.objects.filter(session_key=session_key, logout_at__isnull=True).update(logout_at=now)
