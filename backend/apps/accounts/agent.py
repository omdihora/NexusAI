"""Authenticated workflow checkpoints and constrained action proposals."""
import json
import os
from datetime import timedelta

import httpx
from django.db import transaction
from django.shortcuts import get_object_or_404
from django.urls import path
from django.utils import timezone
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from apps.interviews.services.question_bank import VALID_CATEGORY_IDS
from apps.interviews.views import create_interview_session
from .models import AgentWorkflow
from .voice import MODEL_DESTINATIONS

FIELDS = {
    'interviewType': sorted(VALID_CATEGORY_IDS),
    'questionCount': [5, 10, 15, 20],
    'difficulty': ['beginner', 'intermediate', 'advanced', 'adaptive'],
    'securityMode': ['practice', 'standard', 'strict'],
    'language': ['en-IN','en-US','en-GB','hi-IN','gu-IN','mr-IN','ta-IN','te-IN','bn-IN','fr-FR','de-DE','es-ES'],
    'durationMinutes': [5, 10, 15, 20, 30, 45, 60],
}
REQUIRED = list(FIELDS)[:4]
FORM_FIELDS = {'research': 'topic', 'arena': 'prompt', 'chat': 'draft', 'knowledge': 'query',
               'agents': 'objective', 'prompts': 'search', 'saved': 'search', 'workspace': 'search'}


def validate(values):
    if not isinstance(values, dict) or any(k not in FIELDS or v not in FIELDS[k] for k, v in values.items()):
        raise serializers.ValidationError({'error': 'Unsupported interview field or value.'})
    return values


def serialize(row):
    return {'id': str(row.id), 'kind': row.kind, 'status': row.status, 'values': row.values,
            'pendingField': row.pending_field, 'expires': row.expires, 'updated': row.updated}


def owned(request):
    rows = AgentWorkflow.objects.filter(user=request.user)
    rows.filter(status='pending', expires__lte=timezone.now()).update(status='expired', values={})
    return rows


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def workflows(request, pk=None):
    rows = owned(request)
    if pk:
        return Response(serialize(get_object_or_404(rows, pk=pk)))
    return Response([serialize(r) for r in rows.filter(status='pending').order_by('-updated')[:5]])


@api_view(['POST'])
@permission_classes([IsAuthenticated])
@transaction.atomic
def checkpoint(request, pk=None):
    rows = owned(request).select_for_update()
    if pk:
        row = get_object_or_404(rows, pk=pk)
        if row.status != 'pending':
            return Response({'error': 'Workflow is no longer pending.'}, status=409)
        row.status = 'cancelled'
        row.values = {}
    else:
        values = validate(request.data.get('values'))
        if request.data.get('id'):
            uid = serializers.UUIDField().run_validation(request.data['id'])
            row = get_object_or_404(rows, pk=uid)
            if row.status != 'pending':
                return Response({'error': 'This draft has ended. Start again.'}, status=409)
        else:
            row = AgentWorkflow(user=request.user)
        row.values = values
        row.expires = timezone.now() + timedelta(minutes=20)
    row.pending_field = next((k for k in REQUIRED if k not in row.values), '') if not pk else ''
    row.save()
    return Response(serialize(row))


