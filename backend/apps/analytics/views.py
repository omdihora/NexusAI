from django.contrib.auth.models import User
from django.db.models import Avg, Count, Q
from django.utils import timezone
from drf_spectacular.utils import OpenApiTypes, extend_schema
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from apps.accounts.models import UserProfile, UserSessionMeta
from apps.agents.models import AgentExecution
from apps.analytics.admin_views import IsVerifiedAdmin
from apps.analytics.models import APIUsageRecord, UserActivityEvent
from apps.analytics.telemetry import (
    ESSENTIAL_CATEGORIES,
    client_ip,
    extract_approx_location,
    hash_ip,
    parse_user_agent,
    record_activity_event,
    sanitize_metadata,
)
from apps.knowledge_base.models import KnowledgeDocument
from core.models import Conversation, Message


@extend_schema(responses=OpenApiTypes.OBJECT)
@api_view(['GET'])
def my_usage(r):
    usage_qs = APIUsageRecord.objects.filter(user=r.user)
    by_provider = list(
        usage_qs.values('provider')
        .annotate(requests=Count('id'), avg_ms=Avg('duration_ms'))
        .order_by('-requests')
    )
    return Response({
        'conversations': Conversation.objects.filter(user=r.user).count(),
        'messages': Message.objects.filter(conversation__user=r.user).count(),
        'documents': KnowledgeDocument.objects.filter(user=r.user).count(),
        'agent_runs': AgentExecution.objects.filter(user=r.user).count(),
        'api_calls': usage_qs.count(),
        'by_provider': by_provider,
    })


