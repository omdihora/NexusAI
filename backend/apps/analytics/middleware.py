import time
from django.contrib.auth import logout
from django.http import JsonResponse
from django.utils import timezone
from apps.accounts.models import UserProfile, UserSession, UserSessionMeta
from apps.analytics.models import PlatformSettings
from apps.analytics.telemetry import (
    client_ip,
    extract_approx_location,
    is_admin_user,
    parse_user_agent,
    record_activity_event,
)


def _categorize_request(path: str, status_code: int) -> tuple[str, str, str] | None:
    """
    Returns (category, action, feature) for domain API requests that should always be logged,
    even if not sent by frontend page tracker.
    """
    if status_code >= 500:
        return ('error', f'api.server_error.{status_code}', 'system')
    if path.startswith('/api/v1/admin/'):
        return None  # Admin views record dedicated tamper-resistant AdminAuditLog entries
    if path.startswith('/api/auth/face/'):
        return ('auth', 'face.endpoint', 'face_auth')
    if path.startswith('/api/v1/conversations/') and '/attachments' in path:
        return ('file', 'attachment.access', 'files')
    if path.startswith('/api/v1/attachments/'):
        return ('file', 'attachment.preview', 'files')
    if path.startswith('/api/v1/conversations/export'):
        return ('file', 'conversations.export', 'chat')
    if path.startswith('/api/v1/knowledge/'):
        return ('knowledge', 'knowledge.api', 'knowledge_base')
    if path.startswith('/api/v1/agents/'):
        return ('agent', 'agent.api', 'agents')
    if path.startswith('/api/v1/arena/'):
        return ('arena', 'arena.api', 'arena')
    if path.startswith('/api/v1/research/'):
        return ('research', 'research.api', 'research')
    if status_code in (401, 403, 429):
        return ('security', f'http.status.{status_code}', 'security')
    return None


class ActivityTelemetryMiddleware:
    """
    Server-side RBAC status/revocation enforcement, session presence updates,
    maintenance mode gate, and sanitized request/error telemetry.
    """

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        t0 = time.perf_counter()
        path = request.path

        user = getattr(request, 'user', None)
        if user and user.is_authenticated:
            # Enforce suspended/deactivated account and revoked session immediately
            prof = UserProfile.objects.filter(user=user).only(
                'id', 'account_status', 'suspended_reason', 'role', 'last_activity_at'
            ).first()
            if prof and prof.account_status != 'active' and not path.startswith(('/api/auth/logout', '/api/v1/auth/logout')):
                logout(request)
                return JsonResponse(
                    {'error': f'Account {prof.account_status}. {prof.suspended_reason or "Contact an administrator."}'.strip()},
                    status=403,
                )

            sk = request.session.session_key if hasattr(request, 'session') else None
            if sk:
                revoked = (
                    UserSessionMeta.objects.filter(session_key=sk, is_revoked=True).exists()
                    or UserSession.objects.filter(session_key=sk, status='revoked').exists()
                )
                if revoked:
                    logout(request)
                    return JsonResponse({'error': 'Your session was revoked by an administrator.'}, status=401)

            # Maintenance mode blocks non-admin API traffic cleanly
            if path.startswith('/api/') and not path.startswith((
                '/api/v1/auth/bootstrap',
                '/api/auth/me',
                '/api/v1/auth/me',
                '/api/v1/auth/login',
                '/api/auth/logout',
                '/api/v1/auth/logout',
                '/api/v1/admin/',
                '/api/auth/face/',
                '/api/auth/passkey/',
            )):
                ps = PlatformSettings.objects.only('maintenance_mode').first()
                if ps and ps.maintenance_mode and not is_admin_user(user):
                    return JsonResponse({'error': 'Platform is temporarily in maintenance mode.'}, status=503)

            # Throttled real-time presence ping on authenticated sessions (max DB update every 25s unless path changed)
            now = timezone.now()
            last_ping = float(request.session.get('_last_presence_ts', 0) or 0)
            last_seen_path = request.session.get('_last_presence_path', '')
            if (now.timestamp() - last_ping) >= 25 or (not path.startswith('/api/') and last_seen_path != path):
                request.session['_last_presence_ts'] = now.timestamp()
                if path.startswith('/api/') or path.startswith('/app'):
                    request.session['_last_presence_path'] = path[:160]
                if prof:
                    UserProfile.objects.filter(pk=prof.pk).update(last_activity_at=now)
                if sk:
                    ua = str(request.META.get('HTTP_USER_AGENT', ''))[:255]
                    browser, os_name, device_type = parse_user_agent(ua)
                    UserSessionMeta.objects.update_or_create(
                        session_key=sk,
                        defaults={
                            'user': user,
                            'user_agent': ua,
                            'browser': browser[:64],
                            'os': os_name[:64],
                            'device_type': device_type[:24],
                            'ip_address': client_ip(request),
                            'approx_location': extract_approx_location(request),
                            'last_path': path[:160],
                            'last_seen_at': now,
                        },
                    )
                    UserSession.objects.filter(session_key=sk, user=user, status='active').update(
                        last_active_at=now,
                        last_path=path[:160],
                    )

        response = self.get_response(request)
        duration_ms = int((time.perf_counter() - t0) * 1000)

        if path.startswith('/api/') and path not in ('/api/v1/analytics/track/', '/api/v1/analytics/heartbeat/', '/api/v1/auth/heartbeat/'):
            cat_info = _categorize_request(path, response.status_code)
            if cat_info:
                category, action, feature = cat_info
                status = 'error' if response.status_code >= 500 else ('warning' if response.status_code >= 400 else 'success')
                record_activity_event(
                    request=request,
                    category=category,
                    action=action,
                    path=path,
                    feature=feature,
                    status=status,
                    status_code=response.status_code,
                    duration_ms=duration_ms,
                    metadata={'method': request.method},
                )

        return response
