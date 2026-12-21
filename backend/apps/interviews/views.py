import io
import json
import os
from django.db import transaction
from django.http import StreamingHttpResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status
from rest_framework.decorators import api_view, parser_classes, permission_classes
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from .models import (
    InterviewAnswer,
    InterviewCoachingEvent,
    InterviewQuestion,
    InterviewRecordingMeta,
    InterviewReport,
    InterviewSecurityIncident,
    InterviewSession,
    LiveConversationMessage,
    LiveConversationSession,
)
from .serializers import (
    CoachingEventSerializer,
    CreateInterviewSerializer,
    MetricsSyncSerializer,
    SkipQuestionSerializer,
    SubmitAnswerSerializer,
)
from .services.evaluator import evaluate_interview_answer
from .services.interviewer import generate_next_interview_question
from .services.question_bank import INTERVIEW_CATEGORIES
from .services.report_generator import build_interview_report, build_progress_analytics
from .services.scoring import aggregate_session_scores


def _serialize_session(s: InterviewSession, include_questions: bool = False) -> dict:
    data = {
        'id': str(s.id),
        'interview_type': s.interview_type,
        'target_role': s.target_role,
        'target_company': s.target_company,
        'experience_level': s.experience_level,
        'difficulty': s.difficulty,
        'practice_mode': s.practice_mode,
        'language': s.language,
        'status': s.status,
        'question_count': s.question_count,
        'duration_minutes': s.duration_minutes,
        'duration_seconds': s.duration_seconds,
        'overall_score': s.overall_score,
        'score_coverage': s.score_coverage,
        'rubric_version': s.rubric_version,
        'preferences': s.preferences or {},
        'consents': s.consents or {},
        'security_mode': s.security_mode,
        'warning_count': s.warning_count,
        'termination_reason': s.termination_reason,
        'terminated_at': s.terminated_at.isoformat() if s.terminated_at else None,
        'accommodations': s.accommodations or {},
        'has_report': hasattr(s, 'report'),
        'has_recording': hasattr(s, 'recording_meta'),
        'created_at': s.created_at.isoformat() if s.created_at else None,
        'started_at': s.started_at.isoformat() if s.started_at else None,
        'completed_at': s.completed_at.isoformat() if s.completed_at else None,
    }
    if include_questions:
        qs = list(s.questions.select_related('answer').order_by('sequence'))
        data['questions'] = [
            {
                'id': q.id,
                'sequence': q.sequence,
                'question': q.question,
                'category': q.category,
                'is_follow_up': q.is_follow_up,
                'hint': q.hint,
                'source': q.source,
                'answered': hasattr(q, 'answer') and not q.answer.skipped,
                'skipped': hasattr(q, 'answer') and q.answer.skipped,
                'answer': {
                    'transcript': q.answer.transcript,
                    'score': q.answer.score,
                    'coverage': q.answer.coverage,
                    'evaluation': q.answer.evaluation,
                    'speech_metrics': q.answer.speech_metrics,
                    'visual_metrics': q.answer.visual_metrics,
                    'duration_seconds': q.answer.duration_seconds,
                } if hasattr(q, 'answer') else None,
            }
            for q in qs
        ]
    return data


def _serialize_question(q: InterviewQuestion) -> dict:
    return {
        'id': q.id,
        'sequence': q.sequence,
        'question': q.question,
        'category': q.category,
        'is_follow_up': q.is_follow_up,
        'hint': q.hint,
        'source': q.source,
    }


def _prior_qa(session: InterviewSession) -> list[dict]:
    out = []
    for q in session.questions.select_related('answer').order_by('sequence'):
        ans = getattr(q, 'answer', None)
        out.append({
            'question': q.question,
            'answer': (ans.transcript[:500] if (ans and not ans.skipped) else ''),
            'score': (ans.score if ans else None),
        })
    return out


def _feature_enabled() -> bool:
    return os.getenv('ENABLE_INTERVIEW_STUDIO', 'true').lower() in ('1', 'true', 'yes', 'on')


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def interview_categories(_request):
    return Response({
        'categories': INTERVIEW_CATEGORIES,
        'enabled': _feature_enabled(),
        'config': {
            'max_duration_minutes': int(os.getenv('INTERVIEW_MAX_DURATION_MINUTES', '60')),
            'max_questions': int(os.getenv('INTERVIEW_MAX_QUESTIONS', '50')),
            'max_follow_ups': int(os.getenv('INTERVIEW_MAX_FOLLOWUPS', '2')),
        },
    })


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def create_interview(request):
    return create_interview_session(request)


