from django.contrib.auth.models import User
from django.db.models import Avg, Count, Q
from drf_spectacular.utils import OpenApiTypes, extend_schema
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAdminUser
from rest_framework.response import Response
from apps.agents.models import AgentExecution
from apps.analytics.models import APIUsageRecord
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


@extend_schema(responses=OpenApiTypes.OBJECT)
@api_view(['GET'])
@permission_classes([IsAdminUser])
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
