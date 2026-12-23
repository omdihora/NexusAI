import csv
import io
import os
import time
from datetime import datetime, timedelta
from django.conf import settings
from django.contrib.auth import authenticate, login
from django.contrib.auth.models import User
from django.contrib.sessions.models import Session
from django.db import connection, transaction
from django.db.models import Avg, Count, Max, Q, Sum
from django.db.models.functions import TruncDate
from django.http import HttpResponse
from django.middleware.csrf import get_token
from django.utils import timezone
from django.utils.dateparse import parse_date
from drf_spectacular.utils import OpenApiTypes, extend_schema
from openpyxl import Workbook
from rest_framework.decorators import api_view, permission_classes, throttle_classes
from rest_framework.permissions import AllowAny, BasePermission, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import SimpleRateThrottle

from apps.accounts.device_tracker import mark_session_ended
from apps.accounts.models import FaceTemplate, LoginHistory, LoginLocation, PasskeyCredential, UserDevice, UserProfile, UserSession, UserSessionMeta
from apps.agents.models import AgentExecution
from apps.analytics.models import APIUsageRecord, AdminAuditLog, EmailDeliveryLog, PlatformSettings, UserActivityEvent, WebSearchLog
from services.web_search import get_cache_stats, get_circuit_snapshots, get_search_config
from services.email_service import email_delivery_mode, get_free_quota_usage, resend_configured, resend_from_email
from services.multilingual import get_language_info
from apps.analytics.telemetry import (
    append_admin_audit,
    extract_approx_location,
    get_user_role,
    is_admin_user,
    parse_user_agent,
    record_activity_event,
    verify_admin_audit_chain,
)
from apps.analytics.totp import (
    build_otpauth_uri,
    decrypt_totp_secret,
    encrypt_totp_secret,
    generate_totp_secret,
    verify_totp_code,
)
from apps.knowledge_base.models import KnowledgeDocument
from apps.prompts.models import ModelComparison
from core.models import Conversation, ConversationAttachment, Message

ADMIN_SESSION_TTL_SECONDS = 4 * 60 * 60
ONLINE_WINDOW_MINUTES = 5


class AdminAuthThrottle(SimpleRateThrottle):
    scope = 'auth'

    def get_cache_key(self, request, view):
        ident = request.user.pk if (request.user and request.user.is_authenticated) else self.get_ident(request)
        return self.cache_format % {'scope': self.scope, 'ident': f'adm:{ident}'}


def _has_admin_portal_session(request) -> bool:
    if not request.user or not request.user.is_authenticated or not is_admin_user(request.user):
        return False
    ts = float(request.session.get('admin_portal_verified_at', 0) or 0)
    if (timezone.now().timestamp() - ts) > ADMIN_SESSION_TTL_SECONDS:
        return False
    return True


class IsVerifiedAdmin(BasePermission):
    message = 'Administrator authentication required.'

    def has_permission(self, request, view):
        if not request.user or not request.user.is_authenticated:
            self.message = 'Authentication required.'
            return False
        if not is_admin_user(request.user):
            self.message = 'Access denied: administrator privileges are required.'
            return False
        if not _has_admin_portal_session(request):
            self.message = 'Admin portal verification required. Authenticate via the Admin Console gate.'
            return False
        return True


class IsFullAdmin(IsVerifiedAdmin):
    message = 'Full administrator privileges required for this action.'

    def has_permission(self, request, view):
        if not super().has_permission(request, view):
            return False
        role = get_user_role(request.user)
        return role in ('admin', 'superadmin')


def _safe_csv_cell(val):
    if val is None:
        return ''
    s = str(val)
    if s and s[0] in ('=', '+', '-', '@', '\t', '\r'):
        return "'" + s
    return s


def _process_rss_mb() -> float:
    try:
        status_path = '/proc/self/status'
        if os.path.exists(status_path):
            with open(status_path, 'r', encoding='utf-8') as f:
                for line in f:
                    if line.startswith('VmRSS:'):
                        kb = float(line.split()[1])
                        return round(kb / 1024.0, 1)
        if os.name == 'nt':
            import ctypes
            from ctypes import wintypes

            class PROCESS_MEMORY_COUNTERS(ctypes.Structure):
                _fields_ = [
                    ('cb', wintypes.DWORD),
                    ('PageFaultCount', wintypes.DWORD),
                    ('PeakWorkingSetSize', ctypes.c_size_t),
                    ('WorkingSetSize', ctypes.c_size_t),
                    ('QuotaPeakPagedPoolUsage', ctypes.c_size_t),
                    ('QuotaPagedPoolUsage', ctypes.c_size_t),
                    ('QuotaPeakNonPagedPoolUsage', ctypes.c_size_t),
                    ('QuotaNonPagedPoolUsage', ctypes.c_size_t),
                    ('PagefileUsage', ctypes.c_size_t),
                    ('PeakPagefileUsage', ctypes.c_size_t),
                ]

            pmc = PROCESS_MEMORY_COUNTERS()
            pmc.cb = ctypes.sizeof(PROCESS_MEMORY_COUNTERS)
            handle = ctypes.windll.kernel32.GetCurrentProcess()
            if ctypes.windll.psapi.GetProcessMemoryInfo(handle, ctypes.byref(pmc), pmc.cb):
                return round(pmc.WorkingSetSize / (1024.0 * 1024.0), 1)
    except Exception:
        pass
    return 0.0


def _date_filters(request, qs, field: str = 'created_at'):
    df = request.query_params.get('date_from', '').strip()
    dt = request.query_params.get('date_to', '').strip()
    if df:
        d = parse_date(df)
        if d:
            qs = qs.filter(**{f'{field}__date__gte': d})
    if dt:
        d = parse_date(dt)
        if d:
            qs = qs.filter(**{f'{field}__date__lte': d})
    return qs