def create_interview_session(request):
    if not _feature_enabled():
        return Response({'error': 'Interview Studio is currently disabled.'}, status=503)
    ser = CreateInterviewSerializer(data=request.data)
    ser.is_valid(raise_exception=True)
    d = ser.validated_data
    prefs = dict(d.get('preferences') or {})
    prefs['recording_enabled'] = bool(d.get('recording_enabled', False))
    sec_mode = str(request.data.get('security_mode') or d.get('practice_mode') or 'practice').strip().lower()
    if sec_mode not in ('practice', 'standard', 'strict'):
        sec_mode = 'practice'
    accommodations = request.data.get('accommodations')
    if not isinstance(accommodations, dict):
        accommodations = {}
    prefs.pop('voice_verified', None)
    if accommodations.get('verifyVoice') is True:
        from apps.accounts.models import VoiceProfile
        from datetime import timedelta
        verified = VoiceProfile.objects.filter(user=request.user,
            last_verified__gte=timezone.now()-timedelta(minutes=2)).exists()
        if not verified and sec_mode == 'strict':
            return Response({'error': 'Verify your voice again before starting.'}, status=400)
        prefs['voice_verified'] = verified
    session = InterviewSession.objects.create(
        user=request.user,
        interview_type=d['interview_type'],
        target_role=d.get('target_role', ''),
        target_company=d.get('target_company', ''),
        experience_level=d.get('experience_level', 'fresher'),
        difficulty=d['difficulty'],
        practice_mode=d['practice_mode'],
        language=d['language'],
        question_count=d['question_count'],
        duration_minutes=d['duration_minutes'],
        resume_text=d.get('resume_text', ''),
        job_description=d.get('job_description', ''),
        preferences=prefs,
        consents=dict(d.get('consents') or {}),
        security_mode=sec_mode,
        accommodations=accommodations,
    )
    return Response({'session_id': str(session.id), 'session': _serialize_session(session)}, status=status.HTTP_201_CREATED)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
