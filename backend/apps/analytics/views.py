from django.contrib.auth.models import User
from django.db.models import Avg, Count, Q
from drf_spectacular.utils import OpenApiTypes, extend_schema
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from apps.accounts.models import UserProfile
from apps.agents.models import AgentExecution
from apps.analytics.admin_views import IsVerifiedAdmin
from apps.analytics.models import APIUsageRecord, UserActivityEvent
from apps.analytics.telemetry import ESSENTIAL_CATEGORIES, record_activity_event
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
    if category not in ('navigation', 'feature', 'file', 'voice', 'ui'):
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
    return Response({'recorded': bool(ev), 'id': ev.id if ev else None})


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
    return Response({'deleted': deleted, 'message': 'Non-essential activity history cleared.'})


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
