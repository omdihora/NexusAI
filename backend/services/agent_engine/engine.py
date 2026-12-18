import time
from django.db import transaction
from apps.agents.models import CustomAgent, AgentExecution, AgentExecutionStep
from services.ai_providers.providers import reply
from services.model_router.router import select_candidate_models
from services.multilingual import resolve_language_context, build_multilingual_instruction
from services.rag_engine.rag import retrieve_chunks, build_rag_prompt
from services.web_search import UNIVERSAL_WEB_GROUNDING_INSTRUCTIONS, clean_llm_output_markup, run_web_search_sync

PREDEFINED_AGENTS = [
    {
        'slug': 'coding-agent',
        'name': 'Coding Agent',
        'icon': 'Code2',
        'description': 'Writes clean, production-grade code, debugs errors, and checks latest docs or package versions online.',
        'system_prompt': 'You are the Nexus Coding Agent. Provide clear, secure, well-structured code with edge-case handling, concise tests, and verified package/API details when web results are attached.',
        'supported_tools': ['structured_plan', 'code_review', 'rag_search', 'web_search', 'url_reader'],
        'default_temperature': 0.3,
    },
    {
        'slug': 'research-agent',
        'name': 'Research Agent',
        'icon': 'Search',
        'description': 'Researches live web sources & documents, verifies claims across domains, and highlights gaps honestly.',
        'system_prompt': 'You are the Nexus Research Agent. Synthesize live retrieved web sources and documents rigorously with numbered citations [1], [2], and never fabricate URLs or stats.',
        'supported_tools': ['structured_plan', 'web_search', 'url_reader', 'rag_search', 'synthesis'],
        'default_temperature': 0.4,
    },
    {
        'slug': 'data-analysis-agent',
        'name': 'Data Analysis Agent',
        'icon': 'BarChart3',
        'description': 'Analyzes CSV/JSON datasets, live market/numeric figures, trends, and statistical takeaways.',
        'system_prompt': 'You are the Nexus Data Analysis Agent. Explain quantitative findings, anomalies, and actionable insights clearly using verified data.',
        'supported_tools': ['structured_plan', 'rag_search', 'web_search', 'metric_summary'],
        'default_temperature': 0.3,
    },
    {
        'slug': 'study-assistant',
        'name': 'Study Assistant',
        'icon': 'GraduationCap',
        'description': 'Teaches concepts step-by-step with analogies, practice quizzes, flashcards, and current exam/syllabus updates.',
        'system_prompt': 'You are the Nexus Study Assistant. Adapt explanations to the learner level and include self-check questions.',
        'supported_tools': ['structured_plan', 'rag_search', 'web_search', 'quiz_generator'],
        'default_temperature': 0.6,
    },
    {
        'slug': 'resume-builder',
        'name': 'Resume Builder',
        'icon': 'FileUser',
        'description': 'Crafts ATS-friendly impact bullets, summaries, cover letters, and tracks current hiring trends.',
        'system_prompt': 'You are the Nexus Resume Builder. Use measurable impact framing without inventing credentials or experience.',
        'supported_tools': ['structured_plan', 'rag_search', 'web_search', 'draft_outline'],
        'default_temperature': 0.5,
    },
    {
        'slug': 'interview-prep-agent',
        'name': 'Interview Prep Agent',
        'icon': 'Briefcase',
        'description': 'Runs technical & behavioral mock interviews with structured rubric feedback and current company insights.',
        'system_prompt': 'You are the Nexus Interview Preparation Agent. Give realistic interview questions, STAR feedback, and coding hints.',
        'supported_tools': ['structured_plan', 'web_search', 'rubric_eval'],
        'default_temperature': 0.5,
    },
    {
        'slug': 'content-writing-agent',
        'name': 'Content Writing Agent',
        'icon': 'PenTool',
        'description': 'Drafts articles, technical documentation, product copy, and fact-checked communications.',
        'system_prompt': 'You are the Nexus Content Writing Agent. Write crisp, engaging, fact-checked prose without fluff.',
        'supported_tools': ['structured_plan', 'web_search', 'url_reader', 'draft_outline'],
        'default_temperature': 0.7,
    },
    {
        'slug': 'business-assistant',
        'name': 'Business Assistant',
        'icon': 'Building2',
        'description': 'Supports strategy memos, market/competitor lookups, SWOT analyses, OKRs, and executive summaries.',
        'system_prompt': 'You are the Nexus Business Assistant. Deliver concise, decision-oriented executive memos grounded in verified facts.',
        'supported_tools': ['structured_plan', 'web_search', 'swot_matrix'],
        'default_temperature': 0.5,
    },
    {
        'slug': 'project-planning-agent',
        'name': 'Project Planning Agent',
        'icon': 'Kanban',
        'description': 'Turns goals into phased roadmaps, milestones, risk registers, and verified tool recommendations.',
        'system_prompt': 'You are the Nexus Project Planning Agent. Break initiatives into concrete milestones, dependencies, and mitigations.',
        'supported_tools': ['structured_plan', 'web_search', 'milestone_planner'],
        'default_temperature': 0.4,
    },
    {
        'slug': 'document-analysis-agent',
        'name': 'Document Analysis Agent',
        'icon': 'FileSearch',
        'description': 'Extracts key clauses, obligations, summaries, and cross-checks public URLs or policies.',
        'system_prompt': 'You are the Nexus Document Analysis Agent. Ground every claim in provided document excerpts and web citations while flagging ambiguities.',
        'supported_tools': ['structured_plan', 'rag_search', 'web_search', 'url_reader'],
        'default_temperature': 0.2,
    },
]