@parser_classes([MultiPartParser, FormParser])
def parse_resume_upload(request):
    uploaded = request.FILES.get('file')
    if not uploaded:
        return Response({'error': 'Upload a PDF, DOCX, or TXT resume file.'}, status=400)
    if uploaded.size > 5 * 1024 * 1024:
        return Response({'error': 'Resume file must be 5 MB or smaller.'}, status=400)
    name = (uploaded.name or '').lower()
    raw_bytes = uploaded.read()
    text = ''
    try:
        if name.endswith('.pdf'):
            import fitz
            doc = fitz.open(stream=raw_bytes, filetype='pdf')
            text = '\n'.join(page.get_text('text') for page in doc)
            doc.close()
        elif name.endswith('.docx'):
            from docx import Document
            doc = Document(io.BytesIO(raw_bytes))
            text = '\n'.join(p.text for p in doc.paragraphs if p.text.strip())
        elif name.endswith(('.txt', '.md')):
            text = raw_bytes.decode('utf-8', errors='replace')
        else:
            return Response({'error': 'Supported resume formats: PDF, DOCX, TXT.'}, status=400)
    except Exception:
        return Response({'error': 'Could not read text from the uploaded resume.'}, status=400)
    cleaned = text.strip()[:25000]
    if not cleaned:
        return Response({'error': 'No readable text found in resume. Paste your resume text instead.'}, status=400)
    return Response({'filename': uploaded.name, 'text': cleaned, 'chars': len(cleaned)})


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def start_interview(request, session_id):
    session = get_object_or_404(InterviewSession, id=session_id, user=request.user)
    if session.status == 'terminated':
        return Response({'error': 'Interview was terminated due to security warnings.'}, status=403)
    if session.status == 'completed':
        return Response({'error': 'Interview already completed.'}, status=400)
    existing_first = session.questions.order_by('sequence').first()
    if not existing_first:
        q_data = generate_next_interview_question(
            interview_type=session.interview_type,
            target_role=session.target_role,
            target_company=session.target_company,
            experience_level=session.experience_level,
            difficulty=session.difficulty,
            language=session.language,
            sequence=1,
            question_count=session.question_count,
            resume_text=session.resume_text,
            job_description=session.job_description,
            prior_qa=[],
        )
        with transaction.atomic():
            existing_first = InterviewQuestion.objects.create(
                session=session,
                sequence=1,
                question=q_data['question'],
                category=q_data['category'],
                hint=q_data['hint'],
                source=q_data['source'],
            )
            session.status = 'in_progress'
            if not session.started_at:
                session.started_at = timezone.now()
            session.save(update_fields=['status', 'started_at', 'updated_at'])
    elif session.status in ('created', 'paused'):
        session.status = 'in_progress'
        session.save(update_fields=['status', 'updated_at'])
    return Response({
        'session': _serialize_session(session),
        'current_question': _serialize_question(existing_first),
    })


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def next_question(request, session_id):
    session = get_object_or_404(InterviewSession, id=session_id, user=request.user)
    if session.status == 'terminated':
        return Response({'error': 'Interview was terminated due to security warnings.', 'terminated': True}, status=403)
    if session.status == 'completed':
        return Response({'completed': True, 'current_question': None})
    last_q = session.questions.order_by('-sequence').first()
    next_seq = (last_q.sequence + 1) if last_q else 1
    if next_seq > session.question_count:
        return Response({'completed': True, 'current_question': None})
    q_data = generate_next_interview_question(
        interview_type=session.interview_type,
        target_role=session.target_role,
        target_company=session.target_company,
        experience_level=session.experience_level,
        difficulty=session.difficulty,
        language=session.language,
        sequence=next_seq,
        question_count=session.question_count,
        resume_text=session.resume_text,
        job_description=session.job_description,
        prior_qa=_prior_qa(session),
    )
    q_obj, _ = InterviewQuestion.objects.get_or_create(
        session=session,
        sequence=next_seq,
        defaults={
            'question': q_data['question'],
            'category': q_data['category'],
            'hint': q_data['hint'],
            'source': q_data['source'],
        },
    )
    return Response({'completed': False, 'current_question': _serialize_question(q_obj)})


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def submit_answer(request, session_id):
    session = get_object_or_404(InterviewSession, id=session_id, user=request.user)
    if session.status == 'terminated':
        return Response({'error': 'Cannot submit answers to a terminated interview.', 'terminated': True}, status=403)
    if session.status == 'completed':
        return Response({'error': 'Cannot submit answers to a completed interview.'}, status=400)
    ser = SubmitAnswerSerializer(data=request.data)
    ser.is_valid(raise_exception=True)
    d = ser.validated_data
    question = get_object_or_404(InterviewQuestion, id=d['question_id'], session=session)

    # Idempotency guard against duplicate submissions
    existing_ans = InterviewAnswer.objects.filter(question=question).first()
    if existing_ans:
        if d.get('idempotency_key') and existing_ans.idempotency_key == d['idempotency_key']:
            return Response({
                'duplicate': True,
                'answer': {
                    'score': existing_ans.score,
                    'coverage': existing_ans.coverage,
                    'evaluation': existing_ans.evaluation,
                    'model_used': existing_ans.model_used,
                },
                'completed': session.questions.count() >= session.question_count,
            })
        return Response({'error': 'This question has already been answered.'}, status=409)

    max_follow_ups = int(os.getenv('INTERVIEW_MAX_FOLLOWUPS', '2'))
    can_follow_up = (
        not question.is_follow_up
        and question.follow_up_index < max_follow_ups
        and session.questions.count() < session.question_count
    )

    ev_res = evaluate_interview_answer(
        interview_type=session.interview_type,
        target_role=session.target_role,
        difficulty=session.difficulty,
        language=session.language,
        question=question.question,
        transcript=d['transcript'],
        speech_metrics=d.get('speech_metrics') or {},
        resume_excerpt=session.resume_text[:1500],
        allow_follow_up=can_follow_up,
    )

    with transaction.atomic():
        ans = InterviewAnswer.objects.create(
            question=question,
            transcript=d['transcript'][:30000],
            speech_metrics=d.get('speech_metrics') or {},
            visual_metrics=d.get('visual_metrics') or {},
            evaluation=ev_res['evaluation'],
            rubric_version=ev_res['rubric_version'],
            model_used=ev_res['model_used'],
            score=ev_res['score'],
            coverage=ev_res['coverage'],
            skipped=False,
            duration_seconds=d.get('duration_seconds', 0),
            idempotency_key=d.get('idempotency_key', ''),
        )
        # Update rolling session score
        all_ans = list(InterviewAnswer.objects.filter(question__session=session))
        agg = aggregate_session_scores(all_ans, session.interview_type)
        session.overall_score = agg['overall_score']
        session.score_coverage = agg['score_coverage']
        session.save(update_fields=['overall_score', 'score_coverage', 'updated_at'])

    # Prepare next question / contextual follow-up if session not yet full
    next_q_obj = None
    total_q = session.questions.count()
    if total_q < session.question_count:
        ev_next = (ev_res['evaluation'].get('next_question') or '').strip()
        is_fu = bool(ev_res['evaluation'].get('is_follow_up')) and can_follow_up and bool(ev_next)
        if ev_next:
            q_text = ev_next
            q_cat = question.category if is_fu else session.interview_type
            q_hint = 'Build on your previous point with concrete detail.' if is_fu else ''
            q_src = f"ai:{ev_res['model_used']}" if ev_res['model_used'] else 'ai'
        else:
            q_gen = generate_next_interview_question(
                interview_type=session.interview_type,
                target_role=session.target_role,
                target_company=session.target_company,
                experience_level=session.experience_level,
                difficulty=session.difficulty,
                language=session.language,
                sequence=total_q + 1,
                question_count=session.question_count,
                resume_text=session.resume_text,
                job_description=session.job_description,
                prior_qa=_prior_qa(session),
            )
            q_text, q_cat, q_hint, q_src = q_gen['question'], q_gen['category'], q_gen['hint'], q_gen['source']
            is_fu = False
        next_q_obj = InterviewQuestion.objects.create(
            session=session,
            sequence=total_q + 1,
            question=q_text,
            category=q_cat,
            is_follow_up=is_fu,
            follow_up_index=(question.follow_up_index + 1) if is_fu else 0,
            hint=q_hint,
            source=q_src,
        )

    return Response({
        'answer': {
            'id': ans.id,
            'score': ans.score,
            'coverage': ans.coverage,
            'model_used': ans.model_used,
            'evaluation_available': ev_res['available'],
            'evaluation': ans.evaluation,
        },
        'session_overall_score': session.overall_score,
        'session_score_coverage': session.score_coverage,
        'completed': next_q_obj is None,
        'next_question': _serialize_question(next_q_obj) if next_q_obj else None,
    })


