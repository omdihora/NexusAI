from concurrent.futures import ThreadPoolExecutor
from django.db.models import Q
from drf_spectacular.utils import OpenApiTypes, extend_schema
from rest_framework.decorators import api_view
from rest_framework.response import Response
from apps.analytics.telemetry import check_ai_quota_and_feature, record_search_query
from apps.prompts.models import FavoritePrompt, ModelComparison, PromptTemplate, SavedResponse
from services.ai_providers.providers import reply
from services.model_router.router import select_candidate_models
from services.multilingual import build_multilingual_instruction, resolve_language_context
from services.rag_engine.rag import retrieve_chunks
from services.web_search import UNIVERSAL_WEB_GROUNDING_INSTRUCTIONS, clean_llm_output_markup, run_web_search_sync

PROMPT_CATEGORIES = [
    'Programming',
    'AI and Machine Learning',
    'Education',
    'Research',
    'Productivity',
    'Business',
    'Marketing',
    'Social Media',
    'Interview Preparation',
    'Resume Writing',
    'Creative Writing',
]

SEED_PROMPTS = [
    ('Clean Code Reviewer', 'Programming', 'Review code for bugs, security risks, and maintainability.', 'Review the following code for correctness, security vulnerabilities, edge cases, and readability improvements. Suggest concrete refactored code:\n\n[Paste code here]'),
    ('System Architecture Designer', 'Programming', 'Design scalable full-stack architecture with tradeoffs.', 'Design a modular, secure architecture for [system name]. Include data models, API boundaries, failure modes, and tradeoff comparisons.'),
    ('ML Concept Breakdown', 'AI and Machine Learning', 'Explain machine learning concepts from first principles.', 'Explain [ML concept] from first principles using intuition, mathematical formulation, a Python example, and common pitfalls.'),
    ('RAG Evaluation Checklist', 'AI and Machine Learning', 'Evaluate retrieval quality, chunking, and grounding.', 'Create a practical evaluation rubric for a Retrieval-Augmented Generation pipeline covering chunk size, recall@k, hallucination checks, and prompt-injection defenses.'),
    ('Feynman Study Tutor', 'Education', 'Learn any complex topic in plain language with a quiz.', 'Teach me [topic] using the Feynman technique: simple explanation, concrete analogy, 3 self-test questions, and answer key.'),
    ('Literature Synthesis Matrix', 'Research', 'Structure findings and open questions cleanly.', 'Synthesize the provided research notes into: 1) Core thesis, 2) Key evidence, 3) Contradictions/gaps, 4) Next research questions. Do not invent citations.'),
    ('Weekly Deep-Work Planner', 'Productivity', 'Prioritize high-leverage tasks and time blocks.', 'Turn these goals and deadlines into a focused 5-day execution schedule with top 3 daily priorities and buffer blocks:\n\n[List goals]'),
    ('Executive Strategy Memo', 'Business', 'Write a concise decision memo with risks and metrics.', 'Draft a 1-page executive memo on [initiative] covering Problem, Options Considered, Recommended Path, Key Risks, and Success Metrics.'),
    ('Product Launch Positioning', 'Marketing', 'Craft clear value proposition and messaging pillars.', 'Create positioning messaging for [product]: target audience, pain point, differentiation, 3 value pillars, and FAQ objections.'),
    ('Technical Thread Writer', 'Social Media', 'Turn a technical insight into an engaging post series.', 'Transform these technical notes into a crisp 5-part educational post series without hype or fabricated metrics:\n\n[Notes]'),
    ('System Design Mock Interview', 'Interview Preparation', 'Practice a structured technical interview.', 'Act as a senior engineering interviewer. Ask me a system design question on [topic], wait for my response, and grade me on clarity, scalability, and tradeoffs.'),
    ('ATS Impact Bullet Rewriter', 'Resume Writing', 'Convert responsibilities into crisp outcome bullets.', 'Rewrite these resume bullets using strong action verbs and honest, measurable framing (do not invent numbers; mark placeholders where metrics are needed):\n\n[Bullets]'),
    ('Sci-Fi Scene Builder', 'Creative Writing', 'Generate vivid atmospheric scenes with sharp dialogue.', 'Write a short atmospheric scene set in [setting] focusing on sensory detail, subtext in dialogue, and pacing.'),
]


def _ensure_seed_prompts():
    if not PromptTemplate.objects.filter(is_system=True).exists():
        PromptTemplate.objects.bulk_create([
            PromptTemplate(
                title=title,
                category=cat,
                description=desc,
                content=content,
                is_system=True,
            )
            for title, cat, desc, content in SEED_PROMPTS
        ])