@api_view(['POST'])
@permission_classes([IsAuthenticated])
@transaction.atomic
def execute(request):
    uid = serializers.UUIDField().run_validation(request.data.get('workflow_id'))
    row = get_object_or_404(owned(request).select_for_update(), pk=uid)
    if row.status != 'pending' or row.pending_field:
        return Response({'error': 'Workflow is incomplete or already submitted.'}, status=409)
    keys = ['interview_type', 'question_count', 'difficulty', 'security_mode', 'language', 'duration_minutes']
    actual = validate({k: request.data.get(dest) for k, dest in zip(FIELDS, keys)})
    if any(actual[k] != v for k, v in row.values.items()):
        return Response({'error': 'Review the edited fields and confirm again.'}, status=409)
    consents = request.data.get('consents')
    if request.data.get('reviewed') is not True or not isinstance(consents, dict):
        return Response({'error': 'Review the form before starting.'}, status=400)
    if actual['securityMode'] in ('strict', 'standard') and request.data.get('practice_mode') in ('audio_only', 'text'):
        return Response({'error': 'Monitored interviews require video.'}, status=400)
    if actual['securityMode'] in ('strict', 'standard') and not all(
            consents.get(k) is True for k in ('camera', 'microphone', 'video_analysis', 'security_consent')):
        return Response({'error': 'This monitoring mode requires camera, audio and monitoring consent.'}, status=400)
    accommodations = request.data.get('accommodations', {})
    if (not isinstance(accommodations, dict) or request.data.get('recording_enabled')
            or accommodations.get('verifyVoice') or consents.get('recording')):
        return Response({'error': 'Use manual setup for recording or voice verification.'}, status=400)
    response = create_interview_session(request)
    if response.status_code == 201:
        row.status = 'completed'
        row.completed = timezone.now()
        row.session_id = response.data['session_id']
        row.save()
    return response


def propose(text):
    schema = {k: {'type': 'integer' if isinstance(v[0], int) else 'string', 'enum': v}
              for k, v in FIELDS.items()}
    functions = [
        {'name':'prepare_interview','description':'Fill explicitly requested interview fields. Never infer consent or security.',
         'parameters':{'type':'object','properties':schema}},
        {'name':'prepare_form', 'description':'Prepare a requested search, draft, research topic, comparison prompt or agent objective. Never submit.',
         'parameters':{'type':'object','properties':{
             'page':{'type':'string','enum':sorted(FORM_FIELDS)}, 'value':{'type':'string'}},
             'required':['page','value']}},
        {'name':'navigate','description':'Open a page', 'parameters':{'type':'object',
         'properties':{'action':{'type':'string','enum':sorted(MODEL_DESTINATIONS)}},'required':['action']}},
    ]
    prompt = ('Propose one action only for an explicit request. Never claim success, invent fields, '
              'or execute operations. For other requests reply concisely in 1 to 3 short spoken sentences in plain text.')
    # 1. Gemini (verified working models first — gemini-2.5-flash-lite returns 404 on this key)
    gem_key = os.getenv('GEMINI_API_KEY')
    if gem_key and os.getenv('CONFIRM_GEMINI_FREE','').lower() == 'true':
        from google import genai
        from google.genai import types
        tools = types.Tool(function_declarations=[types.FunctionDeclaration(
            name=f['name'], description=f['description'], parameters_json_schema=f['parameters']) for f in functions])
        with genai.Client(api_key=gem_key, http_options=types.HttpOptions(timeout=7000)) as client:
            for mid in ('gemini-3.5-flash-lite', 'gemini-2.5-flash'):
                try:
                    result = client.models.generate_content(
                        model=mid,
                        contents=text,
                        config=types.GenerateContentConfig(
                            system_instruction=prompt,
                            tools=[tools],
                            max_output_tokens=220,
                            temperature=0.3,
                            automatic_function_calling=types.AutomaticFunctionCallingConfig(disable=True),
                        ),
                    )
                    if result.function_calls:
                        call = result.function_calls[0]
                        return call.name, dict(call.args or {})
                    if (result.text or '').strip():
                        return 'answer', result.text.strip()
                except Exception:
                    continue
    # 2. Fast Groq fallback (~0.3-0.8s latency)
    groq_key = os.getenv('GROQ_API_KEY')
    if groq_key and os.getenv('CONFIRM_GROQ_FREE', '').lower() == 'true':
        try:
            gr = httpx.post(
                'https://api.groq.com/openai/v1/chat/completions',
                timeout=8,
                headers={'Authorization': 'Bearer ' + groq_key},
                json={
                    'model': 'qwen/qwen3.8-27b',
                    'max_tokens': 220,
                    'temperature': 0.3,
                    'messages': [{'role': 'system', 'content': prompt}, {'role': 'user', 'content': text}],
                    'tools': [{'type': 'function', 'function': f} for f in functions],
                },
            )
            gr.raise_for_status()
            msg = gr.json()['choices'][0]['message']
            if msg.get('tool_calls'):
                fn = msg['tool_calls'][0]['function']
                return fn['name'], json.loads(fn['arguments'])
            if (msg.get('content') or '').strip():
                return 'answer', msg['content'].strip()
        except Exception:
            pass
    # 3. OpenRouter free fallback
    key = os.getenv('OPENROUTER_API_KEY')
    if not key:
        raise RuntimeError
    res = httpx.post('https://openrouter.ai/api/v1/chat/completions', timeout=10,
        headers={'Authorization':'Bearer '+key}, json={'model':'openrouter/free',
        'max_tokens': 220,
        'messages':[{'role':'system','content':prompt},{'role':'user','content':text}],
        'tools':[{'type':'function','function':f} for f in functions]})
    res.raise_for_status()
    message = res.json()['choices'][0]['message']
    if message.get('tool_calls'):
        fn = message['tool_calls'][0]['function']
        return fn['name'], json.loads(fn['arguments'])
    return 'answer', message.get('content')


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def interpret(request):
    text = serializers.CharField(max_length=1600).run_validation(request.data.get('transcript'))
    try:
        name, args = propose(text)
    except Exception:
        return Response({'error':'Planning unavailable or quota exhausted. Try a direct command.'}, status=503)
    if name == 'prepare_form' and isinstance(args, dict) and set(args) == {'page', 'value'}:
        page, value = args['page'], args['value']
        if isinstance(page, str) and page in FORM_FIELDS and isinstance(value, str) and 0 < len(value.strip()) <= 1600:
            return Response({'workflow':'form','page':page,'field':FORM_FIELDS[page],'value':value.strip()})
    if name == 'prepare_interview':
        values = validate(args)
        return Response({'workflow':'interview','values':values,
                         'steps':['open','fill','resolve','review','start']})
    if name == 'navigate' and isinstance(args, dict) and set(args)=={'action'} and isinstance(
            args['action'], str) and args['action'] in MODEL_DESTINATIONS:
        return Response({'type':'ACTION','action':args['action'],'parameters':{}})
    if name == 'answer' and isinstance(args,str) and args.strip():
        return Response({'type':'CONVERSATION','response':args[:2000]})
    return Response({'error':'Unsupported action proposal.'},status=400)