@api_view(['POST'])
@permission_classes([IsAuthenticated])
@transaction.atomic
def skip_question(request, session_id):
    session = get_object_or_404(InterviewSession.objects.select_for_update(), id=session_id, user=request.user)
    if session.status == 'terminated':
        return Response({'error': 'Interview was terminated due to security warnings.', 'terminated': True}, status=403)
    ser = SkipQuestionSerializer(data=request.data or {})
    ser.is_valid(raise_exception=True)
    qid = ser.validated_data.get('question_id')
    question = (
        get_object_or_404(InterviewQuestion, id=qid, session=session)
        if qid
        else session.questions.order_by('-sequence').first()
    )
    if not question or session.status in ('paused', 'completed') or InterviewAnswer.objects.filter(question=question).exists():
        return Response({'error': 'Question no longer active.'}, status=409)
    if question:
        InterviewAnswer.objects.create(question=question, skipped=True, transcript='', duration_seconds=0)

    total_q = session.questions.count()
    if total_q >= session.question_count:
        return Response({'completed': True, 'next_question': None})
    q_gen = generate_next_interview_question(
        interview_type=session.interview_type,
        target_role=session.target_role,
        target_company=session.target_company,
        experience_level=session.experience_level,
        difficulty=session.difficulty,
        language=session.language,
        sequence=total_q + 1,
        question_count=session.question_count,
        resume_text=session.resume_text,
        job_description=session.job_description,
        prior_qa=_prior_qa(session),
    )
    next_q = InterviewQuestion.objects.create(
        session=session,
        sequence=total_q + 1,
        question=q_gen['question'],
        category=q_gen['category'],
        hint=q_gen['hint'],
        source=q_gen['source'],
    )
    return Response({'completed': False, 'next_question': _serialize_question(next_q)})


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def pause_interview(request, session_id):
    session = get_object_or_404(InterviewSession, id=session_id, user=request.user)
    if session.status == 'in_progress':
        session.status = 'paused'
        session.save(update_fields=['status', 'updated_at'])
    return Response({'status': session.status})


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def resume_interview(request, session_id):
    session = get_object_or_404(InterviewSession, id=session_id, user=request.user)
    if session.status == 'paused':
        session.status = 'in_progress'
        session.save(update_fields=['status', 'updated_at'])
    return Response({'status': session.status})


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def sync_metrics(request, session_id):
    session = get_object_or_404(InterviewSession, id=session_id, user=request.user)
    ser = MetricsSyncSerializer(data=request.data)
    ser.is_valid(raise_exception=True)
    d = ser.validated_data
    if 'duration_seconds' in d:
        session.duration_seconds = max(session.duration_seconds, int(d['duration_seconds']))
        session.save(update_fields=['duration_seconds', 'updated_at'])
    rec = d.get('recording_meta')
    if isinstance(rec, dict) and session.preferences.get('recording_enabled'):
        InterviewRecordingMeta.objects.update_or_create(
            session=session,
            defaults={
                'storage_mode': str(rec.get('storage_mode') or 'local')[:20],
                'mime_type': str(rec.get('mime_type') or 'video/webm')[:80],
                'duration_seconds': max(0.0, float(rec.get('duration_seconds') or 0)),
                'file_size': max(0, int(rec.get('file_size') or 0)),
                'timeline_events': rec.get('timeline_events') if isinstance(rec.get('timeline_events'), list) else [],
            },
        )
    return Response({'ok': True})


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def log_coaching_events(request, session_id):
    session = get_object_or_404(InterviewSession, id=session_id, user=request.user)
    raw_events = request.data.get('events') if isinstance(request.data, dict) else None
    if raw_events is None:
        raw_events = [request.data]
    created = 0
    for item in raw_events[:50]:
        ser = CoachingEventSerializer(data=item)
        if ser.is_valid():
            InterviewCoachingEvent.objects.create(session=session, **ser.validated_data)
            created += 1
    return Response({'recorded': created}, status=201)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def complete_interview(request, session_id):
    session = get_object_or_404(InterviewSession, id=session_id, user=request.user)
    dur = request.data.get('duration_seconds')
    if dur is not None:
        try:
            session.duration_seconds = max(session.duration_seconds, int(dur))
        except (TypeError, ValueError):
            pass
    report_data = build_interview_report(session)
    with transaction.atomic():
        session.status = 'completed'
        session.completed_at = session.completed_at or timezone.now()
        session.overall_score = report_data['overall_score']
        session.score_coverage = report_data['score_coverage']
        session.save(update_fields=['status', 'completed_at', 'duration_seconds', 'overall_score', 'score_coverage', 'updated_at'])
        InterviewReport.objects.update_or_create(
            session=session,
            defaults={'report_data': report_data, 'rubric_version': report_data['rubric_version']},
        )
    return Response({'session': _serialize_session(session), 'report': report_data})


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def interview_history(request):
    qs = InterviewSession.objects.filter(user=request.user)
    cat = request.query_params.get('category')
    diff = request.query_params.get('difficulty')
    role = request.query_params.get('role')
    if cat and cat != 'all':
        qs = qs.filter(interview_type=cat)
    if diff and diff != 'all':
        qs = qs.filter(difficulty=diff)
    if role:
        qs = qs.filter(target_role__icontains=role.strip()[:80])
    return Response({'sessions': [_serialize_session(s) for s in qs[:80]]})


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def interview_progress(request):
    sessions = list(InterviewSession.objects.filter(user=request.user).order_by('-created_at')[:100])
    return Response(build_progress_analytics(sessions))