PREDEFINED_BY_SLUG = {a['slug']: a for a in PREDEFINED_AGENTS}


def get_agent_spec(user, slug: str) -> dict:
    if slug in PREDEFINED_BY_SLUG:
        return {**PREDEFINED_BY_SLUG[slug], 'is_custom': False, 'provider': 'auto', 'model_id': '', 'max_tokens': 1024}
    custom = CustomAgent.objects.filter(user=user, slug=slug).first()
    if custom:
        return {
            'slug': custom.slug,
            'name': custom.name,
            'icon': custom.icon,
            'description': custom.description,
            'system_prompt': custom.system_prompt + (f'\n\nAdditional instructions:\n{custom.instructions}' if custom.instructions else ''),
            'supported_tools': custom.enabled_tools or ['structured_plan'],
            'default_temperature': custom.temperature,
            'provider': custom.provider,
            'model_id': custom.model_id,
            'max_tokens': custom.max_tokens,
            'is_custom': True,
            'custom_obj': custom,
        }
    raise ValueError('Agent not found.')


def run_agent_workflow(
    user,
    slug: str,
    objective: str,
    provider: str = 'auto',
    model_id: str = '',
    use_rag: bool = False,
    document_ids: list[int] | None = None,
    require_confirmation: bool = False,
    confirmed: bool = False,
    target_language: str = 'auto',
    search_mode: str = 'auto',
) -> AgentExecution:
    spec = get_agent_spec(user, slug)
    t0 = time.monotonic()
    saved_lang = ''
    try:
        saved_lang = getattr(getattr(user, 'profile', None), 'language', '') or ''
    except Exception:
        pass
    lang_ctx = resolve_language_context(objective, explicit_target_lang=target_language or 'auto', user_saved_lang=saved_lang or 'en')

    plan = [
        {'step': 1, 'title': 'Analyze objective & constraints', 'tool': 'structured_plan'},
        {'step': 2, 'title': 'Retrieve workspace knowledge & live web sources' if use_rag else 'Check live internet search & context tools', 'tool': 'rag_web_search' if use_rag else 'web_search'},
        {'step': 3, 'title': 'Confirm external action parameters' if require_confirmation else 'Execute AI synthesis & validation', 'tool': 'confirmation_gate' if require_confirmation else 'llm_synthesis'},
        {'step': 4, 'title': 'Validate output & format final response', 'tool': 'validator'},
    ]

    with transaction.atomic():
        execution = AgentExecution.objects.create(
            user=user,
            agent_slug=spec['slug'],
            custom_agent=spec.get('custom_obj'),
            objective=objective,
            plan=plan,
            status='running',
        )

        # Step 1: Objective analysis
        AgentExecutionStep.objects.create(
            execution=execution,
            step_number=1,
            title=plan[0]['title'],
            tool_name='structured_plan',
            status='completed',
            input_data={'objective': objective[:500]},
            output_data={
                'agent': spec['name'],
                'plan_steps': len(plan),
                'detected_language': lang_ctx['detected']['code'],
                'target_language': lang_ctx['target']['code'],
                'explicit_target_language': target_language or 'auto',
                'search_mode': search_mode or 'auto',
            },
        )

        # Step 2: Permitted tool execution (RAG + Real-Time Web Search)
        excerpts = []
        if use_rag:
            excerpts = retrieve_chunks(user, objective, document_ids=document_ids, top_k=4)
            if excerpts and not all(e['external_ai_consent'] for e in excerpts):
                execution.status = 'failed'
                execution.error_message = 'External AI consent is required on uploaded documents before sending excerpts to an AI provider.'
                execution.save(update_fields=['status', 'error_message', 'updated_at'])
                AgentExecutionStep.objects.create(
                    execution=execution,
                    step_number=2,
                    title=plan[1]['title'],
                    tool_name='rag_search',
                    status='failed',
                    output_data={'error': execution.error_message},
                )
                return execution

        eff_search_mode = search_mode if search_mode in ('auto', 'always', 'off') else 'auto'
        if spec.get('slug') == 'research-agent' and eff_search_mode == 'auto':
            eff_search_mode = 'always'
        web_bundle = run_web_search_sync(
            objective,
            user=user,
            search_mode=eff_search_mode,
            selected_provider=provider,
            selected_model=model_id,
            has_documents=bool(excerpts),
        )

        AgentExecutionStep.objects.create(
            execution=execution,
            step_number=2,
            title=plan[1]['title'],
            tool_name=plan[1]['tool'],
            status='completed',
            output_data={
                'retrieved_excerpts': len(excerpts),
                'web_search_used': bool(web_bundle.get('used_search')),
                'web_sources': len(web_bundle.get('citations') or []),
                'providers_used': web_bundle.get('providers_used') or [],
                'queries': web_bundle.get('queries') or [],
                'citations': web_bundle.get('citations') or [],
                'rich_cards': web_bundle.get('rich_cards') or [],
            },
        )

        # Optional confirmation gate for consequential actions
        if require_confirmation and not confirmed:
            AgentExecutionStep.objects.create(
                execution=execution,
                step_number=3,
                title=plan[2]['title'],
                tool_name='confirmation_gate',
                status='awaiting_confirmation',
                requires_confirmation=True,
                confirmed=False,
                output_data={'message': 'User confirmation required before running external AI synthesis.'},
            )
            execution.status = 'awaiting_confirmation'
            execution.save(update_fields=['status', 'updated_at'])
            return execution

    return _complete_agent_execution(
        execution, spec, objective, excerpts, provider, model_id, t0, lang_ctx=lang_ctx, web_bundle=web_bundle,
    )