@extend_schema(request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@api_view(['POST'])
@permission_classes([IsAuthenticated])
def track_client_event(r):
    """
    Lightweight consented behavioral telemetry endpoint for page navigation,
    feature interactions, and attachment download metadata.
    Never logs prompts, file contents, passwords, tokens, or keystrokes.
    """
    prof = UserProfile.objects.filter(user=r.user).only('analytics_consent').first()
    if prof and not prof.analytics_consent:
        return Response({'recorded': False, 'reason': 'analytics_consent_disabled'})

    category = str(r.data.get('category', 'navigation')).strip().lower()
    if category not in ('navigation', 'feature', 'file', 'voice', 'ui', 'search'):
        category = 'feature'
    action = str(r.data.get('action', 'page.view')).strip()[:80]
    path = str(r.data.get('path', '')).strip()[:200]
    feature = str(r.data.get('feature', '')).strip()[:64]
    try:
        duration_ms = max(0, min(600000, int(r.data.get('duration_ms', 0) or 0)))
    except (TypeError, ValueError):
        duration_ms = 0
    meta = r.data.get('metadata') if isinstance(r.data.get('metadata'), dict) else {}

    ev = record_activity_event(
        request=r,
        user=r.user,
        category=category,
        action=action,
        path=path,
        feature=feature,
        status='success',
        status_code=200,
        duration_ms=duration_ms,
        metadata=meta,
    )
    if path and r.session.session_key:
        UserSessionMeta.objects.filter(session_key=r.session.session_key).update(
            last_path=path[:160],
            last_seen_at=timezone.now(),
        )
    if prof:
        UserProfile.objects.filter(pk=prof.pk).update(last_activity_at=timezone.now())
    return Response({'recorded': bool(ev), 'id': ev.id if ev else None})


@extend_schema(request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@api_view(['POST'])
@permission_classes([IsAuthenticated])
def track_client_events_batch(r):
    """
    Batched frontend telemetry ingestion (up to 25 events per request)
    using a single bulk_create query for Render & Supabase efficiency.
    """
    prof = UserProfile.objects.filter(user=r.user).only('id', 'analytics_consent', 'search_analytics_consent').first()
    if prof and not prof.analytics_consent:
        return Response({'recorded_count': 0, 'reason': 'analytics_consent_disabled'})

    raw_events = r.data.get('events') if isinstance(r.data, dict) else None
    if not isinstance(raw_events, list) or not raw_events:
        return Response({'recorded_count': 0})

    ua = str(r.META.get('HTTP_USER_AGENT', ''))
    browser, os_name, device_type = parse_user_agent(ua)
    approx_loc = extract_approx_location(r)
    ip_h = hash_ip(client_ip(r))
    sk = (r.session.session_key or '')[:64] if hasattr(r, 'session') and r.session.session_key else ''

    objs = []
    latest_path = ''
    for item in raw_events[:25]:
        if not isinstance(item, dict):
            continue
        cat = str(item.get('category', 'navigation')).strip().lower()
        if cat not in ('navigation', 'feature', 'file', 'voice', 'ui', 'search'):
            cat = 'feature'
        action = str(item.get('action', 'page.view')).strip()[:80]
        path = str(item.get('path', '')).strip()[:200]
        if path:
            latest_path = path
        feature = str(item.get('feature', '')).strip()[:64]
        try:
            dur = max(0, min(600000, int(item.get('duration_ms', 0) or 0)))
        except (TypeError, ValueError):
            dur = 0
        meta = item.get('metadata') if isinstance(item.get('metadata'), dict) else {}
        if cat == 'search' and prof and not prof.search_analytics_consent:
            meta = {'scope': meta.get('scope', feature), 'query_recorded': False, 'consent': False}
        objs.append(
            UserActivityEvent(
                user=r.user,
                user_email_snapshot=(r.user.email or '')[:150],
                session_key=sk,
                category=cat[:32],
                action=action,
                path=path,
                feature=feature,
                status='success',
                status_code=200,
                duration_ms=dur,
                browser=browser[:64],
                os=os_name[:64],
                device_type=device_type[:24],
                approx_location=approx_loc[:120],
                ip_hash=ip_h,
                metadata=sanitize_metadata(meta),
            )
        )

    if objs:
        UserActivityEvent.objects.bulk_create(objs)
        now = timezone.now()
        if prof:
            UserProfile.objects.filter(pk=prof.pk).update(last_activity_at=now)
        if sk and latest_path:
            UserSessionMeta.objects.filter(session_key=sk).update(last_path=latest_path[:160], last_seen_at=now)

    return Response({'recorded_count': len(objs)})


@extend_schema(responses=OpenApiTypes.OBJECT)
@api_view(['DELETE'])
@permission_classes([IsAuthenticated])
def clear_my_activity(r):
    deleted, _ = UserActivityEvent.objects.filter(user=r.user).exclude(
        category__in=list(ESSENTIAL_CATEGORIES)
    ).delete()
    record_activity_event(
        request=r,
        user=r.user,
        category='privacy',
        action='privacy.activity_cleared',
        feature='privacy',
        status='success',
        metadata={'deleted_count': deleted},
    )
    return Response({'deleted': deleted, 'message': 'Non-essential search, navigation, and activity history cleared.'})


@extend_schema(responses=OpenApiTypes.OBJECT)
@api_view(['GET'])
@permission_classes([IsVerifiedAdmin])
def admin_stats(r):
    total_users = User.objects.count()
    verified_users = User.objects.filter(is_active=True).count()
    total_convs = Conversation.objects.count()
    total_msgs = Message.objects.count()
    total_docs = KnowledgeDocument.objects.count()
    agent_runs = AgentExecution.objects.values('status').annotate(count=Count('id'))
    provider_usage = list(
        APIUsageRecord.objects.values('provider')
        .annotate(
            calls=Count('id'),
            errors=Count('id', filter=Q(success=False)),
            avg_duration_ms=Avg('duration_ms'),
        )
        .order_by('-calls')
    )
    feedback_counts = {
        'likes': Message.objects.filter(feedback=1).count(),
        'dislikes': Message.objects.filter(feedback=-1).count(),
    }
    users_list = list(
        User.objects.order_by('-date_joined')[:25].values('id', 'email', 'first_name', 'is_active', 'is_staff', 'date_joined')
    )
    return Response({
        'summary': {
            'total_users': total_users,
            'verified_users': verified_users,
            'active_users': verified_users,
            'total_conversations': total_convs,
            'total_messages': total_msgs,
            'total_documents': total_docs,
            'total_api_errors': APIUsageRecord.objects.filter(success=False).count(),
        },
        'provider_usage': provider_usage,
        'agent_executions': list(agent_runs),
        'feedback': feedback_counts,
        'recent_users': users_list,
    })