@api_view(['GET', 'DELETE'])
@permission_classes([IsAuthenticated])
def interview_detail(request, session_id):
    session = get_object_or_404(InterviewSession, id=session_id, user=request.user)
    if request.method == 'DELETE':
        session.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
    return Response(_serialize_session(session, include_questions=True))


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def interview_report(request, session_id):
    session = get_object_or_404(InterviewSession, id=session_id, user=request.user)
    rep = getattr(session, 'report', None)
    if rep and rep.report_data:
        return Response(rep.report_data)
    data = build_interview_report(session)
    if session.status == 'completed':
        InterviewReport.objects.update_or_create(
            session=session,
            defaults={'report_data': data, 'rubric_version': data['rubric_version']},
        )
    return Response(data)


@api_view(['DELETE'])
@permission_classes([IsAuthenticated])
def delete_interview_recording(request, session_id):
    session = get_object_or_404(InterviewSession, id=session_id, user=request.user)
    InterviewRecordingMeta.objects.filter(session=session).delete()
    return Response({'deleted': True})


# ============================================================
# Nexus Live — Natural Continuous Voice/Video Conversation
# ============================================================
def _serialize_live_session(s: LiveConversationSession, include_messages: bool = False) -> dict:
    out = {
        'id': str(s.id),
        'title': s.title,
        'language': s.language,
        'is_temporary': s.is_temporary,
        'duration_seconds': s.duration_seconds,
        'model_used': s.model_used,
        'created_at': s.created_at.isoformat() if s.created_at else None,
        'updated_at': s.updated_at.isoformat() if s.updated_at else None,
    }
    if include_messages:
        out['messages'] = [
            {
                'id': m.id,
                'role': m.role,
                'content': m.content,
                'model_used': m.model_used,
                'interrupted': m.interrupted,
                'had_camera_frame': m.had_camera_frame,
                'created_at': m.created_at.isoformat() if m.created_at else None,
            }
            for m in s.messages.order_by('id')[:120]
        ]
    return out