def _paginate(request, qs, default_size: int = 25, max_size: int = 100):
    try:
        page = max(1, int(request.query_params.get('page', 1)))
    except (TypeError, ValueError):
        page = 1
    try:
        page_size = max(1, min(max_size, int(request.query_params.get('page_size', default_size))))
    except (TypeError, ValueError):
        page_size = default_size
    total = qs.count()
    offset = (page - 1) * page_size
    items = list(qs[offset:offset + page_size])
    return items, {
        'page': page,
        'page_size': page_size,
        'total': total,
        'total_pages': max(1, (total + page_size - 1) // page_size),
    }


def _client_ip_local(request) -> str:
    xff = request.META.get('HTTP_X_FORWARDED_FOR', '')
    return (xff.split(',')[0].strip() if xff else request.META.get('REMOTE_ADDR', ''))[:64]


# --- Separate Admin Authentication & Optional Two-Factor Authentication ---


@extend_schema(responses=OpenApiTypes.OBJECT)
@api_view(['GET'])
@permission_classes([AllowAny])
def admin_auth_status(r):
    ps = PlatformSettings.get_solo()
    eligible = is_admin_user(r.user)
    prof = UserProfile.objects.filter(user=r.user).first() if eligible else None
    return Response({
        'authenticated': bool(r.user and r.user.is_authenticated),
        'admin_eligible': eligible,
        'admin_session_verified': _has_admin_portal_session(r),
        'role': get_user_role(r.user) if eligible else 'none',
        'two_factor_enabled': bool(prof and prof.admin_2fa_enabled),
        'two_factor_required': ps.require_admin_2fa,
        'csrf': get_token(r),
    })


@extend_schema(request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@api_view(['POST'])
@permission_classes([AllowAny])
@throttle_classes([AdminAuthThrottle])
def admin_auth_login(r):
    email = str(r.data.get('email', '')).strip().lower()
    password = str(r.data.get('password', ''))
    totp_code = str(r.data.get('totp_code', '')).strip()

    user = None
    if email and password:
        user = authenticate(r, username=email, password=password)
    elif r.user and r.user.is_authenticated and password:
        if r.user.has_usable_password() and r.user.check_password(password):
            user = r.user

    if not user:
        cand = User.objects.filter(username=email).first() if email else None
        record_activity_event(
            request=r,
            user=cand,
            category='security',
            action='admin.login_failed',
            feature='admin_portal',
            status='warning',
            status_code=401,
            metadata={'email_attempted': email[:150]},
        )
        return Response({'error': 'Invalid administrator credentials.'}, status=401)

    if not is_admin_user(user):
        record_activity_event(
            request=r,
            user=user,
            category='security',
            action='admin.unauthorized_portal_attempt',
            feature='admin_portal',
            status='warning',
            status_code=403,
        )
        return Response({'error': 'Access denied. This account does not have administrator privileges.'}, status=403)

    prof, _ = UserProfile.objects.get_or_create(user=user)
    if prof.admin_2fa_enabled and prof.admin_2fa_secret_encrypted:
        if not totp_code:
            return Response({
                'requires_2fa': True,
                'message': 'Enter the 6-digit code from your authenticator app.',
            }, status=202)
        try:
            secret = decrypt_totp_secret(prof.admin_2fa_secret_encrypted)
        except Exception:
            return Response({'error': '2FA configuration error; contact a super administrator.'}, status=500)
        if not verify_totp_code(secret, totp_code):
            record_activity_event(
                request=r,
                user=user,
                category='security',
                action='admin.2fa_failed',
                feature='admin_portal',
                status='warning',
                status_code=401,
            )
            return Response({'error': 'Invalid 2FA authenticator code.'}, status=401)

    if not r.user.is_authenticated or r.user.pk != user.pk:
        login(r, user, backend='django.contrib.auth.backends.ModelBackend')

    now_ts = timezone.now()
    r.session['admin_portal_verified_at'] = now_ts.timestamp()
    r.session['recent_auth_at'] = now_ts.timestamp()
    prof.admin_last_verified_at = now_ts
    prof.save(update_fields=['admin_last_verified_at'])

    if not r.session.session_key:
        r.session.save()
    ua = str(r.META.get('HTTP_USER_AGENT', ''))[:255]
    browser, os_name, device_type = parse_user_agent(ua)
    UserSessionMeta.objects.update_or_create(
        session_key=r.session.session_key,
        defaults={
            'user': user,
            'user_agent': ua,
            'browser': browser[:64],
            'os': os_name[:64],
            'device_type': device_type[:24],
            'ip_address': _client_ip_local(r),
            'approx_location': extract_approx_location(r),
            'last_path': '/admin',
            'is_revoked': False,
        },
    )

    append_admin_audit(
        request=r,
        actor=user,
        action='admin.portal_login',
        target_user_id=user.id,
        target_label=user.email,
        metadata={'two_factor_used': prof.admin_2fa_enabled},
    )
    return Response({
        'verified': True,
        'role': get_user_role(user),
        'two_factor_enabled': prof.admin_2fa_enabled,
        'email': user.email,
        'name': user.first_name,
        'csrf': get_token(r),
    })


@extend_schema(request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@api_view(['POST'])
@permission_classes([IsAuthenticated])
def admin_auth_logout(r):
    actor = r.user if is_admin_user(r.user) else None
    r.session.pop('admin_portal_verified_at', None)
    if actor:
        append_admin_audit(request=r, actor=actor, action='admin.portal_logout', target_user_id=actor.id, target_label=actor.email)
    return Response({'verified': False, 'message': 'Admin portal session locked.'})


@extend_schema(request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@api_view(['POST'])
@permission_classes([IsVerifiedAdmin])
def admin_2fa_setup(r):
    prof, _ = UserProfile.objects.get_or_create(user=r.user)
    secret = generate_totp_secret()
    r.session['pending_admin_2fa_secret'] = secret
    return Response({
        'secret': secret,
        'otpauth_uri': build_otpauth_uri(r.user.email, secret),
        'already_enabled': prof.admin_2fa_enabled,
    })


@extend_schema(request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@api_view(['POST'])
@permission_classes([IsVerifiedAdmin])
def admin_2fa_enable(r):
    secret = r.session.get('pending_admin_2fa_secret', '')
    code = str(r.data.get('code', '')).strip()
    if not secret:
        return Response({'error': 'Start 2FA setup first.'}, status=400)
    if not verify_totp_code(secret, code):
        return Response({'error': 'Verification code did not match. Check your authenticator app clock.'}, status=400)
    prof, _ = UserProfile.objects.get_or_create(user=r.user)
    prof.admin_2fa_secret_encrypted = encrypt_totp_secret(secret)
    prof.admin_2fa_enabled = True
    prof.save(update_fields=['admin_2fa_secret_encrypted', 'admin_2fa_enabled'])
    r.session.pop('pending_admin_2fa_secret', None)
    append_admin_audit(request=r, actor=r.user, action='admin.2fa_enabled', target_user_id=r.user.id, target_label=r.user.email)
    return Response({'two_factor_enabled': True, 'message': 'Admin 2FA enabled.'})


@extend_schema(request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@api_view(['POST'])
@permission_classes([IsVerifiedAdmin])
def admin_2fa_disable(r):
    pw = str(r.data.get('password', ''))
    if not r.user.check_password(pw):
        return Response({'error': 'Confirm your administrator password to disable 2FA.'}, status=403)
    prof, _ = UserProfile.objects.get_or_create(user=r.user)
    prof.admin_2fa_enabled = False
    prof.admin_2fa_secret_encrypted = None
    prof.save(update_fields=['admin_2fa_enabled', 'admin_2fa_secret_encrypted'])
    append_admin_audit(request=r, actor=r.user, action='admin.2fa_disabled', target_user_id=r.user.id, target_label=r.user.email)
    return Response({'two_factor_enabled': False, 'message': 'Admin 2FA disabled.'})


# --- Overview & Real-Time Metrics ---


@extend_schema(responses=OpenApiTypes.OBJECT)
@api_view(['GET'])
@permission_classes([IsVerifiedAdmin])
def admin_overview(r):
    try:
        days = max(1, min(90, int(r.query_params.get('days', 14))))
    except (TypeError, ValueError):
        days = 14

    now = timezone.now()
    since = now - timedelta(days=days)
    online_cutoff = now - timedelta(minutes=ONLINE_WINDOW_MINUTES)

    t_db0 = time.perf_counter()
    with connection.cursor() as cur:
        cur.execute('SELECT 1')
        cur.fetchone()
    db_latency_ms = round((time.perf_counter() - t_db0) * 1000, 2)

    total_users = User.objects.count()
    active_accounts = User.objects.filter(is_active=True).exclude(profile__account_status__in=['suspended', 'deactivated']).count()
    suspended_accounts = UserProfile.objects.filter(account_status='suspended').count()
    deactivated_accounts = UserProfile.objects.filter(account_status='deactivated').count()
    new_users_period = User.objects.filter(date_joined__gte=since).count()

    valid_session_keys = set(
        Session.objects.filter(expire_date__gt=now).values_list('session_key', flat=True)
    )
    active_sessions_qs = UserSessionMeta.objects.filter(session_key__in=valid_session_keys, is_revoked=False)
    online_user_ids = set(active_sessions_qs.filter(last_seen_at__gte=online_cutoff).values_list('user_id', flat=True))
    recent_profile_online = set(UserProfile.objects.filter(last_activity_at__gte=online_cutoff).values_list('user_id', flat=True))
    online_now = len(online_user_ids | recent_profile_online)

    api_qs = APIUsageRecord.objects.filter(created_at__gte=since)
    tok_agg = api_qs.aggregate(
        prompt_sum=Sum('prompt_tokens'),
        completion_sum=Sum('completion_tokens'),
        avg_ms=Avg('duration_ms'),
    )
    total_tokens = int(tok_agg.get('prompt_sum') or 0) + int(tok_agg.get('completion_sum') or 0)

    ev_qs = UserActivityEvent.objects.filter(created_at__gte=since)
    face_success = ev_qs.filter(action='auth.face_login').count()
    face_failed = ev_qs.filter(action__in=['auth.face_login_failed', 'security.face_spoof_blocked']).count()
    suspicious_events = ev_qs.filter(category='security').count()

    # Daily timeseries across selected window
    daily_events = {
        row['day'].isoformat(): row['count']
        for row in ev_qs.annotate(day=TruncDate('created_at')).values('day').annotate(count=Count('id'))
        if row['day']
    }
    daily_ai = {
        row['day'].isoformat(): {'calls': row['calls'], 'errors': row['errors'], 'tokens': int(row['ptok'] or 0) + int(row['ctok'] or 0)}
        for row in api_qs.annotate(day=TruncDate('created_at')).values('day').annotate(
            calls=Count('id'),
            errors=Count('id', filter=Q(success=False)),
            ptok=Sum('prompt_tokens'),
            ctok=Sum('completion_tokens'),
        )
        if row['day']
    }
    timeseries = []
    for offset in range(days - 1, -1, -1):
        d_str = (now - timedelta(days=offset)).date().isoformat()
        ai_d = daily_ai.get(d_str, {'calls': 0, 'errors': 0, 'tokens': 0})
        timeseries.append({
            'date': d_str,
            'events': daily_events.get(d_str, 0),
            'ai_calls': ai_d['calls'],
            'errors': ai_d['errors'],
            'tokens': ai_d['tokens'],
        })

    provider_usage = list(
        api_qs.values('provider')
        .annotate(
            calls=Count('id'),
            errors=Count('id', filter=Q(success=False)),
            avg_ms=Avg('duration_ms'),
            prompt_tokens=Sum('prompt_tokens'),
            completion_tokens=Sum('completion_tokens'),
        )
        .order_by('-calls')
    )

    feature_usage = list(
        ev_qs.exclude(feature='').values('feature').annotate(count=Count('id')).order_by('-count')[:10]
    )
    device_breakdown = list(
        ev_qs.exclude(device_type='').values('device_type').annotate(count=Count('id')).order_by('-count')
    )
    browser_breakdown = list(
        ev_qs.exclude(browser='').values('browser').annotate(count=Count('id')).order_by('-count')[:8]
    )

    from services.face_engine.face import get_configured_engine
    face_eng, face_model = get_configured_engine()

    return Response({
        'window_days': days,
        'summary': {
            'total_users': total_users,
            'active_accounts': active_accounts,
            'suspended_accounts': suspended_accounts,
            'deactivated_accounts': deactivated_accounts,
            'online_now': online_now,
            'new_users_period': new_users_period,
            'active_sessions': active_sessions_qs.count(),
            'total_conversations': Conversation.objects.count(),
            'total_messages': Message.objects.count(),
            'total_ai_requests': api_qs.count(),
            'total_tokens': total_tokens,
            'api_errors': api_qs.filter(success=False).count(),
            'avg_ai_latency_ms': round(float(tok_agg.get('avg_ms') or 0), 1),
            'total_uploads': ConversationAttachment.objects.count() + KnowledgeDocument.objects.count(),
            'agent_executions': AgentExecution.objects.count(),
            'face_enrolled_users': FaceTemplate.objects.filter(is_active=True, consent_given=True).count(),
            'face_auth_success': face_success,
            'face_auth_failed': face_failed,
            'suspicious_events': suspicious_events,
        },
        'timeseries': timeseries,
        'provider_usage': provider_usage,
        'feature_usage': feature_usage,
        'device_breakdown': device_breakdown,
        'browser_breakdown': browser_breakdown,
        'system': {
            'process_rss_mb': _process_rss_mb(),
            'db_latency_ms': db_latency_ms,
            'db_vendor': connection.vendor,
            'face_engine': f'{face_eng} ({face_model})',
            'debug_mode': settings.DEBUG,
            'server_time': now,
        },
    })


# --- User Management & Individual User Timeline ---


def _serialize_admin_user_row(
    u: User,
    online_ids: set[int],
    last_ev_map: dict,
    token_map: dict,
    conv_map: dict,
    req_map: dict,
    upload_map: dict,
    face_set: set[int],
    live_session_map: dict | None = None,
    face_photo_set: set[int] | None = None,
):
    prof = getattr(u, 'profile', None)
    last_ev = last_ev_map.get(u.id)
    is_online = u.id in online_ids
    live_sess = (live_session_map or {}).get(u.id) or {}
    has_photo = u.id in (face_photo_set or set())
    return {
        'id': u.id,
        'email': u.email,
        'name': u.first_name,
        'role': get_user_role(u),
        'is_staff': u.is_staff,
        'is_superuser': u.is_superuser,
        'is_active': u.is_active,
        'account_status': prof.account_status if prof else 'active',
        'suspended_reason': prof.suspended_reason if prof else '',
        'analytics_consent': prof.analytics_consent if prof else True,
        'search_analytics_consent': prof.search_analytics_consent if prof else False,
        'shared_support_access': prof.shared_support_access if prof else False,
        'daily_ai_request_limit': prof.daily_ai_request_limit if prof else 0,
        'daily_token_limit': prof.daily_token_limit if prof else 0,
        'admin_2fa_enabled': prof.admin_2fa_enabled if prof else False,
        'date_joined': u.date_joined,
        'last_login': u.last_login,
        'last_activity_at': (prof.last_activity_at if prof and prof.last_activity_at else last_ev),
        'is_online': is_online,
        'current_page': live_sess.get('last_path', ''),
        'browser': live_sess.get('browser', ''),
        'device_type': live_sess.get('device_type', ''),
        'conversations': conv_map.get(u.id, 0),
        'ai_requests': req_map.get(u.id, 0),
        'tokens_consumed': token_map.get(u.id, 0),
        'uploads': upload_map.get(u.id, 0),
        'face_enrolled': u.id in face_set,
        'has_face_photo': has_photo,
        'face_photo_url': f'/api/v1/admin/users/{u.id}/face-photo/' if has_photo else None,
    }


@extend_schema(operation_id='admin_users_list', responses=OpenApiTypes.OBJECT)
@api_view(['GET'])
@permission_classes([IsVerifiedAdmin])
def admin_users_list(r):
    q = r.query_params.get('q', '').strip()
    role_f = r.query_params.get('role', '').strip()
    status_f = r.query_params.get('status', '').strip()
    online_f = r.query_params.get('online', '').strip().lower()

    qs = User.objects.select_related('profile').order_by('-date_joined')
    if q:
        qs = qs.filter(Q(email__icontains=q) | Q(first_name__icontains=q))
    if role_f:
        qs = qs.filter(profile__role=role_f)
    if status_f:
        qs = qs.filter(profile__account_status=status_f)

    online_cutoff = timezone.now() - timedelta(minutes=ONLINE_WINDOW_MINUTES)
    online_ids = set(
        UserSessionMeta.objects.filter(last_seen_at__gte=online_cutoff, is_revoked=False).values_list('user_id', flat=True)
    ) | set(
        UserProfile.objects.filter(last_activity_at__gte=online_cutoff).values_list('user_id', flat=True)
    )
    if online_f == 'true':
        qs = qs.filter(id__in=online_ids)
    elif online_f == 'false':
        qs = qs.exclude(id__in=online_ids)

    qs = _date_filters(r, qs, field='date_joined')
    users_page, pagination = _paginate(r, qs, default_size=20)
    uids = [u.id for u in users_page]

    conv_map = dict(Conversation.objects.filter(user_id__in=uids).values('user_id').annotate(c=Count('id')).values_list('user_id', 'c'))
    api_aggs = APIUsageRecord.objects.filter(user_id__in=uids).values('user_id').annotate(
        reqs=Count('id'), p=Sum('prompt_tokens'), c=Sum('completion_tokens')
    )
    req_map = {x['user_id']: x['reqs'] for x in api_aggs}
    token_map = {x['user_id']: int(x['p'] or 0) + int(x['c'] or 0) for x in api_aggs}
    att_map = dict(ConversationAttachment.objects.filter(user_id__in=uids).values('user_id').annotate(c=Count('id')).values_list('user_id', 'c'))
    kb_map = dict(KnowledgeDocument.objects.filter(user_id__in=uids).values('user_id').annotate(c=Count('id')).values_list('user_id', 'c'))
    upload_map = {uid: att_map.get(uid, 0) + kb_map.get(uid, 0) for uid in uids}
    face_qs = FaceTemplate.objects.filter(user_id__in=uids, is_active=True, consent_given=True)
    face_set = set(face_qs.values_list('user_id', flat=True))
    face_photo_set = set(face_qs.filter(encrypted_photo__isnull=False).values_list('user_id', flat=True))
    last_ev_map = dict(UserActivityEvent.objects.filter(user_id__in=uids).values('user_id').annotate(mx=Max('created_at')).values_list('user_id', 'mx'))
    live_session_map = {}
    for sm in UserSessionMeta.objects.filter(user_id__in=uids, last_seen_at__gte=online_cutoff, is_revoked=False).order_by('-last_seen_at'):
        if sm.user_id not in live_session_map:
            live_session_map[sm.user_id] = {
                'last_path': sm.last_path,
                'browser': sm.browser,
                'device_type': sm.device_type,
            }

    results = [
        _serialize_admin_user_row(u, online_ids, last_ev_map, token_map, conv_map, req_map, upload_map, face_set, live_session_map, face_photo_set)
        for u in users_page
    ]
    return Response({'results': results, 'pagination': pagination})


@extend_schema(methods=['GET'], operation_id='admin_user_detail_get', responses=OpenApiTypes.OBJECT)
@extend_schema(methods=['PATCH'], operation_id='admin_user_detail_patch', request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@extend_schema(methods=['DELETE'], operation_id='admin_user_detail_delete', responses=OpenApiTypes.OBJECT)
@api_view(['GET', 'PATCH', 'DELETE'])
@permission_classes([IsVerifiedAdmin])
def admin_user_detail(r, user_id: int):
    target = User.objects.select_related('profile').filter(pk=user_id).first()
    if not target:
        return Response({'error': 'User not found.'}, status=404)
    prof, _ = UserProfile.objects.get_or_create(user=target)
    actor_role = get_user_role(r.user)

    if r.method == 'DELETE':
        if actor_role not in ('admin', 'superadmin'):
            return Response({'error': 'Only full administrators can delete accounts.'}, status=403)
        if target.pk == r.user.pk:
            return Response({'error': 'Administrators cannot delete their own account from the Admin Console.'}, status=400)
        if target.is_superuser and actor_role != 'superadmin':
            return Response({'error': 'Only a Super Administrator can remove another Super Administrator.'}, status=403)
        target_email = target.email
        append_admin_audit(
            request=r,
            actor=r.user,
            action='admin.user_deleted',
            target_user_id=target.id,
            target_label=target_email,
        )
        Session.objects.filter(session_key__in=UserSessionMeta.objects.filter(user=target).values_list('session_key', flat=True)).delete()
        target.delete()
        from services.face_engine.face import invalidate_face_template_cache
        invalidate_face_template_cache()
        return Response(status=204)

    if r.method == 'PATCH':
        if actor_role not in ('admin', 'superadmin'):
            return Response({'error': 'Moderators have read-only access and cannot modify accounts or permissions.'}, status=403)
        changes = {}

        if 'account_status' in r.data:
            new_status = str(r.data['account_status']).strip().lower()
            if new_status not in ('active', 'suspended', 'deactivated'):
                return Response({'error': 'Invalid account status.'}, status=400)
            if target.pk == r.user.pk and new_status != 'active':
                return Response({'error': 'You cannot suspend or deactivate your own administrator account.'}, status=400)
            prof.account_status = new_status
            prof.suspended_reason = str(r.data.get('suspended_reason', '')).strip()[:255] if new_status != 'active' else ''
            target.is_active = new_status == 'active'
            changes['account_status'] = new_status
            if new_status != 'active':
                # Instantly revoke all active sessions for this user
                skeys = set(UserSessionMeta.objects.filter(user=target).values_list('session_key', flat=True))
                skeys.update(UserSession.objects.filter(user=target, status='active').values_list('session_key', flat=True))
                UserSessionMeta.objects.filter(user=target).update(is_revoked=True)
                for sk in skeys:
                    mark_session_ended(sk, status='revoked')
                Session.objects.filter(session_key__in=list(skeys)).delete()

        if 'role' in r.data:
            new_role = str(r.data['role']).strip().lower()
            if new_role not in ('user', 'moderator', 'admin', 'superadmin'):
                return Response({'error': 'Invalid role.'}, status=400)
            if target.pk == r.user.pk and new_role != prof.role:
                return Response({'error': 'You cannot alter your own administrative role.'}, status=400)
            if (new_role in ('admin', 'superadmin') or prof.role == 'superadmin') and actor_role != 'superadmin':
                return Response({'error': 'Only a Super Administrator can assign or revoke Admin / SuperAdmin roles.'}, status=403)
            prof.role = new_role
            target.is_staff = new_role in ('moderator', 'admin', 'superadmin')
            target.is_superuser = new_role == 'superadmin'
            changes['role'] = new_role

        for limit_field in ('daily_ai_request_limit', 'daily_token_limit'):
            if limit_field in r.data:
                try:
                    val = max(0, min(10_000_000, int(r.data[limit_field])))
                    setattr(prof, limit_field, val)
                    changes[limit_field] = val
                except (TypeError, ValueError):
                    return Response({'error': f'Invalid integer for {limit_field}.'}, status=400)

        with transaction.atomic():
            prof.save()
            target.save(update_fields=['is_active', 'is_staff', 'is_superuser'])

        from services.face_engine.face import invalidate_face_template_cache
        invalidate_face_template_cache()

        append_admin_audit(
            request=r,
            actor=r.user,
            action='admin.user_updated',
            target_user_id=target.id,
            target_label=target.email,
            metadata=changes,
        )

    # GET full metadata profile + chronological timeline (never exposes private prompts/file contents/embeddings)
    if r.method == 'GET':
        append_admin_audit(
            request=r,
            actor=r.user,
            action='admin.view_user_profile',
            target_user_id=target.id,
            target_label=target.email,
        )

    online_cutoff = timezone.now() - timedelta(minutes=ONLINE_WINDOW_MINUTES)
    online_ids = set(
        UserSessionMeta.objects.filter(user=target, last_seen_at__gte=online_cutoff, is_revoked=False).values_list('user_id', flat=True)
    )
    if prof.last_activity_at and prof.last_activity_at >= online_cutoff:
        online_ids.add(target.id)

    api_agg = APIUsageRecord.objects.filter(user=target).aggregate(
        reqs=Count('id'),
        errs=Count('id', filter=Q(success=False)),
        p=Sum('prompt_tokens'),
        c=Sum('completion_tokens'),
        avg_ms=Avg('duration_ms'),
    )

    tl_qs = UserActivityEvent.objects.filter(user=target)
    cat_f = r.query_params.get('category', '').strip()
    if cat_f:
        tl_qs = tl_qs.filter(category=cat_f)
    tl_qs = _date_filters(r, tl_qs)
    timeline_items, tl_pag = _paginate(r, tl_qs, default_size=25)

    # File upload metadata ONLY (no extracted_text or private content)
    chat_files = list(
        ConversationAttachment.objects.filter(user=target)
        .order_by('-created_at')[:30]
        .values('id', 'filename', 'ext', 'mime_type', 'file_size', 'kind', 'page_count', 'is_scanned', 'status', 'created_at')
    )
    kb_files = list(
        KnowledgeDocument.objects.filter(user=target)
        .order_by('-created_at')[:30]
        .values('id', 'filename', 'file_type', 'file_size', 'chunk_count', 'status', 'created_at')
    )
    sessions = list(
        UserSessionMeta.objects.filter(user=target)
        .order_by('-last_seen_at')[:25]
        .values('id', 'browser', 'os', 'device_type', 'approx_location', 'last_path', 'is_revoked', 'created_at', 'last_seen_at')
    )
    for s in sessions:
        s['duration_seconds'] = max(0, int((s['last_seen_at'] - s['created_at']).total_seconds()))
        s['is_online'] = (not s['is_revoked']) and (s['last_seen_at'] >= online_cutoff)

    def _ser_ev(ev):
        return {
            'id': ev.id,
            'category': ev.category,
            'action': ev.action,
            'path': ev.path,
            'feature': ev.feature,
            'status': ev.status,
            'status_code': ev.status_code,
            'duration_ms': ev.duration_ms,
            'browser': ev.browser,
            'os': ev.os,
            'device_type': ev.device_type,
            'approx_location': ev.approx_location,
            'metadata': ev.metadata,
            'created_at': ev.created_at,
        }

    search_qs = _date_filters(r, UserActivityEvent.objects.filter(user=target, category='search').order_by('-created_at', '-id'))[:60]
    nav_qs = _date_filters(r, UserActivityEvent.objects.filter(user=target, category__in=['navigation', 'feature', 'ui']).order_by('-created_at', '-id'))[:80]
    login_qs = _date_filters(
        r,
        UserActivityEvent.objects.filter(
            user=target,
            action__in=[
                'auth.login', 'auth.login_failed', 'auth.face_login', 'auth.face_login_failed',
                'auth.passkey_login', 'auth.logout', 'auth.register', 'account.profile_update',
                'account.password_change', 'auth.blocked_suspended',
            ],
        ).order_by('-created_at', '-id'),
    )[:60]
    sec_qs = _date_filters(
        r,
        UserActivityEvent.objects.filter(user=target).filter(
            Q(category='security') | Q(status__in=['warning', 'error'])
        ).order_by('-created_at', '-id'),
    )[:60]
    file_events = list(_date_filters(r, UserActivityEvent.objects.filter(user=target, category='file').order_by('-created_at', '-id'))[:50])

    user_api_qs = _date_filters(r, APIUsageRecord.objects.filter(user=target).order_by('-created_at'))
    ai_recent = list(
        user_api_qs[:60].values('id', 'provider', 'model_id', 'endpoint', 'feature', 'status_code', 'duration_ms', 'prompt_tokens', 'completion_tokens', 'success', 'error_message', 'created_at')
    )
    ai_models_used = list(
        user_api_qs.values('provider', 'model_id').annotate(
            calls=Count('id'),
            errors=Count('id', filter=Q(success=False)),
            tokens=Sum('prompt_tokens') + Sum('completion_tokens'),
            avg_ms=Avg('duration_ms'),
        ).order_by('-calls')[:15]
    )

    since_14 = timezone.now() - timedelta(days=14)
    u_ev_daily = {
        row['day'].isoformat(): row['c']
        for row in UserActivityEvent.objects.filter(user=target, created_at__gte=since_14).annotate(day=TruncDate('created_at')).values('day').annotate(c=Count('id'))
        if row['day']
    }
    u_ai_daily = {
        row['day'].isoformat(): {'calls': row['calls'], 'tokens': int(row['p'] or 0) + int(row['c'] or 0)}
        for row in APIUsageRecord.objects.filter(user=target, created_at__gte=since_14).annotate(day=TruncDate('created_at')).values('day').annotate(calls=Count('id'), p=Sum('prompt_tokens'), c=Sum('completion_tokens'))
        if row['day']
    }
    user_timeseries = []
    for offset in range(13, -1, -1):
        ds = (timezone.now() - timedelta(days=offset)).date().isoformat()
        ad = u_ai_daily.get(ds, {'calls': 0, 'tokens': 0})
        user_timeseries.append({'date': ds, 'events': u_ev_daily.get(ds, 0), 'ai_calls': ad['calls'], 'tokens': ad['tokens']})

    feature_breakdown = list(
        UserActivityEvent.objects.filter(user=target).exclude(feature='').values('feature').annotate(count=Count('id')).order_by('-count')[:10]
    )

    # Explicitly shared chats ONLY (requires BOTH profile.shared_support_access AND conversation.shared_with_admin)
    shared_chats = []
    if prof.shared_support_access:
        shared_chats = list(
            Conversation.objects.filter(user=target, shared_with_admin=True)
            .order_by('-updated_at')[:20]
            .values('id', 'title', 'provider', 'model_id', 'created', 'updated_at')
        )

    # Conversation metadata history (titles, model, message count — NO message contents unless explicitly shared)
    conversation_history = list(
        Conversation.objects.filter(user=target)
        .annotate(message_count=Count('messages'))
        .order_by('-updated_at', '-id')[:40]
        .values('id', 'title', 'provider', 'model_id', 'shared_with_admin', 'message_count', 'created', 'updated_at')
    )

    search_items = [_ser_ev(e) for e in search_qs]
    if prof.search_analytics_consent:
        seen_sigs = {(s.get('metadata') or {}).get('query', '') for s in search_items if s.get('metadata')}
        hist_qs = _date_filters(r, Message.objects.filter(conversation__user=target, role='user').order_by('-created'), 'created')[:40]
        for msg in hist_qs:
            q_prev = (msg.content or '').strip()[:180]
            if not q_prev or q_prev in seen_sigs:
                continue
            seen_sigs.add(q_prev)
            search_items.append({
                'id': f'msg-{msg.id}',
                'category': 'search',
                'action': 'chat.prompt_history',
                'path': '/app/chat',
                'feature': 'chat',
                'status': 'success',
                'status_code': 200,
                'duration_ms': 0,
                'browser': 'Nexus History',
                'os': '',
                'device_type': '',
                'approx_location': '',
                'metadata': {'scope': 'chat', 'query': q_prev, 'query_recorded': True},
                'created_at': msg.created,
            })
        for ag in _date_filters(r, AgentExecution.objects.filter(user=target).order_by('-created_at'))[:20]:
            q_prev = (ag.objective or '').strip()[:180]
            if q_prev and q_prev not in seen_sigs:
                search_items.append({
                    'id': f'ag-{ag.id}',
                    'category': 'search',
                    'action': 'agent.objective_history',
                    'path': '/app/agents',
                    'feature': 'agents',
                    'status': 'success',
                    'status_code': 200,
                    'duration_ms': ag.duration_ms,
                    'browser': 'Nexus History',
                    'os': '',
                    'device_type': '',
                    'approx_location': '',
                    'metadata': {'scope': 'agents', 'query': q_prev, 'query_recorded': True},
                    'created_at': ag.created_at,
                })
        for mc in _date_filters(r, ModelComparison.objects.filter(user=target).order_by('-created_at'))[:20]:
            q_prev = (mc.prompt or '').strip()[:180]
            if q_prev and q_prev not in seen_sigs:
                search_items.append({
                    'id': f'mc-{mc.id}',
                    'category': 'search',
                    'action': 'arena.prompt_history',
                    'path': '/app/arena',
                    'feature': 'arena',
                    'status': 'success',
                    'status_code': 200,
                    'duration_ms': 0,
                    'browser': 'Nexus History',
                    'os': '',
                    'device_type': '',
                    'approx_location': '',
                    'metadata': {'scope': 'arena', 'query': q_prev, 'query_recorded': True},
                    'created_at': mc.created_at,
                })
        search_items.sort(key=lambda x: str(x['created_at']), reverse=True)

    devices_qs = list(UserDevice.objects.filter(user=target).order_by('-last_login_at')[:50])
    active_sess_counts = {}
    for us_row in UserSession.objects.filter(user=target, status='active').values('device_id'):
        did_fk = us_row.get('device_id')
        if did_fk:
            active_sess_counts[did_fk] = active_sess_counts.get(did_fk, 0) + 1
    user_devices = [
        {
            'id': d.id,
            'device_id': d.device_id,
            'device_category': d.device_category,
            'device_brand': d.device_brand,
            'device_model': d.device_model,
            'os_name': d.os_name,
            'os_version': d.os_version,
            'browser_name': d.browser_name,
            'browser_version': d.browser_version,
            'screen_resolution': d.screen_resolution,
            'browser_language': d.browser_language,
            'timezone': d.timezone,
            'metadata_verified': d.metadata_verified,
            'login_count': d.login_count,
            'active_sessions': active_sess_counts.get(d.id, 0),
            'first_login_at': d.first_login_at,
            'last_login_at': d.last_login_at,
            'last_approx_location': d.last_approx_location or 'Undisclosed / Proxy',
        }
        for d in devices_qs
    ]
    user_sessions_detailed = []
    now_dt = timezone.now()
    for us in UserSession.objects.select_related('device').filter(user=target).order_by('-last_active_at')[:40]:
        end_ref = us.logout_at or us.last_active_at or now_dt
        user_sessions_detailed.append({
            'id': us.id,
            'device_id': us.device.device_id if us.device else '',
            'auth_method': us.auth_method,
            'status': us.status,
            'device_category': us.device_category,
            'device_brand': us.device_brand,
            'device_model': us.device_model,
            'os_name': us.os_name,
            'os_version': us.os_version,
            'browser_name': us.browser_name,
            'browser_version': us.browser_version,
            'screen_resolution': us.screen_resolution,
            'browser_language': us.browser_language,
            'timezone': us.timezone,
            'approx_location': us.approx_location or 'Undisclosed / Proxy',
            'last_path': us.last_path,
            'is_online': us.status == 'active' and us.last_active_at >= online_cutoff,
            'duration_seconds': max(0, int((end_ref - us.login_at).total_seconds())),
            'login_at': us.login_at,
            'last_active_at': us.last_active_at,
            'logout_at': us.logout_at,
        })
    device_login_history = [
        {
            'id': lh.id,
            'auth_method': lh.auth_method,
            'outcome': lh.outcome,
            'is_new_device': lh.is_new_device,
            'is_suspicious': lh.is_suspicious,
            'suspicious_reason': lh.suspicious_reason,
            'device_category': lh.device_category,
            'device_brand': lh.device_brand,
            'device_model': lh.device_model,
            'os_name': lh.os_name,
            'os_version': lh.os_version,
            'browser_name': lh.browser_name,
            'browser_version': lh.browser_version,
            'screen_resolution': lh.screen_resolution,
            'browser_language': lh.browser_language,
            'timezone': lh.timezone,
            'approx_location': lh.approx_location or 'Undisclosed / Proxy',
            'login_at': lh.login_at,
            'logout_at': lh.logout_at,
        }
        for lh in _date_filters(r, LoginHistory.objects.filter(user=target).order_by('-login_at'), 'login_at')[:80]
    ]

    user_locations = [
        {
            'id': loc.id,
            'login_event_id': loc.login_event_id,
            'session_id': loc.user_session_id,
            'device_id': loc.device_id,
            'auth_method': loc.auth_method,
            'device_category': loc.device_category,
            'browser_name': loc.browser_name,
            'os_name': loc.os_name,
            'consent_status': loc.consent_status,
            'permission_state': loc.permission_state,
            'precision_level': loc.precision_level,
            'latitude': (
                float(loc.precise_latitude)
                if (prof.retain_precise_coordinates and loc.precise_latitude is not None)
                else (float(loc.approx_latitude) if loc.approx_latitude is not None else None)
            ),
            'longitude': (
                float(loc.precise_longitude)
                if (prof.retain_precise_coordinates and loc.precise_longitude is not None)
                else (float(loc.approx_longitude) if loc.approx_longitude is not None else None)
            ),
            'accuracy_meters': loc.accuracy_meters,
            'city': loc.city,
            'district': loc.district,
            'state': loc.state,
            'country': loc.country,
            'country_code': loc.country_code,
            'postal_code': loc.postal_code,
            'display_location': loc.display_location,
            'is_unusual_location': loc.is_unusual_location,
            'unusual_reason': loc.unusual_reason,
            'captured_at': loc.captured_at,
            'created_at': loc.created_at,
        }
        for loc in _date_filters(r, LoginLocation.objects.filter(user=target).order_by('-created_at'))[:60]
    ]

    return Response({
        'user': {
            'id': target.id,
            'email': target.email,
            'name': target.first_name,
            'role': get_user_role(target),
            'is_active': target.is_active,
            'account_status': prof.account_status,
            'suspended_reason': prof.suspended_reason,
            'analytics_consent': prof.analytics_consent,
            'search_analytics_consent': prof.search_analytics_consent,
            'shared_support_access': prof.shared_support_access,
            'location_consent_status': prof.location_consent_status,
            'retain_precise_coordinates': prof.retain_precise_coordinates,
            'daily_ai_request_limit': prof.daily_ai_request_limit,
            'daily_token_limit': prof.daily_token_limit,
            'auth_provider': prof.auth_provider,
            'date_joined': target.date_joined,
            'last_login': target.last_login,
            'last_activity_at': prof.last_activity_at,
            'is_online': target.id in online_ids,
            'passkey_count': PasskeyCredential.objects.filter(user=target, is_active=True).count(),
            'face_enrolled': FaceTemplate.objects.filter(user=target, is_active=True, consent_given=True).exists(),
            'has_face_photo': FaceTemplate.objects.filter(user=target, is_active=True, consent_given=True, encrypted_photo__isnull=False).exists(),
            'face_photo_url': (
                f'/api/v1/admin/users/{target.id}/face-photo/'
                if FaceTemplate.objects.filter(user=target, is_active=True, consent_given=True, encrypted_photo__isnull=False).exists()
                else None
            ),
            'conversations_count': Conversation.objects.filter(user=target).count(),
            'messages_count': Message.objects.filter(conversation__user=target).count(),
            'agent_runs_count': AgentExecution.objects.filter(user=target).count(),
            'ai_requests_count': api_agg.get('reqs') or 0,
            'ai_errors_count': api_agg.get('errs') or 0,
            'tokens_consumed': int(api_agg.get('p') or 0) + int(api_agg.get('c') or 0),
            'avg_ai_latency_ms': round(float(api_agg.get('avg_ms') or 0), 1),
        },
        'shared_conversations': shared_chats,
        'conversation_history': conversation_history,
        'sessions': sessions,
        'devices': user_devices,
        'user_sessions': user_sessions_detailed,
        'device_login_history': device_login_history,
        'login_locations': user_locations,
        'uploads': {'chat_attachments': chat_files, 'knowledge_documents': kb_files, 'file_events': [_ser_ev(e) for e in file_events]},
        'search_history': search_items,
        'ai_activity': {'recent': ai_recent, 'models': ai_models_used},
        'navigation_history': [_ser_ev(e) for e in nav_qs],
        'login_history': [_ser_ev(e) for e in login_qs],
        'security_logs': [_ser_ev(e) for e in sec_qs],
        'usage_analytics': {'timeseries': user_timeseries, 'features': feature_breakdown},
        'timeline': [_ser_ev(e) for e in timeline_items],
        'timeline_pagination': tl_pag,
    })


@extend_schema(operation_id='admin_user_face_photo', responses=OpenApiTypes.BINARY)
@api_view(['GET'])
@permission_classes([IsVerifiedAdmin])
def admin_user_face_photo(r, user_id: int):
    target = User.objects.filter(pk=user_id).first()
    if not target:
        return Response({'error': 'User not found.'}, status=404)
    tpl = FaceTemplate.objects.filter(user=target, is_active=True, consent_given=True).first()
    if not tpl or not tpl.encrypted_photo:
        return Response({'error': 'No enrolled face photo stored for this user.'}, status=404)
    try:
        from services.face_engine.face import decrypt_face_photo
        raw = decrypt_face_photo(bytes(tpl.encrypted_photo))
    except Exception:
        return Response({'error': 'Failed to decrypt enrolled face photo.'}, status=500)
    append_admin_audit(
        request=r,
        actor=r.user,
        action='admin.view_face_photo',
        target_user_id=target.id,
        target_label=target.email,
        metadata={'template_id': tpl.id},
    )
    resp = HttpResponse(raw, content_type=tpl.photo_mime_type or 'image/jpeg')
    resp['Cache-Control'] = 'no-store'
    resp['X-Content-Type-Options'] = 'nosniff'
    return resp


@extend_schema(operation_id='admin_user_shared_chat_detail', responses=OpenApiTypes.OBJECT)
@api_view(['GET'])
@permission_classes([IsVerifiedAdmin])
def admin_user_shared_conversation(r, user_id: int, conv_id: int):
    target = User.objects.select_related('profile').filter(pk=user_id).first()
    if not target:
        return Response({'error': 'User not found.'}, status=404)
    prof = getattr(target, 'profile', None)
    conv = Conversation.objects.filter(pk=conv_id, user=target).first()
    if not conv:
        return Response({'error': 'Conversation not found.'}, status=404)
    if not (prof and prof.shared_support_access and conv.shared_with_admin):
        return Response({'error': 'Private conversation: user has not authorized support sharing for this chat.'}, status=403)

    append_admin_audit(
        request=r,
        actor=r.user,
        action='admin.view_shared_conversation',
        target_user_id=target.id,
        target_label=f'{target.email} · conv #{conv.id}',
    )
    msgs = list(conv.messages.order_by('id').values('id', 'role', 'content', 'model', 'created'))
    return Response({
        'conversation': {'id': conv.id, 'title': conv.title, 'created': conv.created},
        'messages': msgs,
    })


# --- Live Activity Feed, Security Logs, AI Analytics, Files, Sessions ---


@extend_schema(responses=OpenApiTypes.OBJECT)
@api_view(['GET'])
@permission_classes([IsVerifiedAdmin])
def admin_activity_feed(r):
    qs = UserActivityEvent.objects.select_related('user').order_by('-created_at', '-id')
    since_id = r.query_params.get('since_id', '').strip()
    if since_id.isdigit():
        qs = qs.filter(id__gt=int(since_id))
    user_id = r.query_params.get('user_id', '').strip()
    if user_id.isdigit():
        qs = qs.filter(user_id=int(user_id))
    cat = r.query_params.get('category', '').strip()
    if cat:
        qs = qs.filter(category=cat)
    status_f = r.query_params.get('status', '').strip()
    if status_f:
        qs = qs.filter(status=status_f)
    q = r.query_params.get('q', '').strip()
    if q:
        qs = qs.filter(Q(user_email_snapshot__icontains=q) | Q(action__icontains=q) | Q(path__icontains=q) | Q(feature__icontains=q))
    qs = _date_filters(r, qs)

    items, pagination = _paginate(r, qs, default_size=30, max_size=100)
    online_cutoff = timezone.now() - timedelta(minutes=ONLINE_WINDOW_MINUTES)
    active_sessions = [
        {
            'user_id': sm.user_id,
            'user_email': sm.user.email,
            'user_name': sm.user.first_name,
            'last_path': sm.last_path or '/app/chat',
            'browser': sm.browser,
            'os': sm.os,
            'device_type': sm.device_type,
            'approx_location': sm.approx_location,
            'duration_seconds': max(0, int((sm.last_seen_at - sm.created_at).total_seconds())),
            'last_seen_at': sm.last_seen_at,
        }
        for sm in UserSessionMeta.objects.select_related('user').filter(
            last_seen_at__gte=online_cutoff,
            is_revoked=False,
        ).order_by('-last_seen_at')[:25]
    ]
    return Response({
        'active_users': active_sessions,
        'results': [
            {
                'id': e.id,
                'user_id': e.user_id,
                'user_email': e.user_email_snapshot or (e.user.email if e.user else 'anonymous'),
                'category': e.category,
                'action': e.action,
                'path': e.path,
                'feature': e.feature,
                'status': e.status,
                'status_code': e.status_code,
                'duration_ms': e.duration_ms,
                'browser': e.browser,
                'os': e.os,
                'device_type': e.device_type,
                'approx_location': e.approx_location,
                'ip_hash': e.ip_hash,
                'metadata': e.metadata,
                'created_at': e.created_at,
            }
            for e in items
        ],
        'pagination': pagination,
        'latest_id': items[0].id if items else (int(since_id) if since_id.isdigit() else 0),
    })


@extend_schema(responses=OpenApiTypes.OBJECT)
@api_view(['GET'])
@permission_classes([IsVerifiedAdmin])
def admin_security_logs(r):
    qs = UserActivityEvent.objects.filter(category__in=['auth', 'security']).order_by('-created_at', '-id')
    action_f = r.query_params.get('action', '').strip()
    if action_f:
        qs = qs.filter(action__icontains=action_f)
    qs = _date_filters(r, qs)
    items, pagination = _paginate(r, qs, default_size=25)

    last_24h = timezone.now() - timedelta(hours=24)
    suspicious_ips = list(
        UserActivityEvent.objects.filter(
            created_at__gte=last_24h,
            status__in=['warning', 'error'],
            category__in=['auth', 'security'],
        )
        .exclude(ip_hash='')
        .values('ip_hash')
        .annotate(failures=Count('id'), last_seen=Max('created_at'))
        .filter(failures__gte=2)
        .order_by('-failures')[:15]
    )

    face_summary = {
        'enrolled': FaceTemplate.objects.filter(is_active=True, consent_given=True).count(),
        'login_success_24h': UserActivityEvent.objects.filter(created_at__gte=last_24h, action='auth.face_login').count(),
        'login_failed_24h': UserActivityEvent.objects.filter(created_at__gte=last_24h, action='auth.face_login_failed').count(),
        'spoof_blocked_24h': UserActivityEvent.objects.filter(created_at__gte=last_24h, action='security.face_spoof_blocked').count(),
        'stepup_challenges_24h': UserActivityEvent.objects.filter(created_at__gte=last_24h, action='auth.face_stepup_required').count(),
        'passkeys_active': PasskeyCredential.objects.filter(is_active=True).count(),
    }

    perf_events = UserActivityEvent.objects.filter(
        action__in=['auth.face_login', 'auth.face_login_failed'],
        created_at__gte=timezone.now() - timedelta(days=7),
    ).order_by('-id')[:100]
    perf_rows = [
        (ev.metadata or {}).get('perf')
        for ev in perf_events
        if isinstance((ev.metadata or {}).get('perf'), dict)
    ]
    def _avg_metric(key):
        vals = [float(p[key]) for p in perf_rows if p.get(key) is not None and float(p[key]) > 0]
        return round(sum(vals) / len(vals), 1) if vals else 0.0

    cache_checks = [p.get('cache_hit') for p in perf_rows if 'cache_hit' in p]
    face_perf = {
        'sample_count': len(perf_rows),
        'avg_camera_init_ms': _avg_metric('camera_init_ms'),
        'avg_face_detect_ms': _avg_metric('face_detect_ms'),
        'avg_frame_prep_ms': _avg_metric('frame_prep_ms'),
        'avg_preprocess_ms': _avg_metric('preprocess_ms'),
        'avg_inference_ms': _avg_metric('inference_ms'),
        'avg_db_query_ms': _avg_metric('db_query_ms'),
        'avg_total_server_ms': _avg_metric('total_server_ms'),
        'cache_hit_rate_pct': round((sum(1 for x in cache_checks if x) / len(cache_checks)) * 100.0, 1) if cache_checks else 0.0,
    }

    em_qs = _date_filters(r, EmailDeliveryLog.objects.all())
    quota = get_free_quota_usage()
    email_summary = {
        'total_sent': em_qs.filter(provider='resend', credits_used__gt=0).count(),
        'delivered_count': em_qs.filter(delivery_status='delivered').count(),
        'bounced_failed_count': em_qs.filter(delivery_status__in=('bounced', 'failed', 'error', 'quota_blocked')).count(),
        'verified_count': em_qs.filter(verification_outcome='verified').count(),
        'failed_attempts': em_qs.filter(verification_outcome='failed_attempt').count(),
        'brute_force_locks': em_qs.filter(verification_outcome='locked').count(),
        'expired_count': em_qs.filter(verification_outcome='expired').count(),
        'daily_used': quota['daily_used'],
        'daily_limit': quota['daily_limit'],
        'monthly_used': quota['monthly_used'],
        'monthly_limit': quota['monthly_limit'],
        'runtime_mode': email_delivery_mode(),
        'from_email': resend_from_email(),
        'resend_configured': resend_configured(),
        'webhook_configured': bool(os.getenv('RESEND_WEBHOOK_SECRET', '').strip()),
    }
    email_logs = [
        {
            'id': rec.id,
            'recipient_email': rec.recipient_email,
            'category': rec.category,
            'provider': rec.provider,
            'mode': rec.mode,
            'delivery_status': rec.delivery_status,
            'verification_outcome': rec.verification_outcome,
            'attempts_count': rec.attempts_count,
            'credits_used': rec.credits_used,
            'webhook_event': rec.webhook_event,
            'error_detail': rec.error_detail,
            'created_at': rec.created_at,
            'delivered_at': rec.delivered_at,
            'verified_at': rec.verified_at,
        }
        for rec in em_qs.order_by('-created_at', '-id')[:30]
    ]

    return Response({
        'face_summary': face_summary,
        'face_performance': face_perf,
        'email_summary': email_summary,
        'email_logs': email_logs,
        'suspicious_sources': suspicious_ips,
        'results': [
            {
                'id': e.id,
                'user_email': e.user_email_snapshot or 'anonymous',
                'category': e.category,
                'action': e.action,
                'status': e.status,
                'status_code': e.status_code,
                'browser': e.browser,
                'os': e.os,
                'device_type': e.device_type,
                'approx_location': e.approx_location,
                'ip_hash': e.ip_hash,
                'metadata': e.metadata,
                'created_at': e.created_at,
            }
            for e in items
        ],
        'pagination': pagination,
    })


@extend_schema(responses=OpenApiTypes.OBJECT)
@api_view(['GET'])
@permission_classes([IsVerifiedAdmin])
def admin_ai_analytics(r):
    try:
        days = max(1, min(90, int(r.query_params.get('days', 14))))
    except (TypeError, ValueError):
        days = 14
    since = timezone.now() - timedelta(days=days)
    qs = _date_filters(r, APIUsageRecord.objects.filter(created_at__gte=since))

    by_provider = list(
        qs.values('provider').annotate(
            calls=Count('id'),
            errors=Count('id', filter=Q(success=False)),
            avg_ms=Avg('duration_ms'),
            prompt_tokens=Sum('prompt_tokens'),
            completion_tokens=Sum('completion_tokens'),
        ).order_by('-calls')
    )
    by_model = list(
        qs.exclude(model_id='').values('provider', 'model_id').annotate(
            calls=Count('id'),
            errors=Count('id', filter=Q(success=False)),
            avg_ms=Avg('duration_ms'),
            tokens=Sum('prompt_tokens') + Sum('completion_tokens'),
        ).order_by('-calls')[:15]
    )
    by_endpoint = list(
        qs.values('endpoint').annotate(
            calls=Count('id'),
            errors=Count('id', filter=Q(success=False)),
        ).order_by('-calls')
    )
    recent_errors = list(
        qs.filter(success=False).select_related('user').order_by('-created_at')[:30].values(
            'id', 'user__email', 'provider', 'model_id', 'endpoint', 'status_code', 'error_message', 'duration_ms', 'created_at'
        )
    )
    detected_rows = list(
        qs.exclude(detected_language='').values('detected_language').annotate(calls=Count('id')).order_by('-calls')[:20]
    )
    target_rows = list(
        qs.exclude(target_language='').values('target_language').annotate(
            calls=Count('id'),
            errors=Count('id', filter=Q(success=False)),
            avg_ms=Avg('duration_ms'),
        ).order_by('-calls')[:20]
    )
    lang_model_perf = list(
        qs.exclude(target_language='').values('target_language', 'provider', 'model_id').annotate(
            calls=Count('id'),
            errors=Count('id', filter=Q(success=False)),
            avg_ms=Avg('duration_ms'),
        ).order_by('-calls')[:25]
    )
    for row in detected_rows:
        info = get_language_info(row['detected_language'])
        row['name'] = info['name']
    for row in target_rows:
        info = get_language_info(row['target_language'])
        row['name'] = info['name']
    for row in lang_model_perf:
        info = get_language_info(row['target_language'])
        row['language_name'] = info['name']

    multilingual_summary = {
        'total_tracked': qs.exclude(target_language='').count(),
        'translation_requests': qs.filter(is_translation=True).count(),
        'non_english_requests': qs.exclude(target_language__in=['', 'en', 'auto']).count(),
        'detected_languages': detected_rows,
        'target_languages': target_rows,
        'model_performance': lang_model_perf,
    }

    wqs = _date_filters(r, WebSearchLog.objects.filter(created_at__gte=since))
    w_tot = wqs.count()
    w_ok = wqs.filter(success=True).count()
    w_cache = wqs.filter(cache_hit=True).count()
    w_avg = wqs.aggregate(avg_ms=Avg('duration_ms')).get('avg_ms') or 0
    w_rejected = wqs.aggregate(tot_rej=Sum('rejected_count')).get('tot_rej') or 0
    news_qs = wqs.filter(intent='news_politics')
    news_by_category = list(
        news_qs.exclude(news_category='').values('news_category').annotate(
            searches=Count('id'),
            rejected=Sum('rejected_count'),
        ).order_by('-searches')[:12]
    )
    ws_by_provider = list(
        wqs.values('provider_used').annotate(
            searches=Count('id'),
            errors=Count('id', filter=Q(success=False)),
            avg_ms=Avg('duration_ms'),
        ).order_by('-searches')[:15]
    )
    ws_by_model = list(
        wqs.exclude(model_id='').values('model_id').annotate(
            searches=Count('id'),
            errors=Count('id', filter=Q(success=False)),
            avg_sources=Avg('source_count'),
        ).order_by('-searches')[:15]
    )
    ws_by_intent = list(wqs.values('intent').annotate(searches=Count('id')).order_by('-searches')[:12])
    ws_recent_errors = list(
        wqs.filter(success=False).select_related('user').order_by('-created_at')[:20].values(
            'id', 'user__email', 'intent', 'provider_used', 'model_id', 'error_message', 'duration_ms', 'created_at'
        )
    )
    scfg = get_search_config()
    today_start = timezone.now().replace(hour=0, minute=0, second=0, microsecond=0)
    today_google_calls = WebSearchLog.objects.filter(created_at__gte=today_start, provider_used__icontains='google_grounding').count()
    today_tavily_calls = WebSearchLog.objects.filter(created_at__gte=today_start, provider_used__icontains='tavily').count()
    mem_cache_stats = get_cache_stats()

    img_qs = wqs.filter(intent__in=('image_search', 'similar_image'))
    img_tot = img_qs.count()
    img_ok = img_qs.filter(success=True).count()
    img_similar = img_qs.filter(intent='similar_image').count()
    img_cache = img_qs.filter(cache_hit=True).count()
    img_avg_ms = img_qs.aggregate(avg_ms=Avg('duration_ms')).get('avg_ms') or 0
    img_by_provider = list(
        img_qs.values('provider_used').annotate(
            searches=Count('id'),
            errors=Count('id', filter=Q(success=False)),
        ).order_by('-searches')[:10]
    )
    img_recent_errors = list(
        img_qs.filter(success=False).order_by('-created_at')[:15].values(
            'id', 'intent', 'provider_used', 'model_id', 'error_message', 'duration_ms', 'created_at'
        )
    )
    image_search_analytics = {
        'total_image_searches': img_tot,
        'similar_image_searches': img_similar,
        'successful_searches': img_ok,
        'failed_searches': max(0, img_tot - img_ok),
        'cache_hits': img_cache,
        'avg_duration_ms': round(float(img_avg_ms), 1),
        'by_provider': img_by_provider,
        'recent_errors': img_recent_errors,
    }

    recent_diagnostics = [
        {
            'id': row['id'],
            'intent': row['intent'],
            'search_mode': row['search_mode'],
            'provider_used': row['provider_used'],
            'model_id': row['model_id'],
            'source_count': row['source_count'],
            'rejected_count': row['rejected_count'],
            'cache_hit': row['cache_hit'],
            'duration_ms': row['duration_ms'],
            'success': row['success'],
            'error_message': row['error_message'],
            'diagnostics_detail': row['diagnostics_detail'] or {},
            'created_at': row['created_at'],
        }
        for row in wqs.order_by('-created_at')[:15].values(
            'id', 'intent', 'search_mode', 'provider_used', 'model_id',
            'source_count', 'rejected_count', 'cache_hit', 'duration_ms',
            'success', 'error_message', 'diagnostics_detail', 'created_at',
        )
    ]

    web_search_analytics = {
        'total_searches': w_tot,
        'successful_searches': w_ok,
        'failed_searches': max(0, w_tot - w_ok),
        'cache_hits': w_cache,
        'db_cache_hit_rate_pct': round((w_cache / w_tot) * 100.0, 1) if w_tot else 0.0,
        'mem_cache_stats': mem_cache_stats,
        'avg_duration_ms': round(float(w_avg), 1),
        'rejected_outdated_total': int(w_rejected),
        'news_searches': news_qs.count(),
        'by_news_category': news_by_category,
        'by_provider': ws_by_provider,
        'by_model': ws_by_model,
        'by_intent': ws_by_intent,
        'recent_errors': ws_recent_errors,
        'recent_diagnostics': recent_diagnostics,
        'image_search_analytics': image_search_analytics,
        'circuit_breakers': get_circuit_snapshots(),
        'quotas': {
            'google_grounding_today': today_google_calls,
            'google_grounding_daily_limit': scfg['daily_google_grounding_free_limit'],
            'tavily_today': today_tavily_calls,
            'tavily_daily_limit': scfg['daily_tavily_free_limit'],
        },
        'config': {
            'enable_web_search': scfg['enable_web_search'],
            'default_search_mode': scfg['default_search_mode'],
            'enable_google_grounding': scfg['enable_google_grounding'],
            'enable_ddgs': scfg['enable_ddgs'],
            'tavily_configured': scfg['tavily_configured'],
            'enable_paid_apis': scfg['enable_paid_apis'],
        },
    }

    assistant_aggregates = {}
    try:
        from apps.assistant.models import (
            ConsentPreference,
            DailyActivity,
            JournalEntry,
            Reminder,
            ReminderDelivery,
            RoutineTask,
            UserGoal,
            UserHabit,
            UserMemory,
        )
        assistant_aggregates = {
            'total_memories': UserMemory.objects.filter(is_active=True).count(),
            'memory_enabled_users': ConsentPreference.objects.filter(memory_enabled=True).count(),
            'sensitive_consent_users': ConsentPreference.objects.filter(sensitive_memory_consent=True).count(),
            'total_goals': UserGoal.objects.count(),
            'total_habits': UserHabit.objects.count(),
            'total_tasks': RoutineTask.objects.count(),
            'completed_tasks': RoutineTask.objects.filter(status='completed').count(),
            'total_activities_logged': DailyActivity.objects.count(),
            'total_journal_entries': JournalEntry.objects.count(),
            'scheduled_reminders': Reminder.objects.filter(status__in=('scheduled', 'snoozed')).count(),
            'reminder_deliveries': ReminderDelivery.objects.filter(status='delivered').count(),
            'reminder_failures': ReminderDelivery.objects.filter(status='failed').count(),
            'cron_configured': bool(os.getenv('CRON_SECRET', '').strip()),
        }
    except Exception:
        pass

    memory_health = {}
    try:
        from services.assistant_intelligence import get_memory_health_metrics
        memory_health = get_memory_health_metrics()
    except Exception:
        pass

    return Response({
        'by_provider': by_provider,
        'by_model': by_model,
        'by_endpoint': by_endpoint,
        'recent_errors': recent_errors,
        'multilingual_analytics': multilingual_summary,
        'web_search_analytics': web_search_analytics,
        'assistant_aggregates': assistant_aggregates,
        'memory_health': memory_health,
    })


@extend_schema(responses=OpenApiTypes.OBJECT)
@api_view(['GET'])
@permission_classes([IsVerifiedAdmin])
def admin_memory_health(r):
    from services.assistant_intelligence import get_memory_health_metrics
    return Response(get_memory_health_metrics())


@extend_schema(responses=OpenApiTypes.OBJECT)
@api_view(['GET'])
@permission_classes([IsVerifiedAdmin])
def admin_api_health(r):
    from services.ai_providers.providers import get_admin_api_health_overview
    try:
        days = max(1, min(90, int(r.query_params.get('days', 14))))
    except (TypeError, ValueError):
        days = 14
    return Response(get_admin_api_health_overview(days=days))


@extend_schema(request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@api_view(['POST'])
@permission_classes([IsVerifiedAdmin])
def admin_api_health_test(r):
    from services.ai_providers.providers import get_admin_api_health_overview, test_provider_or_model
    scope = str(r.data.get('scope', 'all')).strip().lower()
    if scope not in ('all', 'provider', 'model'):
        return Response({'error': 'Invalid scope. Use all, provider, or model.'}, status=400)
    provider = str(r.data.get('provider', '')).strip().lower() or None
    model_id = str(r.data.get('model_id', '')).strip() or None
    result = test_provider_or_model(scope=scope, provider=provider, model_id=model_id, user=r.user)
    append_admin_audit(
        request=r,
        actor=r.user,
        action='admin.api_health_test',
        target_label=f'{scope}:{provider or "all"}{":" + model_id if model_id else ""}',
        metadata={
            'scope': scope,
            'provider': provider,
            'model_id': model_id,
            'tested_count': len(result.get('tested') or []),
            'passed_count': sum(1 for x in (result.get('tested') or []) if x.get('ok')),
        },
    )
    overview = get_admin_api_health_overview(days=14)
    return Response({'probe_results': result, 'health': overview})


@extend_schema(responses=OpenApiTypes.OBJECT)
@api_view(['GET'])
@permission_classes([IsVerifiedAdmin])
def admin_files_analytics(r):
    att_qs = _date_filters(r, ConversationAttachment.objects.select_related('user').order_by('-created_at'))
    kb_qs = _date_filters(r, KnowledgeDocument.objects.select_related('user').order_by('-created_at'))
    q = r.query_params.get('q', '').strip()
    if q:
        att_qs = att_qs.filter(Q(filename__icontains=q) | Q(user__email__icontains=q) | Q(ext__icontains=q))
        kb_qs = kb_qs.filter(Q(filename__icontains=q) | Q(user__email__icontains=q) | Q(file_type__icontains=q))

    att_items, att_pag = _paginate(r, att_qs, default_size=20)
    by_type = list(
        ConversationAttachment.objects.values('kind', 'ext').annotate(
            count=Count('id'),
            total_bytes=Sum('file_size'),
        ).order_by('-count')[:15]
    )
    downloads_count = UserActivityEvent.objects.filter(action__in=['attachment.preview', 'conversations.export', 'file.download']).count()

    return Response({
        'summary': {
            'chat_attachments': ConversationAttachment.objects.count(),
            'knowledge_documents': KnowledgeDocument.objects.count(),
            'scanned_ocr_files': ConversationAttachment.objects.filter(is_scanned=True).count(),
            'total_bytes': int(ConversationAttachment.objects.aggregate(s=Sum('file_size')).get('s') or 0)
            + int(KnowledgeDocument.objects.aggregate(s=Sum('file_size')).get('s') or 0),
            'downloads_and_exports': downloads_count,
        },
        'by_type': by_type,
        'chat_files': [
            {
                'id': a.id,
                'user_email': a.user.email,
                'filename': a.filename,
                'ext': a.ext,
                'mime_type': a.mime_type,
                'file_size': a.file_size,
                'kind': a.kind,
                'page_count': a.page_count,
                'is_scanned': a.is_scanned,
                'status': a.status,
                'created_at': a.created_at,
            }
            for a in att_items
        ],
        'knowledge_files': list(
            kb_qs[:20].values('id', 'user__email', 'filename', 'file_type', 'file_size', 'chunk_count', 'status', 'created_at')
        ),
        'pagination': att_pag,
    })


@extend_schema(responses=OpenApiTypes.OBJECT)
@api_view(['GET'])
@permission_classes([IsVerifiedAdmin])
def admin_sessions_list(r):
    now = timezone.now()
    online_cutoff = now - timedelta(minutes=ONLINE_WINDOW_MINUTES)
    active_keys = set(Session.objects.filter(expire_date__gt=now).values_list('session_key', flat=True))
    qs = UserSessionMeta.objects.select_related('user').filter(
        session_key__in=active_keys,
        is_revoked=False,
    ).order_by('-last_seen_at')

    items, pagination = _paginate(r, qs, default_size=25)
    current_sk = r.session.session_key
    return Response({
        'results': [
            {
                'id': m.id,
                'user_id': m.user_id,
                'user_email': m.user.email,
                'user_name': m.user.first_name,
                'browser': m.browser or 'Unknown',
                'os': m.os or 'Unknown',
                'device_type': m.device_type or 'Desktop',
                'approx_location': m.approx_location or 'Undisclosed',
                'last_path': m.last_path,
                'is_current': m.session_key == current_sk,
                'is_online': m.last_seen_at >= online_cutoff,
                'duration_seconds': max(0, int((m.last_seen_at - m.created_at).total_seconds())),
                'created_at': m.created_at,
                'last_seen_at': m.last_seen_at,
            }
            for m in items
        ],
        'pagination': pagination,
    })


@extend_schema(request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@api_view(['POST'])
@permission_classes([IsFullAdmin])
def admin_session_revoke(r, meta_id: int):
    m = UserSessionMeta.objects.select_related('user').filter(pk=meta_id).first()
    if not m:
        return Response({'error': 'Session not found.'}, status=404)
    if m.session_key == r.session.session_key:
        return Response({'error': 'Cannot revoke your own active administrator session from here; use Logout instead.'}, status=400)
    m.is_revoked = True
    m.save(update_fields=['is_revoked'])
    mark_session_ended(m.session_key, status='revoked')
    Session.objects.filter(session_key=m.session_key).delete()
    append_admin_audit(
        request=r,
        actor=r.user,
        action='admin.session_revoked',
        target_user_id=m.user_id,
        target_label=m.user.email,
        metadata={'session_meta_id': m.id},
    )
    return Response({'revoked': True, 'message': f'Session terminated for {m.user.email}.'})


@extend_schema(responses=OpenApiTypes.OBJECT)
@api_view(['GET'])
@permission_classes([IsVerifiedAdmin])
def admin_devices_activity(r):
    now = timezone.now()
    online_cutoff = now - timedelta(minutes=ONLINE_WINDOW_MINUTES)
    active_keys = set(Session.objects.filter(expire_date__gt=now).values_list('session_key', flat=True))
    # Synchronize expired UserSession rows so session_status filters stay accurate
    UserSession.objects.filter(status='active').exclude(session_key__in=active_keys).update(status='expired', logout_at=now)

    q = r.query_params.get('q', '').strip()
    user_id_f = r.query_params.get('user_id', '').strip()
    dev_type_f = r.query_params.get('device_type', '').strip()
    os_f = r.query_params.get('os', '').strip()
    browser_f = r.query_params.get('browser', '').strip()
    auth_f = r.query_params.get('auth_method', '').strip()
    status_f = r.query_params.get('session_status', '').strip()
    outcome_f = r.query_params.get('outcome', '').strip()
    tab = r.query_params.get('tab', 'logins').strip().lower()

    # KPI summary (real database counts)
    since_7d = now - timedelta(days=7)
    mobile_users = UserDevice.objects.filter(device_category__iexact='Mobile').values('user_id').distinct().count()
    desktop_users = UserDevice.objects.filter(device_category__iexact='Desktop').values('user_id').distinct().count()
    tablet_users = UserDevice.objects.filter(device_category__iexact='Tablet').values('user_id').distinct().count()
    active_sessions_cnt = UserSession.objects.filter(status='active').count()
    new_devices_7d = LoginHistory.objects.filter(is_new_device=True, login_at__gte=since_7d).count()
    suspicious_7d = LoginHistory.objects.filter(is_suspicious=True, login_at__gte=since_7d).count()

    kpis = {
        'mobile_users': mobile_users,
        'desktop_users': desktop_users,
        'tablet_users': tablet_users,
        'active_sessions': active_sessions_cnt,
        'new_devices': new_devices_7d,
        'suspicious_logins': suspicious_7d,
        'total_devices': UserDevice.objects.count(),
    }

    if tab == 'devices':
        qs = UserDevice.objects.select_related('user').order_by('-last_login_at', '-id')
        if q:
            qs = qs.filter(
                Q(user__email__icontains=q)
                | Q(user__first_name__icontains=q)
                | Q(device_brand__icontains=q)
                | Q(device_model__icontains=q)
                | Q(last_approx_location__icontains=q)
            )
        if user_id_f.isdigit():
            qs = qs.filter(user_id=int(user_id_f))
        if dev_type_f:
            qs = qs.filter(device_category__iexact=dev_type_f)
        if os_f:
            qs = qs.filter(os_name__icontains=os_f)
        if browser_f:
            qs = qs.filter(browser_name__icontains=browser_f)
        qs = _date_filters(r, qs, 'last_login_at')
        items, pagination = _paginate(r, qs, default_size=25)
        dev_ids = [d.id for d in items]
        active_by_dev = {}
        for row in UserSession.objects.filter(device_id__in=dev_ids, status='active').values('device_id'):
            active_by_dev[row['device_id']] = active_by_dev.get(row['device_id'], 0) + 1
        results = [
            {
                'id': d.id,
                'user_id': d.user_id,
                'user_email': d.user.email,
                'user_name': d.user.first_name,
                'device_id': d.device_id,
                'device_category': d.device_category,
                'device_brand': d.device_brand,
                'device_model': d.device_model,
                'os_name': d.os_name,
                'os_version': d.os_version,
                'browser_name': d.browser_name,
                'browser_version': d.browser_version,
                'screen_resolution': d.screen_resolution,
                'browser_language': d.browser_language,
                'timezone': d.timezone,
                'metadata_verified': d.metadata_verified,
                'login_count': d.login_count,
                'active_sessions': active_by_dev.get(d.id, 0),
                'approx_location': d.last_approx_location or 'Undisclosed / Proxy',
                'first_login_at': d.first_login_at,
                'last_login_at': d.last_login_at,
            }
            for d in items
        ]
    elif tab == 'sessions':
        qs = UserSession.objects.select_related('user', 'device').order_by('-last_active_at', '-id')
        if q:
            qs = qs.filter(
                Q(user__email__icontains=q)
                | Q(user__first_name__icontains=q)
                | Q(device_brand__icontains=q)
                | Q(device_model__icontains=q)
                | Q(approx_location__icontains=q)
            )
        if user_id_f.isdigit():
            qs = qs.filter(user_id=int(user_id_f))
        if dev_type_f:
            qs = qs.filter(device_category__iexact=dev_type_f)
        if os_f:
            qs = qs.filter(os_name__icontains=os_f)
        if browser_f:
            qs = qs.filter(browser_name__icontains=browser_f)
        if auth_f:
            qs = qs.filter(auth_method__iexact=auth_f)
        if status_f:
            qs = qs.filter(status__iexact=status_f)
        qs = _date_filters(r, qs, 'login_at')
        items, pagination = _paginate(r, qs, default_size=25)
        current_sk = r.session.session_key
        results = []
        for s in items:
            end_ref = s.logout_at or s.last_active_at or now
            results.append({
                'id': s.id,
                'user_id': s.user_id,
                'user_email': s.user.email,
                'user_name': s.user.first_name,
                'device_id': s.device.device_id if s.device else '',
                'auth_method': s.auth_method,
                'status': s.status,
                'is_current': s.session_key == current_sk,
                'is_online': s.status == 'active' and s.last_active_at >= online_cutoff,
                'device_category': s.device_category,
                'device_brand': s.device_brand,
                'device_model': s.device_model,
                'os_name': s.os_name,
                'os_version': s.os_version,
                'browser_name': s.browser_name,
                'browser_version': s.browser_version,
                'screen_resolution': s.screen_resolution,
                'browser_language': s.browser_language,
                'timezone': s.timezone,
                'approx_location': s.approx_location or 'Undisclosed / Proxy',
                'last_path': s.last_path,
                'duration_seconds': max(0, int((end_ref - s.login_at).total_seconds())),
                'login_at': s.login_at,
                'last_active_at': s.last_active_at,
                'logout_at': s.logout_at,
            })
    else:
        tab = 'logins'
        qs = LoginHistory.objects.select_related('user', 'user_session', 'device').order_by('-login_at', '-id')
        if q:
            qs = qs.filter(
                Q(user_email_snapshot__icontains=q)
                | Q(user_name_snapshot__icontains=q)
                | Q(device_brand__icontains=q)
                | Q(device_model__icontains=q)
                | Q(approx_location__icontains=q)
            )
        if user_id_f.isdigit():
            qs = qs.filter(user_id=int(user_id_f))
        if dev_type_f:
            qs = qs.filter(device_category__iexact=dev_type_f)
        if os_f:
            qs = qs.filter(os_name__icontains=os_f)
        if browser_f:
            qs = qs.filter(browser_name__icontains=browser_f)
        if auth_f:
            qs = qs.filter(auth_method__iexact=auth_f)
        if outcome_f == 'suspicious':
            qs = qs.filter(is_suspicious=True)
        elif outcome_f == 'new_device':
            qs = qs.filter(is_new_device=True)
        elif outcome_f:
            qs = qs.filter(outcome__iexact=outcome_f)
        if status_f:
            qs = qs.filter(user_session__status__iexact=status_f)
        qs = _date_filters(r, qs, 'login_at')
        items, pagination = _paginate(r, qs, default_size=25)
        results = [
            {
                'id': lh.id,
                'user_id': lh.user_id,
                'user_email': lh.user.email if lh.user else (lh.user_email_snapshot or 'Unknown'),
                'user_name': lh.user.first_name if lh.user else (lh.user_name_snapshot or 'Unknown'),
                'device_id': lh.device.device_id if lh.device else (lh.metadata or {}).get('device_id', ''),
                'session_id': lh.user_session_id,
                'session_status': lh.user_session.status if lh.user_session else ('closed' if lh.logout_at else lh.outcome),
                'auth_method': lh.auth_method,
                'outcome': lh.outcome,
                'is_new_device': lh.is_new_device,
                'is_suspicious': lh.is_suspicious,
                'suspicious_reason': lh.suspicious_reason,
                'device_category': lh.device_category,
                'device_brand': lh.device_brand,
                'device_model': lh.device_model,
                'os_name': lh.os_name,
                'os_version': lh.os_version,
                'browser_name': lh.browser_name,
                'browser_version': lh.browser_version,
                'screen_resolution': lh.screen_resolution,
                'browser_language': lh.browser_language,
                'timezone': lh.timezone,
                'approx_location': lh.approx_location or 'Undisclosed / Proxy',
                'login_at': lh.login_at,
                'last_active_at': lh.user_session.last_active_at if lh.user_session else lh.logout_at,
                'logout_at': lh.logout_at or (lh.user_session.logout_at if lh.user_session else None),
            }
            for lh in items
        ]

    filter_options = {
        'os': sorted({x for x in UserDevice.objects.values_list('os_name', flat=True).distinct()[:30] if x}),
        'browsers': sorted({x for x in UserDevice.objects.values_list('browser_name', flat=True).distinct()[:30] if x}),
        'auth_methods': sorted({x for x in LoginHistory.objects.values_list('auth_method', flat=True).distinct()[:20] if x}),
    }

    return Response({
        'tab': tab,
        'kpis': kpis,
        'filter_options': filter_options,
        'results': results,
        'pagination': pagination,
    })


@extend_schema(request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@api_view(['POST'])
@permission_classes([IsFullAdmin])
def admin_user_session_revoke(r, session_id: int):
    us = UserSession.objects.select_related('user').filter(pk=session_id).first()
    if not us:
        return Response({'error': 'Tracked session not found.'}, status=404)
    if us.session_key == r.session.session_key:
        return Response({'error': 'Cannot revoke your own active administrator session; use Logout instead.'}, status=400)
    UserSessionMeta.objects.filter(session_key=us.session_key).update(is_revoked=True)
    mark_session_ended(us.session_key, status='revoked')
    Session.objects.filter(session_key=us.session_key).delete()
    append_admin_audit(
        request=r,
        actor=r.user,
        action='admin.device_session_revoked',
        target_user_id=us.user_id,
        target_label=us.user.email,
        metadata={'user_session_id': us.id, 'device_category': us.device_category},
    )
    return Response({'revoked': True, 'message': f'Session revoked for {us.user.email}.'})


@extend_schema(request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@api_view(['POST'])
@permission_classes([IsFullAdmin])
def admin_user_force_logout(r, user_id: int):
    target = User.objects.filter(pk=user_id).first()
    if not target:
        return Response({'error': 'User not found.'}, status=404)
    if target.pk == r.user.pk:
        return Response({'error': 'Cannot force-logout your own administrator account from here; use Logout.'}, status=400)
    skeys = set(UserSessionMeta.objects.filter(user=target).values_list('session_key', flat=True))
    skeys.update(UserSession.objects.filter(user=target, status='active').values_list('session_key', flat=True))
    UserSessionMeta.objects.filter(user=target).update(is_revoked=True)
    for sk in skeys:
        mark_session_ended(sk, status='revoked')
    if skeys:
        Session.objects.filter(session_key__in=list(skeys)).delete()
    append_admin_audit(
        request=r,
        actor=r.user,
        action='admin.force_logout_user',
        target_user_id=target.id,
        target_label=target.email,
        metadata={'revoked_sessions': len(skeys)},
    )
    return Response({'revoked_sessions': len(skeys), 'message': f'Forced logout across {len(skeys)} session(s) for {target.email}.'})


@extend_schema(responses=OpenApiTypes.OBJECT)
@api_view(['GET'])
@permission_classes([IsVerifiedAdmin])
def admin_login_locations(r):
    """
    Authorized Admin-only Geographic Analytics & Consent-Based Login Locations Console.
    Displays approximate city-level coordinates by default and respects denied/skipped preferences.
    """
    qs = LoginLocation.objects.select_related('user', 'user__profile', 'device', 'user_session').order_by('-created_at', '-id')
    q = r.query_params.get('q', '').strip()
    user_id = r.query_params.get('user_id', '').strip()
    consent_f = r.query_params.get('consent_status', '').strip()
    country_f = r.query_params.get('country', '').strip()
    state_f = r.query_params.get('state', '').strip()
    city_f = r.query_params.get('city', '').strip()
    device_f = r.query_params.get('device_type', '').strip()
    auth_f = r.query_params.get('auth_method', '').strip()

    if q:
        qs = qs.filter(
            Q(user__email__icontains=q)
            | Q(user__first_name__icontains=q)
            | Q(city__icontains=q)
            | Q(state__icontains=q)
            | Q(country__icontains=q)
            | Q(display_location__icontains=q)
        )
    if user_id.isdigit():
        qs = qs.filter(user_id=int(user_id))
    if consent_f:
        qs = qs.filter(consent_status=consent_f)
    if country_f:
        qs = qs.filter(country__iexact=country_f)
    if state_f:
        qs = qs.filter(state__iexact=state_f)
    if city_f:
        qs = qs.filter(city__iexact=city_f)
    if device_f:
        qs = qs.filter(device_category=device_f)
    if auth_f:
        qs = qs.filter(auth_method=auth_f)
    qs = _date_filters(r, qs)

    granted_qs = qs.filter(consent_status='granted')
    tot_all = qs.count()
    tot_granted = granted_qs.count()
    tot_denied = qs.filter(consent_status='denied').count()
    tot_skipped = qs.filter(consent_status='skipped').count()
    tot_unavail = qs.filter(consent_status__in=('unavailable', 'timeout')).count()
    tot_unusual = qs.filter(is_unusual_location=True).count()

    by_country = list(
        granted_qs.exclude(country='').values('country', 'country_code').annotate(logins=Count('id')).order_by('-logins')[:15]
    )
    by_state = list(
        granted_qs.exclude(state='').values('state', 'country').annotate(logins=Count('id')).order_by('-logins')[:15]
    )
    by_city = list(
        granted_qs.exclude(city='').values('city', 'state', 'country').annotate(logins=Count('id')).order_by('-logins')[:15]
    )

    # Approximate city-level Leaflet markers aggregated safely
    marker_map: dict[tuple[float, float], dict] = {}
    for row in granted_qs.exclude(approx_latitude__isnull=True).exclude(approx_longitude__isnull=True)[:400]:
        lat_k = round(float(row.approx_latitude), 2)
        lon_k = round(float(row.approx_longitude), 2)
        key = (lat_k, lon_k)
        entry = marker_map.get(key)
        u_lbl = row.user.first_name or row.user.email
        if not entry:
            marker_map[key] = {
                'latitude': lat_k,
                'longitude': lon_k,
                'city': row.city,
                'state': row.state,
                'country': row.country,
                'display_location': row.display_location or f'{lat_k}, {lon_k}',
                'login_count': 1,
                'unusual_count': 1 if row.is_unusual_location else 0,
                'users': [u_lbl],
                'latest_at': row.created_at,
            }
        else:
            entry['login_count'] += 1
            if row.is_unusual_location:
                entry['unusual_count'] += 1
            if u_lbl not in entry['users'] and len(entry['users']) < 5:
                entry['users'].append(u_lbl)

    map_markers = sorted(marker_map.values(), key=lambda x: x['login_count'], reverse=True)[:80]

    items, pagination = _paginate(r, qs, default_size=25)
    results = []
    for loc in items:
        prof = getattr(loc.user, 'profile', None)
        allow_prec = bool(prof and prof.retain_precise_coordinates and loc.precise_latitude is not None)
        dev_label = 'Not Available'
        if loc.device:
            parts = [p for p in (loc.device.device_brand, loc.device.device_model) if p and p != 'Not Available']
            dev_label = ' '.join(parts) if parts else f'{loc.os_name} {loc.device_category}'
        results.append({
            'id': loc.id,
            'user_id': loc.user_id,
            'user_email': loc.user.email,
            'user_name': loc.user.first_name,
            'login_event_id': loc.login_event_id,
            'session_id': loc.user_session_id,
            'device_id': loc.device_id,
            'device_label': dev_label,
            'device_category': loc.device_category,
            'browser_name': loc.browser_name,
            'os_name': loc.os_name,
            'auth_method': loc.auth_method,
            'consent_status': loc.consent_status,
            'permission_state': loc.permission_state,
            'precision_level': loc.precision_level,
            'latitude': float(loc.precise_latitude) if allow_prec else (float(loc.approx_latitude) if loc.approx_latitude is not None else None),
            'longitude': float(loc.precise_longitude) if allow_prec else (float(loc.approx_longitude) if loc.approx_longitude is not None else None),
            'accuracy_meters': loc.accuracy_meters,
            'city': loc.city,
            'district': loc.district,
            'state': loc.state,
            'country': loc.country,
            'country_code': loc.country_code,
            'postal_code': loc.postal_code,
            'display_location': loc.display_location,
            'geocode_provider': loc.geocode_provider,
            'is_unusual_location': loc.is_unusual_location,
            'unusual_reason': loc.unusual_reason,
            'captured_at': loc.captured_at,
            'created_at': loc.created_at,
        })

    # Latest location snapshot per active user (clean distinct list)
    latest_per_user = []
    seen_uids = set()
    for loc in qs[:300]:
        if loc.user_id in seen_uids:
            continue
        seen_uids.add(loc.user_id)
        latest_per_user.append({
            'user_id': loc.user_id,
            'user_email': loc.user.email,
            'user_name': loc.user.first_name,
            'consent_status': loc.consent_status,
            'permission_state': loc.permission_state,
            'display_location': loc.display_location or (loc.city or loc.country or 'No coordinates'),
            'device_category': loc.device_category,
            'browser_name': loc.browser_name,
            'os_name': loc.os_name,
            'auth_method': loc.auth_method,
            'created_at': loc.created_at,
        })
        if len(latest_per_user) >= 25:
            break

    append_admin_audit(
        request=r,
        actor=r.user,
        action='admin.login_locations_viewed',
        target_label=f'count={tot_all}',
        metadata={'consent_filter': consent_f, 'country': country_f},
    )
    return Response({
        'summary': {
            'total_records': tot_all,
            'granted_count': tot_granted,
            'denied_count': tot_denied,
            'skipped_count': tot_skipped,
            'unavailable_count': tot_unavail,
            'unusual_alerts_count': tot_unusual,
            'unique_countries': granted_qs.exclude(country='').values('country').distinct().count(),
            'unique_cities': granted_qs.exclude(city='').values('city').distinct().count(),
            'sharing_rate_pct': round((tot_granted / tot_all) * 100.0, 1) if tot_all else 0.0,
        },
        'by_country': by_country,
        'by_state': by_state,
        'by_city': by_city,
        'map_markers': map_markers,
        'latest_per_user': latest_per_user,
        'results': results,
        'pagination': pagination,
        'attribution': '© OpenStreetMap contributors',
    })


# --- Tamper-Resistant Admin Audit Trail & Settings ---


@extend_schema(responses=OpenApiTypes.OBJECT)
@api_view(['GET'])
@permission_classes([IsVerifiedAdmin])
def admin_audit_trail(r):
    qs = AdminAuditLog.objects.order_by('-id')
    action_f = r.query_params.get('action', '').strip()
    if action_f:
        qs = qs.filter(action__icontains=action_f)
    qs = _date_filters(r, qs)
    items, pagination = _paginate(r, qs, default_size=25)
    return Response({
        'results': [
            {
                'id': a.id,
                'actor_email': a.actor_email,
                'actor_role': a.actor_role,
                'action': a.action,
                'target_user_id': a.target_user_id,
                'target_label': a.target_label,
                'ip_hash': a.ip_hash,
                'metadata': a.metadata,
                'prev_hash': a.prev_hash[:12] + '…',
                'entry_hash': a.entry_hash[:12] + '…',
                'created_at': a.created_at,
            }
            for a in items
        ],
        'pagination': pagination,
    })


@extend_schema(responses=OpenApiTypes.OBJECT)
@api_view(['GET'])
@permission_classes([IsVerifiedAdmin])
def admin_audit_verify(r):
    res = verify_admin_audit_chain()
    return Response(res)


@extend_schema(methods=['GET'], responses=OpenApiTypes.OBJECT)
@extend_schema(methods=['PATCH'], request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@api_view(['GET', 'PATCH'])
@permission_classes([IsVerifiedAdmin])
def admin_settings_view(r):
    ps = PlatformSettings.get_solo()
    if r.method == 'PATCH':
        if get_user_role(r.user) not in ('admin', 'superadmin'):
            return Response({'error': 'Only full administrators can modify platform settings.'}, status=403)
        bool_fields = [
            'feature_chat', 'feature_agents', 'feature_arena', 'feature_research',
            'feature_knowledge', 'feature_prompts', 'feature_voice', 'feature_web_search', 'feature_face_auth',
            'feature_passkeys', 'feature_registration', 'require_admin_2fa', 'maintenance_mode',
        ]
        int_fields = [
            'default_daily_ai_requests', 'default_daily_tokens', 'max_upload_mb',
            'activity_retention_days', 'api_log_retention_days', 'device_retention_days', 'location_retention_days',
        ]
        changes = {}
        for f in bool_fields:
            if f in r.data:
                setattr(ps, f, bool(r.data[f]))
                changes[f] = bool(r.data[f])
        for f in int_fields:
            if f in r.data:
                try:
                    val = max(1, min(10_000_000, int(r.data[f])))
                    setattr(ps, f, val)
                    changes[f] = val
                except (TypeError, ValueError):
                    return Response({'error': f'Invalid integer for {f}.'}, status=400)
        if 'default_search_mode' in r.data and str(r.data['default_search_mode']).lower() in ('auto', 'always', 'off'):
            ps.default_search_mode = str(r.data['default_search_mode']).lower()
            changes['default_search_mode'] = ps.default_search_mode
        if 'privacy_notice_version' in r.data:
            ps.privacy_notice_version = str(r.data['privacy_notice_version'])[:32]
            changes['privacy_notice_version'] = ps.privacy_notice_version
        ps.updated_by = r.user
        ps.save()
        append_admin_audit(request=r, actor=r.user, action='admin.settings_updated', metadata=changes)

    return Response({
        'feature_chat': ps.feature_chat,
        'feature_agents': ps.feature_agents,
        'feature_arena': ps.feature_arena,
        'feature_research': ps.feature_research,
        'feature_knowledge': ps.feature_knowledge,
        'feature_prompts': ps.feature_prompts,
        'feature_voice': ps.feature_voice,
        'feature_web_search': ps.feature_web_search,
        'default_search_mode': ps.default_search_mode,
        'feature_face_auth': ps.feature_face_auth,
        'feature_passkeys': ps.feature_passkeys,
        'feature_registration': ps.feature_registration,
        'default_daily_ai_requests': ps.default_daily_ai_requests,
        'default_daily_tokens': ps.default_daily_tokens,
        'max_upload_mb': ps.max_upload_mb,
        'activity_retention_days': ps.activity_retention_days,
        'api_log_retention_days': ps.api_log_retention_days,
        'device_retention_days': ps.device_retention_days,
        'location_retention_days': ps.location_retention_days,
        'require_admin_2fa': ps.require_admin_2fa,
        'maintenance_mode': ps.maintenance_mode,
        'privacy_notice_version': ps.privacy_notice_version,
        'updated_at': ps.updated_at,
    })


@extend_schema(request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@api_view(['POST'])
@permission_classes([IsFullAdmin])
def admin_retention_purge(r):
    ps = PlatformSettings.get_solo()
    act_cutoff = timezone.now() - timedelta(days=max(1, ps.activity_retention_days))
    api_cutoff = timezone.now() - timedelta(days=max(1, ps.api_log_retention_days))
    dev_cutoff = timezone.now() - timedelta(days=max(1, ps.device_retention_days))
    loc_cutoff = timezone.now() - timedelta(days=max(1, ps.location_retention_days))
    del_act, _ = UserActivityEvent.objects.filter(created_at__lt=act_cutoff).delete()
    del_api, _ = APIUsageRecord.objects.filter(created_at__lt=api_cutoff).delete()
    del_lh, _ = LoginHistory.objects.filter(login_at__lt=dev_cutoff).delete()
    del_sess, _ = UserSession.objects.filter(last_active_at__lt=dev_cutoff).exclude(status='active').delete()
    del_loc, _ = LoginLocation.objects.filter(created_at__lt=loc_cutoff).delete()
    append_admin_audit(
        request=r,
        actor=r.user,
        action='admin.retention_purge',
        metadata={'deleted_activity': del_act, 'deleted_api_records': del_api, 'deleted_login_history': del_lh, 'deleted_sessions': del_sess, 'deleted_locations': del_loc},
    )
    return Response({
        'deleted_activity': del_act,
        'deleted_api_records': del_api,
        'deleted_login_history': del_lh,
        'deleted_sessions': del_sess,
        'deleted_locations': del_loc,
        'message': f'Purged {del_act} activity events, {del_api} API logs, {del_lh} login logs, {del_sess} closed sessions, and {del_loc} expired location records.',
    })


# --- CSV & Excel Report Exports ---


@extend_schema(operation_id='admin_export_report', responses=OpenApiTypes.BINARY)
@api_view(['GET'])
@permission_classes([IsVerifiedAdmin])
def admin_export_report(r):
    report = r.query_params.get('report', 'activity').strip().lower()
    fmt = (r.query_params.get('file_format') or r.query_params.get('format') or 'csv').strip().lower()
    if fmt not in ('csv', 'xlsx'):
        fmt = 'csv'
    target_uid = None
    target_label = f'{report}.{fmt}'

    if report == 'user_profile':
        uid_str = r.query_params.get('user_id', '').strip()
        if not uid_str.isdigit():
            return Response({'error': 'user_id is required for individual user export.'}, status=400)
        target = User.objects.filter(pk=int(uid_str)).first()
        if not target:
            return Response({'error': 'User not found.'}, status=404)
        headers = ['Event ID', 'Category', 'Action', 'Path', 'Feature', 'Status', 'HTTP Status', 'Duration Ms', 'Browser', 'OS', 'Device', 'Approx Location', 'Metadata', 'Created At']
        rows = [
            [
                e.id, e.category, e.action, e.path, e.feature, e.status, e.status_code,
                e.duration_ms, e.browser, e.os, e.device_type, e.approx_location,
                str(e.metadata), e.created_at.isoformat(),
            ]
            for e in _date_filters(r, UserActivityEvent.objects.filter(user=target).order_by('-created_at'))[:5000]
        ]
        target_label = f'user:{target.email}.{fmt}'
        target_uid = target.id
    elif report == 'users':
        headers = ['ID', 'Email', 'Name', 'Role', 'Status', 'Consent', 'Joined', 'Last Login', 'Last Activity']
        rows = [
            [
                u.id,
                u.email,
                u.first_name,
                get_user_role(u),
                u.profile.account_status if hasattr(u, 'profile') else 'active',
                u.profile.analytics_consent if hasattr(u, 'profile') else True,
                u.date_joined.isoformat(),
                u.last_login.isoformat() if u.last_login else '',
                u.profile.last_activity_at.isoformat() if (hasattr(u, 'profile') and u.profile.last_activity_at) else '',
            ]
            for u in _date_filters(r, User.objects.select_related('profile').order_by('-date_joined'), 'date_joined')[:2000]
        ]
    elif report == 'ai_usage':
        headers = ['ID', 'User Email', 'Provider', 'Model', 'Endpoint', 'Status Code', 'Success', 'Duration Ms', 'Prompt Tokens', 'Completion Tokens', 'Created At']
        rows = [
            [
                a.id,
                a.user.email if a.user else 'system',
                a.provider,
                a.model_id,
                a.endpoint,
                a.status_code,
                a.success,
                a.duration_ms,
                a.prompt_tokens,
                a.completion_tokens,
                a.created_at.isoformat(),
            ]
            for a in _date_filters(r, APIUsageRecord.objects.select_related('user').order_by('-created_at'))[:5000]
        ]
    elif report == 'files':
        headers = ['ID', 'User Email', 'Filename', 'Extension', 'MIME Type', 'Size Bytes', 'Pages', 'Scanned OCR', 'Status', 'Created At']
        rows = [
            [
                f.id,
                f.user.email,
                f.filename,
                f.ext,
                f.mime_type,
                f.file_size,
                f.page_count,
                f.is_scanned,
                f.status,
                f.created_at.isoformat(),
            ]
            for f in _date_filters(r, ConversationAttachment.objects.select_related('user').order_by('-created_at'))[:3000]
        ]
    elif report == 'audit':
        headers = ['ID', 'Actor Email', 'Actor Role', 'Action', 'Target', 'IP Hash', 'Entry Hash', 'Created At']
        rows = [
            [a.id, a.actor_email, a.actor_role, a.action, a.target_label, a.ip_hash, a.entry_hash, a.created_at.isoformat()]
            for a in _date_filters(r, AdminAuditLog.objects.order_by('-id'))[:3000]
        ]
    elif report == 'devices':
        headers = ['ID', 'User Email', 'Name', 'Device ID', 'Category', 'Brand', 'Model', 'OS', 'OS Version', 'Browser', 'Browser Version', 'Screen', 'Language', 'Timezone', 'Approx Location', 'Login Count', 'First Login', 'Last Login']
        rows = [
            [
                d.id, d.user.email, d.user.first_name, d.device_id, d.device_category, d.device_brand,
                d.device_model, d.os_name, d.os_version, d.browser_name, d.browser_version,
                d.screen_resolution, d.browser_language, d.timezone, d.last_approx_location,
                d.login_count, d.first_login_at.isoformat(), d.last_login_at.isoformat(),
            ]
            for d in _date_filters(r, UserDevice.objects.select_related('user').order_by('-last_login_at'), 'last_login_at')[:3000]
        ]
    elif report == 'logins':
        headers = ['ID', 'User Email', 'Name', 'Auth Method', 'Outcome', 'New Device', 'Suspicious', 'Reason', 'Category', 'Brand', 'Model', 'OS', 'OS Version', 'Browser', 'Browser Version', 'Screen', 'Language', 'Timezone', 'Approx Location', 'Login At', 'Logout At']
        rows = [
            [
                lh.id, lh.user.email if lh.user else lh.user_email_snapshot,
                lh.user.first_name if lh.user else lh.user_name_snapshot,
                lh.auth_method, lh.outcome, lh.is_new_device, lh.is_suspicious, lh.suspicious_reason,
                lh.device_category, lh.device_brand, lh.device_model, lh.os_name, lh.os_version,
                lh.browser_name, lh.browser_version, lh.screen_resolution, lh.browser_language,
                lh.timezone, lh.approx_location, lh.login_at.isoformat(),
                lh.logout_at.isoformat() if lh.logout_at else '',
            ]
            for lh in _date_filters(r, LoginHistory.objects.select_related('user').order_by('-login_at'), 'login_at')[:5000]
        ]
    elif report == 'login_locations':
        headers = ['ID', 'User Email', 'Name', 'Auth Method', 'Consent', 'Permission', 'Precision', 'Approx Lat', 'Approx Lon', 'Accuracy M', 'City', 'District', 'State', 'Country', 'Postal Code', 'Device', 'Browser', 'OS', 'Unusual', 'Reason', 'Created At']
        rows = [
            [
                loc.id, loc.user.email, loc.user.first_name, loc.auth_method, loc.consent_status,
                loc.permission_state, loc.precision_level,
                str(loc.approx_latitude or ''), str(loc.approx_longitude or ''),
                loc.accuracy_meters if loc.accuracy_meters is not None else '',
                loc.city, loc.district, loc.state, loc.country, loc.postal_code,
                loc.device_category, loc.browser_name, loc.os_name,
                loc.is_unusual_location, loc.unusual_reason, loc.created_at.isoformat(),
            ]
            for loc in _date_filters(r, LoginLocation.objects.select_related('user').order_by('-created_at'))[:5000]
        ]
    else:
        report = 'activity'
        headers = ['ID', 'User Email', 'Category', 'Action', 'Path', 'Feature', 'Status', 'HTTP Status', 'Duration Ms', 'Browser', 'OS', 'Device', 'Approx Location', 'Created At']
        rows = [
            [
                e.id,
                e.user_email_snapshot or 'anonymous',
                e.category,
                e.action,
                e.path,
                e.feature,
                e.status,
                e.status_code,
                e.duration_ms,
                e.browser,
                e.os,
                e.device_type,
                e.approx_location,
                e.created_at.isoformat(),
            ]
            for e in _date_filters(r, UserActivityEvent.objects.order_by('-created_at'))[:5000]
        ]

    append_admin_audit(
        request=r,
        actor=r.user,
        action='admin.export_user_report' if report == 'user_profile' else 'admin.export_report',
        target_user_id=target_uid if report == 'user_profile' else None,
        target_label=target_label if report == 'user_profile' else f'{report}.{fmt}',
        metadata={'row_count': len(rows)},
    )

    stamp = datetime.utcnow().strftime('%Y%m%d_%H%M%S')
    filename = f'nexus_{report}_{stamp}.{fmt}'

    if fmt == 'xlsx':
        wb = Workbook()
        ws = wb.active
        ws.title = report[:31]
        ws.append(headers)
        for row in rows:
            ws.append([_safe_csv_cell(c) for c in row])
        buf = io.BytesIO()
        wb.save(buf)
        buf.seek(0)
        resp = HttpResponse(
            buf.getvalue(),
            content_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        )
        resp['Content-Disposition'] = f'attachment; filename="{filename}"'
        return resp

    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(headers)
    for row in rows:
        writer.writerow([_safe_csv_cell(c) for c in row])
    resp = HttpResponse(buf.getvalue(), content_type='text/csv; charset=utf-8')
    resp['Content-Disposition'] = f'attachment; filename="{filename}"'
    return resp


# ============================================================
# Admin Portal — Interview Studio & Nexus Live History
# ============================================================
@api_view(['GET'])
@permission_classes([IsVerifiedAdmin])
def admin_interviews_list(r):
    from apps.interviews.models import InterviewSecurityIncident, InterviewSession, LiveConversationSession

    q = (r.query_params.get('q') or '').strip()
    status_filter = (r.query_params.get('status') or '').strip()
    mode_filter = (r.query_params.get('security_mode') or '').strip()
    type_filter = (r.query_params.get('type') or '').strip()
    user_id = (r.query_params.get('user_id') or '').strip()
    page = max(1, int(r.query_params.get('page') or 1))
    page_size = min(50, max(5, int(r.query_params.get('page_size') or 20)))

    qs = InterviewSession.objects.select_related('user').annotate(
        question_total=Count('questions', distinct=True),
        answer_total=Count('questions__answer', distinct=True),
        incident_total=Count('security_incidents', distinct=True),
    ).order_by('-created_at')

    if q:
        qs = qs.filter(
            Q(user__email__icontains=q)
            | Q(user__username__icontains=q)
            | Q(user__first_name__icontains=q)
            | Q(target_role__icontains=q)
            | Q(interview_type__icontains=q)
        )
    if status_filter:
        qs = qs.filter(status=status_filter)
    if mode_filter in ('practice', 'standard', 'strict'):
        qs = qs.filter(security_mode=mode_filter)
    if type_filter:
        qs = qs.filter(interview_type__icontains=type_filter)
    if user_id.isdigit():
        qs = qs.filter(user_id=int(user_id))

    all_qs = InterviewSession.objects.all()
    kpis = {
        'total_interviews': all_qs.count(),
        'completed_interviews': all_qs.filter(status='completed').count(),
        'in_progress_interviews': all_qs.filter(status__in=['in_progress', 'paused']).count(),
        'strict_interviews': all_qs.filter(security_mode='strict').count(),
        'terminated_interviews': all_qs.filter(status='terminated').count(),
        'total_security_incidents': InterviewSecurityIncident.objects.count(),
        'avg_score': round(float(all_qs.exclude(overall_score__isnull=True).aggregate(avg=Avg('overall_score'))['avg'] or 0), 1)
        if all_qs.exclude(overall_score__isnull=True).exists()
        else None,
        'total_live_sessions': LiveConversationSession.objects.filter(is_temporary=False).count(),
    }

    total = qs.count()
    total_pages = max(1, (total + page_size - 1) // page_size)
    offset = (page - 1) * page_size
    rows = []
    for s in qs[offset:offset + page_size]:
        rows.append({
            'id': str(s.id),
            'user_id': s.user_id,
            'user_email': s.user.email or s.user.username,
            'user_name': (s.user.first_name or s.user.username).strip(),
            'interview_type': s.interview_type,
            'target_role': s.target_role,
            'target_company': s.target_company,
            'difficulty': s.difficulty,
            'practice_mode': s.practice_mode,
            'language': s.language,
            'status': s.status,
            'security_mode': s.security_mode,
            'warning_count': s.warning_count,
            'incident_total': s.incident_total,
            'termination_reason': s.termination_reason,
            'terminated_at': s.terminated_at.isoformat() if s.terminated_at else None,
            'question_count': s.question_count,
            'questions_asked': s.question_total,
            'answers_count': s.answer_total,
            'duration_seconds': s.duration_seconds,
            'overall_score': s.overall_score,
            'score_coverage': s.score_coverage,
            'created_at': s.created_at.isoformat() if s.created_at else None,
            'completed_at': s.completed_at.isoformat() if s.completed_at else None,
        })

    return Response({
        'kpis': kpis,
        'results': rows,
        'pagination': {'page': page, 'page_size': page_size, 'total': total, 'total_pages': total_pages},
    })


@api_view(['GET'])
@permission_classes([IsVerifiedAdmin])
def admin_interview_detail(r, session_id):
    from django.shortcuts import get_object_or_404
    from apps.interviews.models import InterviewSession

    s = get_object_or_404(InterviewSession.objects.select_related('user'), id=session_id)
    append_admin_audit(
        request=r,
        actor=r.user,
        action='admin.view_interview',
        target_user_id=s.user_id,
        target_label=f'{s.interview_type}:{s.id}',
    )

    items = []
    for q in s.questions.select_related('answer').order_by('sequence'):
        ans = getattr(q, 'answer', None)
        items.append({
            'id': q.id,
            'sequence': q.sequence,
            'question': q.question,
            'category': q.category,
            'is_follow_up': q.is_follow_up,
            'hint': q.hint,
            'source': q.source,
            'answer': {
                'id': ans.id,
                'transcript': ans.transcript,
                'score': ans.score,
                'coverage': ans.coverage,
                'model_used': ans.model_used,
                'skipped': ans.skipped,
                'duration_seconds': ans.duration_seconds,
                'speech_metrics': ans.speech_metrics,
                'visual_metrics': ans.visual_metrics,
                'evaluation': ans.evaluation,
                'created_at': ans.created_at.isoformat() if ans.created_at else None,
            } if ans else None,
        })

    coaching = [
        {
            'id': ev.id,
            'event_type': ev.event_type,
            'message': ev.message,
            'severity': ev.severity,
            'timestamp_ms': ev.timestamp_ms,
        }
        for ev in s.coaching_events.order_by('timestamp_ms', 'id')[:120]
    ]
    report_obj = getattr(s, 'report', None)
    rec_obj = getattr(s, 'recording_meta', None)
    sec_incidents = [
        {
            'id': inc.id,
            'incident_id': str(inc.incident_id),
            'incident_type': inc.incident_type,
            'description': inc.description,
            'warning_number': inc.warning_number,
            'evidence': inc.evidence or {},
            'acknowledged': inc.acknowledged,
            'acknowledged_at': inc.acknowledged_at.isoformat() if inc.acknowledged_at else None,
            'created_at': inc.created_at.isoformat() if inc.created_at else None,
        }
        for inc in s.security_incidents.order_by('warning_number', 'created_at')
    ]

    return Response({
        'session': {
            'id': str(s.id),
            'user_id': s.user_id,
            'user_email': s.user.email or s.user.username,
            'user_name': (s.user.first_name or s.user.username).strip(),
            'interview_type': s.interview_type,
            'target_role': s.target_role,
            'target_company': s.target_company,
            'experience_level': s.experience_level,
            'difficulty': s.difficulty,
            'practice_mode': s.practice_mode,
            'security_mode': s.security_mode,
            'warning_count': s.warning_count,
            'termination_reason': s.termination_reason,
            'terminated_at': s.terminated_at.isoformat() if s.terminated_at else None,
            'accommodations': s.accommodations or {},
            'language': s.language,
            'status': s.status,
            'question_count': s.question_count,
            'duration_minutes': s.duration_minutes,
            'duration_seconds': s.duration_seconds,
            'overall_score': s.overall_score,
            'score_coverage': s.score_coverage,
            'created_at': s.created_at.isoformat() if s.created_at else None,
            'completed_at': s.completed_at.isoformat() if s.completed_at else None,
        },
        'questions': items,
        'security_incidents': sec_incidents,
        'coaching_events': coaching,
        'report': report_obj.report_data if report_obj else None,
        'recording_meta': {
            'storage_mode': rec_obj.storage_mode,
            'mime_type': rec_obj.mime_type,
            'duration_seconds': rec_obj.duration_seconds,
            'file_size': rec_obj.file_size,
        } if rec_obj else None,
    })


@api_view(['GET'])
@permission_classes([IsVerifiedAdmin])
def admin_live_sessions_list(r):
    from apps.interviews.models import LiveConversationSession

    q = (r.query_params.get('q') or '').strip()
    user_id = (r.query_params.get('user_id') or '').strip()
    page = max(1, int(r.query_params.get('page') or 1))
    page_size = min(50, max(5, int(r.query_params.get('page_size') or 20)))

    qs = LiveConversationSession.objects.select_related('user').filter(
        is_temporary=False
    ).annotate(
        message_count=Count('messages', distinct=True),
    ).order_by('-updated_at')

    if q:
        qs = qs.filter(
            Q(user__email__icontains=q)
            | Q(user__username__icontains=q)
            | Q(title__icontains=q)
        )
    if user_id.isdigit():
        qs = qs.filter(user_id=int(user_id))

    total = qs.count()
    total_pages = max(1, (total + page_size - 1) // page_size)
    offset = (page - 1) * page_size
    rows = [
        {
            'id': str(s.id),
            'user_id': s.user_id,
            'user_email': s.user.email or s.user.username,
            'user_name': (s.user.first_name or s.user.username).strip(),
            'title': s.title,
            'language': s.language,
            'model_used': s.model_used,
            'message_count': s.message_count,
            'duration_seconds': s.duration_seconds,
            'created_at': s.created_at.isoformat() if s.created_at else None,
            'updated_at': s.updated_at.isoformat() if s.updated_at else None,
        }
        for s in qs[offset:offset + page_size]
    ]
    return Response({
        'results': rows,
        'pagination': {'page': page, 'page_size': page_size, 'total': total, 'total_pages': total_pages},
    })


@api_view(['GET'])
@permission_classes([IsVerifiedAdmin])
def admin_live_session_detail(r, session_id):
    from django.shortcuts import get_object_or_404
    from apps.interviews.models import LiveConversationSession

    s = get_object_or_404(LiveConversationSession.objects.select_related('user'), id=session_id, is_temporary=False)
    append_admin_audit(
        request=r,
        actor=r.user,
        action='admin.view_live_session',
        target_user_id=s.user_id,
        target_label=f'live:{s.id}',
    )
    msgs = [
        {
            'id': m.id,
            'role': m.role,
            'content': m.content,
            'model_used': m.model_used,
            'interrupted': m.interrupted,
            'had_camera_frame': m.had_camera_frame,
            'created_at': m.created_at.isoformat() if m.created_at else None,
        }
        for m in s.messages.order_by('id')[:200]
    ]
    return Response({
        'session': {
            'id': str(s.id),
            'user_id': s.user_id,
            'user_email': s.user.email or s.user.username,
            'user_name': (s.user.first_name or s.user.username).strip(),
            'title': s.title,
            'language': s.language,
            'model_used': s.model_used,
            'created_at': s.created_at.isoformat() if s.created_at else None,
            'updated_at': s.updated_at.isoformat() if s.updated_at else None,
        },
        'messages': msgs,
    })


# ============================================================
# Admin Portal — Voice ID Profiles & Verification Audit Logs
# ============================================================
@api_view(['GET'])
@permission_classes([IsVerifiedAdmin])
def admin_voice_profiles_list(r):
    """Lists enrolled Voice ID metadata & verification logs. NEVER exposes encrypted embeddings."""
    from apps.accounts.models import VoiceProfile, VoiceSettings, VoiceVerificationLog

    q = (r.query_params.get('q') or '').strip()
    profiles_qs = VoiceProfile.objects.select_related('user').order_by('-updated_at')
    logs_qs = VoiceVerificationLog.objects.select_related('user').order_by('-created_at')

    if q:
        profiles_qs = profiles_qs.filter(
            Q(user__email__icontains=q)
            | Q(user__username__icontains=q)
            | Q(user__first_name__icontains=q)
        )
        logs_qs = logs_qs.filter(
            Q(user__email__icontains=q)
            | Q(user__username__icontains=q)
            | Q(user__first_name__icontains=q)
        )

    settings_map = {
        vs.user_id: vs
        for vs in VoiceSettings.objects.filter(user_id__in=profiles_qs.values_list('user_id', flat=True))
    }

    profiles = []
    for vp in profiles_qs[:100]:
        vs = settings_map.get(vp.user_id)
        profiles.append({
            'id': vp.id,
            'user_id': vp.user_id,
            'user_email': vp.user.email or vp.user.username,
            'user_name': (vp.user.first_name or vp.user.username).strip(),
            'is_enrolled': bool(vp.is_enrolled),
            'is_enabled': bool(vp.is_enabled),
            'samples': vp.samples,
            'dimensions': vp.dimensions,
            'model': vp.model,
            'enrollment_quality': round(float(vp.enrollment_quality or 0.0), 3),
            'voice_login_enabled': bool(vs.voice_login_enabled) if vs else True,
            'owner_only_commands': bool(vs.owner_only_commands) if vs else True,
            'consent_at': vp.consent_at.isoformat() if vp.consent_at else None,
            'last_verified': vp.last_verified.isoformat() if vp.last_verified else None,
            'updated_at': vp.updated_at.isoformat() if vp.updated_at else None,
        })

    logs = [
        {
            'id': str(lg.id),
            'user_id': lg.user_id,
            'user_email': lg.user.email or lg.user.username,
            'verification_type': lg.verification_type,
            'verification_result': lg.verification_result,
            'similarity_score': round(float(lg.similarity_score), 3) if lg.similarity_score is not None else None,
            'spoof_detection_result': lg.spoof_detection_result,
            'failure_reason': lg.failure_reason,
            'created_at': lg.created_at.isoformat() if lg.created_at else None,
        }
        for lg in logs_qs[:120]
    ]

    all_profiles = VoiceProfile.objects.all()
    all_logs = VoiceVerificationLog.objects.all()
    return Response({
        'kpis': {
            'total_enrolled': all_profiles.filter(is_enrolled=True).count(),
            'enabled_count': all_profiles.filter(is_enrolled=True, is_enabled=True).count(),
            'recent_success': all_logs.filter(verification_result='success').count(),
            'recent_failed': all_logs.filter(verification_result='failed').count(),
            'recent_blocked': all_logs.filter(verification_result='blocked').count(),
        },
        'profiles': profiles,
        'logs': logs,
    })


@api_view(['GET'])
@permission_classes([IsVerifiedAdmin])
def admin_performance_metrics(_r):
    """Returns live zero-PII rolling API latency metrics (avg, P50, P95, P99, slowest paths)."""
    from nexus.middleware import get_performance_snapshot
    return Response(get_performance_snapshot())