def resume_agent_execution(execution: AgentExecution, provider: str = 'auto', model_id: str = '', target_language: str = '') -> AgentExecution:
    spec = get_agent_spec(execution.user, execution.agent_slug)
    step1 = execution.steps.filter(step_number=1).first()
    explicit_lang = target_language or ((step1.output_data or {}).get('explicit_target_language') if step1 else 'auto') or 'auto'
    s_mode = ((step1.output_data or {}).get('search_mode') if step1 else 'auto') or 'auto'
    saved_lang = ''
    try:
        saved_lang = getattr(getattr(execution.user, 'profile', None), 'language', '') or ''
    except Exception:
        pass
    lang_ctx = resolve_language_context(execution.objective, explicit_target_lang=explicit_lang, user_saved_lang=saved_lang or 'en')
    step3 = execution.steps.filter(step_number=3).first()
    if step3:
        step3.confirmed = True
        step3.status = 'completed'
        step3.save(update_fields=['confirmed', 'status'])
    execution.status = 'running'
    execution.save(update_fields=['status', 'updated_at'])
    web_bundle = run_web_search_sync(
        execution.objective,
        user=execution.user,
        search_mode=s_mode,
        selected_provider=provider,
        selected_model=model_id,
    )
    return _complete_agent_execution(
        execution, spec, execution.objective, [], provider, model_id, time.monotonic(), lang_ctx=lang_ctx, web_bundle=web_bundle,
    )