@api_view(['GET', 'POST'])
@permission_classes([IsAuthenticated])
def live_sessions_view(request):
    if request.method == 'GET':
        qs = LiveConversationSession.objects.filter(user=request.user, is_temporary=False)[:60]
        return Response({'sessions': [_serialize_live_session(s) for s in qs]})
    language = str(request.data.get('language') or 'en-IN')[:20]
    is_temp = bool(request.data.get('is_temporary', False))
    title = str(request.data.get('title') or ('Temporary Live Chat' if is_temp else 'Nexus Live Conversation'))[:160]
    s = LiveConversationSession.objects.create(
        user=request.user,
        title=title,
        language=language,
        is_temporary=is_temp,
    )
    return Response({'session': _serialize_live_session(s)}, status=status.HTTP_201_CREATED)


@api_view(['GET', 'DELETE'])
@permission_classes([IsAuthenticated])
def live_session_detail(request, session_id):
    session = get_object_or_404(LiveConversationSession, id=session_id, user=request.user)
    if request.method == 'DELETE':
        session.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
    return Response({'session': _serialize_live_session(session, include_messages=True)})


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def live_session_stream(request, session_id):
    from .services.live_conversation import build_live_system_prompt, stream_live_reply

    session = get_object_or_404(LiveConversationSession, id=session_id, user=request.user)
    user_text = str(request.data.get('message') or '').strip()
    image_data_url = str(request.data.get('image_data_url') or '').strip()
    language = str(request.data.get('language') or session.language or 'en-IN')[:20]
    if not user_text:
        return Response({'error': 'Message text is required.'}, status=400)
    if len(user_text) > 12000:
        return Response({'error': 'Message too long.'}, status=400)

    if session.language != language:
        session.language = language
        session.save(update_fields=['language', 'updated_at'])

    history = list(session.messages.order_by('-id').values('role', 'content')[:16])[::-1]
    sys_prompt = build_live_system_prompt(request.user, user_text, language=language, is_temporary=session.is_temporary)

    if not session.is_temporary:
        LiveConversationMessage.objects.create(
            session=session,
            role='user',
            content=user_text,
            had_camera_frame=bool(image_data_url),
        )
        if session.title == 'Nexus Live Conversation':
            session.title = user_text[:80]
            session.save(update_fields=['title', 'updated_at'])

    def event_stream():
        full_chunks = []
        model_used = ''
        try:
            gen, model_used = stream_live_reply(
                system_prompt=sys_prompt,
                history=history,
                user_text=user_text,
                image_data_url=image_data_url,
            )
            yield f"data: {json.dumps({'type': 'meta', 'model': model_used})}\n\n"
            for chunk in gen:
                full_chunks.append(chunk)
                yield f"data: {json.dumps({'type': 'delta', 'text': chunk}, ensure_ascii=False)}\n\n"
            full_text = ''.join(full_chunks).strip()
            if not session.is_temporary and full_text:
                LiveConversationMessage.objects.create(
                    session=session,
                    role='assistant',
                    content=full_text,
                    model_used=model_used,
                )
                session.model_used = model_used
                session.save(update_fields=['model_used', 'updated_at'])
                try:
                    from services.assistant_intelligence import extract_and_persist_memories_sync
                    extract_and_persist_memories_sync(
                        request.user,
                        None,
                        user_text,
                        full_text,
                        is_temporary=False,
                        use_llm=False,
                    )
                except Exception:
                    pass
            yield f"data: {json.dumps({'type': 'done', 'model': model_used})}\n\n"
        except GeneratorExit:
            if not session.is_temporary and full_chunks:
                LiveConversationMessage.objects.create(
                    session=session,
                    role='assistant',
                    content=''.join(full_chunks).strip(),
                    model_used=model_used,
                    interrupted=True,
                )
        except Exception as exc:
            yield f"data: {json.dumps({'type': 'error', 'message': str(exc)[:180] or 'Response unavailable'})}\n\n"

    resp = StreamingHttpResponse(event_stream(), content_type='text/event-stream; charset=utf-8')
    resp['Cache-Control'] = 'no-cache'
    resp['X-Accel-Buffering'] = 'no'
    return resp