@api_view(['GET', 'PUT', 'DELETE'])
@permission_classes([IsAuthenticated])
def usual(request):
    from apps.assistant.models import UserPreference
    from services.assistant_intelligence.memory import get_or_create_consent
    key = 'voice_interview_defaults'
    rows = UserPreference.objects.filter(user=request.user, key=key)
    if request.method == 'DELETE':
        rows.delete()
        return Response({})
    if not get_or_create_consent(request.user).memory_enabled:
        return Response({'error': 'Assistant memory is disabled.'}, status=403)
    if request.method == 'PUT':
        fields = validate(request.data.get('values'))
        if 'securityMode' in fields:
            return Response({'error': 'Choose monitoring for each interview.'}, status=400)
        UserPreference.objects.update_or_create(user=request.user, key=key,
            defaults={'value': json.dumps(fields), 'category': 'interview'})
        return Response(fields)
    row = rows.first()
    return Response(validate(json.loads(row.value)) if row else {})


urlpatterns = [
    path('preferences/', usual),
    path('interpret/', interpret), path('plan/', interpret),
    path('resolve-field/', checkpoint), path('execute/', execute),
    path('workflows/', workflows), path('workflows/<uuid:pk>/', workflows),
    path('workflows/<uuid:pk>/cancel/', checkpoint),
]
