from drf_spectacular.utils import OpenApiTypes, extend_schema
from rest_framework.decorators import api_view, parser_classes
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response
from apps.analytics.telemetry import check_ai_quota_and_feature, record_activity_event, record_search_query
from apps.knowledge_base.models import KnowledgeDocument
from services.ai_providers.providers import reply
from services.model_router.router import select_candidate_models
from services.multilingual import build_multilingual_instruction, resolve_language_context
from services.rag_engine.rag import build_rag_prompt, index_document, retrieve_chunks


def _serialize_doc(d: KnowledgeDocument) -> dict:
    return {
        'id': d.id,
        'uuid': str(d.uuid),
        'filename': d.filename,
        'file_type': d.file_type,
        'file_size': d.file_size,
        'chunk_count': d.chunk_count,
        'status': d.status,
        'external_ai_consent': d.external_ai_consent,
        'created_at': d.created_at,
    }


@extend_schema(methods=['GET'], responses=OpenApiTypes.OBJECT)
@extend_schema(methods=['POST'], request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@api_view(['GET', 'POST'])
@parser_classes([MultiPartParser, FormParser, JSONParser])
def documents_list_upload(r):
    if r.method == 'GET':
        docs = KnowledgeDocument.objects.filter(user=r.user).order_by('-created_at')
        return Response([_serialize_doc(d) for d in docs])

    uploaded = r.FILES.get('file')
    if not uploaded:
        return Response({'error': 'Attach a file (PDF, TXT, DOCX, CSV, JSON, or MD).'}, status=400)
    consent = str(r.data.get('external_ai_consent', 'false')).lower() in ('true', '1', 'yes')
    try:
        doc = index_document(r.user, uploaded.name, uploaded.read(), external_ai_consent=consent)
        record_activity_event(
            request=r,
            user=r.user,
            category='file',
            action='knowledge.upload',
            feature='knowledge_base',
            status='success',
            status_code=201,
            metadata={'filename': doc.filename, 'file_type': doc.file_type, 'file_size': doc.file_size, 'chunk_count': doc.chunk_count},
        )
    except ValueError as e:
        return Response({'error': str(e)}, status=400)
    except Exception:
        return Response({'error': 'Failed to parse and index the uploaded document.'}, status=400)
    return Response(_serialize_doc(doc), status=201)


@extend_schema(methods=['PATCH'], request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@extend_schema(methods=['DELETE'], responses=OpenApiTypes.OBJECT)
@api_view(['PATCH', 'DELETE'])
def document_detail(r, pk):
    doc = KnowledgeDocument.objects.filter(pk=pk, user=r.user).first()
    if not doc:
        return Response({'error': 'Document not found.'}, status=404)
    if r.method == 'DELETE':
        doc.delete()
        return Response(status=204)
    if 'external_ai_consent' in r.data:
        doc.external_ai_consent = bool(r.data['external_ai_consent'])
        doc.save(update_fields=['external_ai_consent'])
    return Response(_serialize_doc(doc))


@extend_schema(request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@api_view(['POST'])
def rag_query(r):
    ok_q, q_err, q_code = check_ai_quota_and_feature(r.user, 'feature_knowledge')
    if not ok_q:
        return Response({'error': q_err}, status=q_code)
    query = str(r.data.get('query', '')).strip()
    if not query:
        return Response({'error': 'Enter a question to search your Knowledge Base.'}, status=400)
    record_search_query(request=r, user=r.user, scope='knowledge_rag', query_text=query)
    doc_ids = r.data.get('document_ids') if isinstance(r.data.get('document_ids'), list) else None
    excerpts = retrieve_chunks(r.user, query, document_ids=doc_ids, top_k=5)
    generate_answer = bool(r.data.get('generate_answer', True))

    if not excerpts:
        return Response({
            'excerpts': [],
            'answer': None,
            'notice': 'No matching document excerpts found in your Knowledge Base.',
        })

    if not generate_answer:
        return Response({'excerpts': excerpts, 'answer': None})

    unconsented = [e['filename'] for e in excerpts if not e['external_ai_consent']]
    if unconsented:
        return Response({
            'excerpts': excerpts,
            'answer': None,
            'consent_required': True,
            'notice': f"Local excerpts retrieved, but external AI synthesis was skipped because you have not granted external AI consent for: {', '.join(sorted(set(unconsented)))}.",
        })

    provider = str(r.data.get('provider', 'auto'))
    model_id = str(r.data.get('model_id', ''))
    target_language = str(r.data.get('target_language', 'auto')).strip() or 'auto'
    saved_lang = getattr(getattr(r.user, 'profile', None), 'language', '') or 'en'
    lang_ctx = resolve_language_context(query, explicit_target_lang=target_language, user_saved_lang=saved_lang)
    try:
        candidates = (
            select_candidate_models(query, has_documents=True, lang_ctx=lang_ctx)
            if provider == 'auto'
            else [{'provider': provider, 'model_id': model_id}]
        )
        prompt = build_rag_prompt(query, excerpts)
        sys_msg = (
            'You are Nexus Knowledge Assistant. Cite retrieved sources accurately.\n\n'
            + build_multilingual_instruction(lang_ctx, has_documents=True)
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
                    endpoint='rag_query',
                    lang_meta=lang_ctx,
                )
                break
            except ValueError as exc:
                last_err = exc
        if res is None:
            raise last_err or ValueError('All configured free AI providers failed.')
        return Response({
            'excerpts': excerpts,
            'answer': res['content'],
            'provider': res['provider'],
            'model': res['model'],
            'duration_ms': res['duration_ms'],
            'language': {
                'detected': lang_ctx['detected'],
                'target': lang_ctx['target'],
                'is_translation': lang_ctx['is_translation'],
                'rtl': lang_ctx['rtl'],
            },
        })
    except ValueError as e:
        return Response({
            'excerpts': excerpts,
            'answer': None,
            'error': str(e),
        }, status=503)