# ============================================================
# Interview Security & Three-Strike Proctoring Endpoints
# ============================================================
@api_view(['POST'])
@permission_classes([IsAuthenticated])
def security_initialize(request, session_id):
    from .services.security import ALLOWED_MODES, serialize_security_status

    session = get_object_or_404(InterviewSession, id=session_id, user=request.user)
    if session.status == 'terminated':
        return Response({'error': 'Session is already terminated.', **serialize_security_status(session)}, status=403)

    d = request.data or {}
    mode = str(d.get('security_mode') or session.security_mode or 'practice').strip().lower()
    if mode not in ALLOWED_MODES:
        return Response({'error': 'Invalid security_mode.'}, status=400)
    if mode == 'strict' and not d.get('consent_accepted'):
        return Response({'error': 'Informed consent is required to start Strict Proctored Interview.'}, status=400)

    session.security_mode = mode
    consents = dict(session.consents or {})
    consents['security_consent'] = bool(d.get('consent_accepted', mode != 'strict'))
    consents['security_consent_at'] = timezone.now().isoformat()
    session.consents = consents
    if isinstance(d.get('accommodations'), dict):
        session.accommodations = d['accommodations']
    session.save(update_fields=['security_mode', 'consents', 'accommodations', 'updated_at'])
    return Response(serialize_security_status(session))


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def security_incident(request, session_id):
    from .services.security import register_security_incident

    try:
        res = register_security_incident(request.user, session_id, request.data or {})
        return Response(res)
    except ValueError as exc:
        return Response({'error': str(exc)}, status=400)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def security_acknowledge(request, session_id):
    from .services.security import serialize_security_status

    session = get_object_or_404(InterviewSession, id=session_id, user=request.user)
    inc_id = str((request.data or {}).get('incident_id') or '').strip()
    qs = InterviewSecurityIncident.objects.filter(session=session)
    if inc_id:
        try:
            import uuid as _uuid
            qs = qs.filter(incident_id=_uuid.UUID(inc_id))
        except ValueError:
            return Response({'error': 'Invalid incident_id.'}, status=400)
    qs.update(acknowledged=True, acknowledged_at=timezone.now())
    return Response(serialize_security_status(session))


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def security_status(request, session_id):
    from .services.security import serialize_security_status

    session = get_object_or_404(InterviewSession, id=session_id, user=request.user)
    return Response(serialize_security_status(session))


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def security_report(request, session_id):
    from .services.security import build_security_incident_report

    session = get_object_or_404(InterviewSession, id=session_id, user=request.user)
    return Response(build_security_incident_report(session))