def _serialize_prompt(p: PromptTemplate, fav_ids: set[int]) -> dict:
    return {
        'id': p.id,
        'uuid': str(p.uuid),
        'title': p.title,
        'category': p.category,
        'description': p.description,
        'content': p.content,
        'is_system': p.is_system,
        'is_favorite': p.id in fav_ids,
        'created_at': p.created_at,
    }


@extend_schema(methods=['GET'], responses=OpenApiTypes.OBJECT)
@extend_schema(methods=['POST'], request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@api_view(['GET', 'POST'])
def prompts_list_create(r):
    _ensure_seed_prompts()
    if r.method == 'GET':
        q = str(r.query_params.get('q', '')).strip()
        cat = str(r.query_params.get('category', '')).strip()
        fav_only = r.query_params.get('favorites', 'false').lower() == 'true'
        fav_ids = set(FavoritePrompt.objects.filter(user=r.user).values_list('prompt_id', flat=True))
        qs = PromptTemplate.objects.filter(Q(is_system=True) | Q(user=r.user))
        if cat and cat != 'All':
            qs = qs.filter(category=cat)
        if q:
            qs = qs.filter(Q(title__icontains=q) | Q(description__icontains=q) | Q(content__icontains=q))
            record_search_query(request=r, user=r.user, scope='prompts', query_text=q)
        if fav_only:
            qs = qs.filter(id__in=fav_ids)
        qs = qs.order_by('is_system', '-created_at', 'id')
        return Response({
            'categories': PROMPT_CATEGORIES,
            'prompts': [_serialize_prompt(p, fav_ids) for p in qs],
        })

    title = str(r.data.get('title', '')).strip()[:140]
    category = str(r.data.get('category', 'Productivity')).strip()[:64]
    content = str(r.data.get('content', '')).strip()
    if not title or not content:
        return Response({'error': 'Title and prompt content are required.'}, status=400)
    p = PromptTemplate.objects.create(
        user=r.user,
        title=title,
        category=category if category in PROMPT_CATEGORIES else 'Productivity',
        description=str(r.data.get('description', '')).strip()[:280],
        content=content,
        is_system=False,
    )
    return Response(_serialize_prompt(p, set()), status=201)


@extend_schema(methods=['PATCH'], request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@extend_schema(methods=['DELETE'], responses=OpenApiTypes.OBJECT)
@api_view(['PATCH', 'DELETE'])
def prompt_detail(r, pk):
    p = PromptTemplate.objects.filter(pk=pk, user=r.user, is_system=False).first()
    if not p:
        return Response({'error': 'Custom prompt not found.'}, status=404)
    if r.method == 'DELETE':
        p.delete()
        return Response(status=204)
    for field in ('title', 'category', 'description', 'content'):
        if field in r.data:
            setattr(p, field, str(r.data[field]).strip())
    p.save()
    fav_ids = set(FavoritePrompt.objects.filter(user=r.user, prompt=p).values_list('prompt_id', flat=True))
    return Response(_serialize_prompt(p, fav_ids))


@extend_schema(request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@api_view(['POST'])
def prompt_favorite_toggle(r, pk):
    p = PromptTemplate.objects.filter(Q(is_system=True) | Q(user=r.user), pk=pk).first()
    if not p:
        return Response({'error': 'Prompt not found.'}, status=404)
    fav, created = FavoritePrompt.objects.get_or_create(user=r.user, prompt=p)
    if not created:
        fav.delete()
        return Response({'is_favorite': False})
    return Response({'is_favorite': True})


@extend_schema(methods=['GET'], responses=OpenApiTypes.OBJECT)
@extend_schema(methods=['POST'], request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@api_view(['GET', 'POST'])
def saved_responses_list_create(r):
    if r.method == 'GET':
        items = SavedResponse.objects.filter(user=r.user).order_by('-created_at')
        return Response([
            {
                'id': s.id,
                'uuid': str(s.uuid),
                'conversation_id': s.conversation_id,
                'title': s.title,
                'content': s.content,
                'model': s.model,
                'tags': s.tags,
                'created_at': s.created_at,
            }
            for s in items
        ])
    title = str(r.data.get('title', 'Saved response')).strip()[:160] or 'Saved response'
    content = str(r.data.get('content', '')).strip()
    if not content:
        return Response({'error': 'Content is required.'}, status=400)
    s = SavedResponse.objects.create(
        user=r.user,
        conversation_id=r.data.get('conversation_id'),
        title=title,
        content=content,
        model=str(r.data.get('model', ''))[:120],
        tags=r.data.get('tags') if isinstance(r.data.get('tags'), list) else [],
    )
    return Response({
        'id': s.id,
        'uuid': str(s.uuid),
        'title': s.title,
        'content': s.content,
        'model': s.model,
        'tags': s.tags,
        'created_at': s.created_at,
    }, status=201)


@extend_schema(responses=OpenApiTypes.OBJECT)
@api_view(['DELETE'])
def saved_response_detail(r, pk):
    deleted, _ = SavedResponse.objects.filter(pk=pk, user=r.user).delete()
    if not deleted:
        return Response({'error': 'Saved response not found.'}, status=404)
    return Response(status=204)


def _serialize_comparison(mc: ModelComparison) -> dict:
    return {
        'id': mc.id,
        'uuid': str(mc.uuid),
        'prompt': mc.prompt,
        'models': mc.models_json,
        'results': mc.results_json,
        'preferred_model': mc.preferred_model,
        'created_at': mc.created_at,
    }


@extend_schema(methods=['GET'], responses=OpenApiTypes.OBJECT)
@extend_schema(methods=['POST'], request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@api_view(['GET', 'POST'])
def arena_list_run(r):
    if r.method == 'GET':
        items = ModelComparison.objects.filter(user=r.user).order_by('-created_at')[:25]
        return Response([_serialize_comparison(m) for m in items])

    prompt = str(r.data.get('prompt', '')).strip()
    targets = r.data.get('targets', [])
    target_language = str(r.data.get('target_language', 'auto')).strip() or 'auto'
    if not prompt or not isinstance(targets, list) or not (2 <= len(targets) <= 3):
        return Response({'error': 'Enter a prompt and select 2 or 3 models to compare.'}, status=400)
    ok_q, q_err, q_code = check_ai_quota_and_feature(r.user, 'feature_arena')
    if not ok_q:
        return Response({'error': q_err}, status=q_code)
    record_search_query(request=r, user=r.user, scope='arena', query_text=prompt)
    saved_lang = getattr(getattr(r.user, 'profile', None), 'language', '') or 'en'
    lang_ctx = resolve_language_context(prompt, explicit_target_lang=target_language, user_saved_lang=saved_lang)
    sys_instruction = build_multilingual_instruction(lang_ctx)

    def _run_target(t):
        prov = str(t.get('provider', '')).strip()
        mid = str(t.get('model_id', '')).strip()
        label = f'{prov} · {mid}' if mid else prov
        try:
            res = reply(
                prov,
                [
                    {'role': 'system', 'content': sys_instruction},
                    {'role': 'user', 'content': prompt},
                ],
                model_id=mid or None,
                user=r.user,
                endpoint='arena',
                lang_meta=lang_ctx,
            )
            return {
                'provider': prov,
                'model_id': res['model'],
                'label': f"{prov} · {res['model']}",
                'ok': True,
                'content': res['content'],
                'duration_ms': res['duration_ms'],
                'token_count': res['token_count'],
                'rtl': lang_ctx['rtl'],
                'target_language': lang_ctx['target']['code'],
                'error': None,
            }
        except Exception as exc:
            return {
                'provider': prov,
                'model_id': mid,
                'label': label,
                'ok': False,
                'content': '',
                'duration_ms': 0,
                'token_count': 0,
                'error': str(exc),
            }

    with ThreadPoolExecutor(max_workers=3) as pool:
        results = list(pool.map(_run_target, targets))

    mc = ModelComparison.objects.create(
        user=r.user,
        prompt=prompt,
        models_json=targets,
        results_json=results,
    )
    return Response(_serialize_comparison(mc), status=201)


@extend_schema(methods=['PATCH'], request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@extend_schema(methods=['DELETE'], responses=OpenApiTypes.OBJECT)
@api_view(['PATCH', 'DELETE'])
def arena_detail(r, pk):
    mc = ModelComparison.objects.filter(pk=pk, user=r.user).first()
    if not mc:
        return Response({'error': 'Comparison not found.'}, status=404)
    if r.method == 'DELETE':
        mc.delete()
        return Response(status=204)
    mc.preferred_model = str(r.data.get('preferred_model', ''))[:120]
    mc.save(update_fields=['preferred_model'])
    return Response(_serialize_comparison(mc))


@extend_schema(request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@api_view(['POST'])
def research_run(r):
    topic = str(r.data.get('topic', '')).strip()
    sources = r.data.get('sources') if isinstance(r.data.get('sources'), list) else []
    use_kb = bool(r.data.get('use_knowledge_base', False))
    provider = str(r.data.get('provider', 'auto'))
    model_id = str(r.data.get('model_id', ''))
    target_language = str(r.data.get('target_language', 'auto')).strip() or 'auto'
    search_mode = str(r.data.get('search_mode', 'always')).strip().lower() or 'always'
    if search_mode not in ('auto', 'always', 'off'):
        search_mode = 'always'
    if not topic:
        return Response({'error': 'Enter a research question or topic.'}, status=400)
    ok_q, q_err, q_code = check_ai_quota_and_feature(r.user, 'feature_research')
    if not ok_q:
        return Response({'error': q_err}, status=q_code)
    record_search_query(request=r, user=r.user, scope='research', query_text=topic)
    saved_lang = getattr(getattr(r.user, 'profile', None), 'language', '') or 'en'
    lang_ctx = resolve_language_context(topic, explicit_target_lang=target_language, user_saved_lang=saved_lang)

    excerpts = []
    if use_kb:
        excerpts = retrieve_chunks(r.user, topic, top_k=5)
        if excerpts and not all(e['external_ai_consent'] for e in excerpts):
            return Response({
                'error': 'Grant external AI consent on your Knowledge Base documents before synthesizing them with an external provider.',
            }, status=400)

    web_bundle = run_web_search_sync(
        topic,
        user=r.user,
        search_mode=search_mode,
        selected_provider=provider,
        selected_model=model_id,
        has_documents=bool(excerpts),
    )

    source_lines = []
    for i, s in enumerate(sources[:10], 1):
        title = str(s.get('title', f'User Source {i}')).strip()
        url = str(s.get('url', '')).strip()
        notes = str(s.get('notes', '')).strip()
        if title or url or notes:
            source_lines.append(f'[User Source {i}] Title: {title} | URL: {url or "N/A"}\nNotes: {notes}')
    for j, ex in enumerate(excerpts, 1):
        source_lines.append(f"[KB Source {j}] {ex['filename']} (chunk #{ex['chunk_index']}): {ex['excerpt']}")

    blocks = []
    if web_bundle.get('context_prompt'):
        blocks.append(web_bundle['context_prompt'])
    if source_lines:
        blocks.append('User & Knowledge Base Sources:\n' + '\n\n'.join(source_lines))
    context_block = '\n\n'.join(blocks) if blocks else 'No external web results or user sources were retrieved for this query.'
    prompt = (
        f"Research Topic: {topic}\n\n"
        "Instructions: Produce a structured research report with sections: Executive Summary, Key Findings, Open Questions & Limitations, and Source Citations. "
        "CRITICAL RULE: Never fabricate URLs, DOIs, papers, or citations. Cite retrieved web sources using [1], [2] inline markers and only reference provided/retrieved sources.\n\n"
        f"{context_block}"
    )

    try:
        candidates = (
            select_candidate_models(topic, has_documents=bool(excerpts), lang_ctx=lang_ctx)
            if provider == 'auto'
            else [{'provider': provider, 'model_id': model_id}]
        )
        sys_msg = (
            'You are Nexus Research Workspace. Be rigorous, structured, and strictly truthful about citations.\n\n'
            + UNIVERSAL_WEB_GROUNDING_INSTRUCTIONS + '\n\n'
            + build_multilingual_instruction(lang_ctx, has_documents=bool(excerpts or source_lines or web_bundle.get('citations')))
        )
        res = None
        last_err = None
        for cand in candidates:
            try:
                res = reply(
                    cand['provider'],
                    [
                        {'role': 'system', 'content': sys_msg},
                        {'role': 'user', 'content': prompt},
                    ],
                    model_id=cand.get('model_id') or None,
                    user=r.user,
                    endpoint='research',
                    lang_meta=lang_ctx,
                )
                break
            except ValueError as exc:
                last_err = exc
        if res is None:
            raise last_err or ValueError('All configured free AI providers failed.')
        return Response({
            'report': clean_llm_output_markup(res['content']),
            'provider': res['provider'],
            'model': res['model'],
            'duration_ms': res['duration_ms'],
            'live_web_search_enabled': bool(web_bundle.get('used_search')),
            'search_mode': web_bundle.get('search_mode', search_mode),
            'queries_run': web_bundle.get('queries') or [],
            'providers_used': web_bundle.get('providers_used') or [],
            'citations': web_bundle.get('citations') or [],
            'rich_cards': web_bundle.get('rich_cards') or [],
            'kb_excerpts': excerpts,
            'language': {
                'detected': lang_ctx['detected'],
                'target': lang_ctx['target'],
                'is_translation': lang_ctx['is_translation'],
                'rtl': lang_ctx['rtl'],
            },
            'notice': 'Live web search is not enabled in this local environment; report is grounded in your provided sources and Knowledge Base.',
        })
    except ValueError as e:
        return Response({'error': str(e), 'live_web_search_enabled': False}, status=503)