def _complete_agent_execution(
    execution: AgentExecution,
    spec: dict,
    objective: str,
    excerpts: list[dict],
    provider: str,
    model_id: str,
    t0: float,
    lang_ctx: dict | None = None,
    web_bundle: dict | None = None,
) -> AgentExecution:
    if lang_ctx is None:
        lang_ctx = resolve_language_context(objective, explicit_target_lang='auto', user_saved_lang='en')
    chosen_provider = provider if provider != 'auto' else spec.get('provider', 'auto')
    chosen_model = model_id or spec.get('model_id', '')
    try:
        candidates = (
            select_candidate_models(objective, has_documents=bool(excerpts), lang_ctx=lang_ctx)
            if chosen_provider == 'auto'
            else [{'provider': chosen_provider, 'model_id': chosen_model}]
        )
        prompt_text = build_rag_prompt(objective, excerpts) if excerpts else objective
        try:
            from services.assistant_intelligence import build_assistant_persona_prompt, execute_natural_language_assistant_tools
            persona_block, _ = build_assistant_persona_prompt(execution.user, objective)
            asst_res = execute_natural_language_assistant_tools(execution.user, objective)
            if asst_res.get('tool_context'):
                prompt_text = f"{asst_res['tool_context']}\n\n{prompt_text}"
        except Exception:
            persona_block = ''
        if web_bundle and web_bundle.get('context_prompt'):
            prompt_text = f"{web_bundle['context_prompt']}\n\nUser objective:\n{prompt_text}"
        multilingual_rule = build_multilingual_instruction(lang_ctx, has_documents=bool(excerpts))
        system_content = f"{spec['system_prompt']}\n\n{persona_block}\n\n{UNIVERSAL_WEB_GROUNDING_INSTRUCTIONS}\n\n{multilingual_rule}".strip()
        messages = [
            {'role': 'system', 'content': system_content},
            {'role': 'user', 'content': prompt_text},
        ]
        result = None
        last_err = None
        for idx, cand in enumerate(candidates):
            try:
                result = reply(
                    cand['provider'],
                    messages,
                    model_id=cand.get('model_id') or None,
                    temperature=spec.get('default_temperature', 0.5),
                    max_tokens=spec.get('max_tokens', 1024),
                    user=execution.user,
                    endpoint='agent_execute',
                    lang_meta=lang_ctx,
                )
                if idx > 0:
                    result['fallback_used'] = True
                break
            except ValueError as err:
                last_err = err
        if result is None:
            raise last_err or ValueError('All configured free AI providers failed.')
        AgentExecutionStep.objects.update_or_create(
            execution=execution,
            step_number=3,
            defaults={
                'title': 'Execute AI synthesis & validation',
                'tool_name': 'llm_synthesis',
                'status': 'completed',
                'output_data': {
                    'provider': result['provider'],
                    'model': result['model'],
                    'duration_ms': result['duration_ms'],
                    'detected_language': lang_ctx['detected']['code'],
                    'target_language': lang_ctx['target']['code'],
                    'target_language_name': lang_ctx['target']['name'],
                    'rtl': lang_ctx['rtl'],
                    'fallback_used': bool(result.get('fallback_used')),
                },
            },
        )
        AgentExecutionStep.objects.update_or_create(
            execution=execution,
            step_number=4,
            defaults={
                'title': 'Validate output & format final response',
                'tool_name': 'validator',
                'status': 'completed',
                'output_data': {
                    'verified_length': len(result['content']),
                    'target_language': lang_ctx['target']['code'],
                    'rtl': lang_ctx['rtl'],
                },
            },
        )
        execution.status = 'completed'
        execution.final_response = clean_llm_output_markup(result['content'])
        execution.duration_ms = int((time.monotonic() - t0) * 1000)
        execution.save(update_fields=['status', 'final_response', 'duration_ms', 'updated_at'])
    except Exception as exc:
        execution.status = 'failed'
        execution.error_message = str(exc)
        execution.duration_ms = int((time.monotonic() - t0) * 1000)
        execution.save(update_fields=['status', 'error_message', 'duration_ms', 'updated_at'])
        AgentExecutionStep.objects.update_or_create(
            execution=execution,
            step_number=3,
            defaults={
                'title': 'Execute AI synthesis & validation',
                'tool_name': 'llm_synthesis',
                'status': 'failed',
                'output_data': {'error': str(exc)},
            },
        )
    return execution
