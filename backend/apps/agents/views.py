import re
from drf_spectacular.utils import OpenApiTypes, extend_schema
from rest_framework.decorators import api_view
from rest_framework.response import Response
from apps.agents.models import AgentExecution, CustomAgent
from apps.analytics.telemetry import check_ai_quota_and_feature, record_search_query
from services.agent_engine.engine import PREDEFINED_AGENTS, resume_agent_execution, run_agent_workflow


def _serialize_custom(a: CustomAgent) -> dict:
    return {
        'id': a.id,
        'uuid': str(a.uuid),
        'slug': a.slug,
        'name': a.name,
        'icon': a.icon,
        'description': a.description,
        'system_prompt': a.system_prompt,
        'instructions': a.instructions,
        'provider': a.provider,
        'model_id': a.model_id,
        'temperature': a.temperature,
        'max_tokens': a.max_tokens,
        'enabled_tools': a.enabled_tools,
        'is_custom': True,
        'created_at': a.created_at,
    }


def _serialize_execution(ex: AgentExecution) -> dict:
    return {
        'id': ex.id,
        'uuid': str(ex.uuid),
        'agent_slug': ex.agent_slug,
        'objective': ex.objective,
        'plan': ex.plan,
        'status': ex.status,
        'final_response': ex.final_response,
        'error_message': ex.error_message,
        'duration_ms': ex.duration_ms,
        'created_at': ex.created_at,
        'steps': [
            {
                'step_number': s.step_number,
                'title': s.title,
                'tool_name': s.tool_name,
                'status': s.status,
                'output_data': s.output_data,
                'requires_confirmation': s.requires_confirmation,
                'confirmed': s.confirmed,
            }
            for s in ex.steps.all()
        ],
    }


@extend_schema(methods=['GET'], responses=OpenApiTypes.OBJECT)
@extend_schema(methods=['POST'], request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@api_view(['GET', 'POST'])
def agents_list_create(r):
    if r.method == 'GET':
        custom = [_serialize_custom(a) for a in CustomAgent.objects.filter(user=r.user).order_by('-created_at')]
        predefined = [{**a, 'is_custom': False} for a in PREDEFINED_AGENTS]
        return Response({'predefined': predefined, 'custom': custom})

    name = str(r.data.get('name', '')).strip()[:100]
    system_prompt = str(r.data.get('system_prompt', '')).strip()
    if not name or not system_prompt:
        return Response({'error': 'Agent name and system prompt are required.'}, status=400)
    base_slug = re.sub(r'[^a-z0-9]+', '-', name.lower()).strip('-') or 'custom-agent'
    slug = f'{base_slug}-{CustomAgent.objects.filter(user=r.user).count() + 1}'
    try:
        temp = max(0.0, min(1.5, float(r.data.get('temperature', 0.5))))
        max_tokens = max(128, min(4096, int(r.data.get('max_tokens', 1024))))
    except (TypeError, ValueError):
        return Response({'error': 'Invalid temperature or max_tokens.'}, status=400)

    a = CustomAgent.objects.create(
        user=r.user,
        name=name,
        slug=slug,
        icon=str(r.data.get('icon', 'Bot'))[:40],
        description=str(r.data.get('description', '')).strip()[:500],
        system_prompt=system_prompt,
        instructions=str(r.data.get('instructions', '')).strip(),
        provider=str(r.data.get('provider', 'auto'))[:32],
        model_id=str(r.data.get('model_id', ''))[:120],
        temperature=temp,
        max_tokens=max_tokens,
        enabled_tools=r.data.get('enabled_tools') if isinstance(r.data.get('enabled_tools'), list) else ['structured_plan'],
    )
    return Response(_serialize_custom(a), status=201)


@extend_schema(responses=OpenApiTypes.OBJECT)
@api_view(['DELETE'])
def custom_agent_detail(r, pk):
    deleted, _ = CustomAgent.objects.filter(pk=pk, user=r.user).delete()
    if not deleted:
        return Response({'error': 'Custom agent not found.'}, status=404)
    return Response(status=204)


@extend_schema(methods=['GET'], responses=OpenApiTypes.OBJECT)
@extend_schema(methods=['POST'], request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@api_view(['GET', 'POST'])
def agent_executions(r):
    if r.method == 'GET':
        qs = AgentExecution.objects.prefetch_related('steps').filter(user=r.user).order_by('-created_at')[:30]
        return Response([_serialize_execution(ex) for ex in qs])

    slug = str(r.data.get('agent_slug', '')).strip()
    objective = str(r.data.get('objective', '')).strip()
    if not slug or not objective:
        return Response({'error': 'Select an agent and enter an objective.'}, status=400)
    ok_q, q_err, q_code = check_ai_quota_and_feature(r.user, 'feature_agents')
    if not ok_q:
        return Response({'error': q_err}, status=q_code)
    record_search_query(request=r, user=r.user, scope='agents', query_text=objective)
    try:
        ex = run_agent_workflow(
            user=r.user,
            slug=slug,
            objective=objective,
            provider=str(r.data.get('provider', 'auto')),
            model_id=str(r.data.get('model_id', '')),
            use_rag=bool(r.data.get('use_rag', False)),
            document_ids=r.data.get('document_ids') if isinstance(r.data.get('document_ids'), list) else None,
            require_confirmation=bool(r.data.get('require_confirmation', False)),
            confirmed=bool(r.data.get('confirmed', False)),
            target_language=str(r.data.get('target_language', 'auto')).strip() or 'auto',
            search_mode=str(r.data.get('search_mode', 'auto')).strip().lower() or 'auto',
        )
    except ValueError as e:
        return Response({'error': str(e)}, status=400)
    return Response(_serialize_execution(ex), status=201)


@extend_schema(request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@api_view(['POST'])
def agent_execution_confirm(r, pk):
    ex = AgentExecution.objects.prefetch_related('steps').filter(pk=pk, user=r.user).first()
    if not ex:
        return Response({'error': 'Execution not found.'}, status=404)
    if ex.status != 'awaiting_confirmation':
        return Response({'error': 'Execution is not awaiting confirmation.'}, status=400)
    updated = resume_agent_execution(
        ex,
        provider=str(r.data.get('provider', 'auto')),
        model_id=str(r.data.get('model_id', '')),
        target_language=str(r.data.get('target_language', '')).strip(),
    )
    return Response(_serialize_execution(updated))
