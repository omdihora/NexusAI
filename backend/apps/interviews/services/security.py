import uuid
from typing import Any

from django.db import transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone

from apps.interviews.models import InterviewSecurityIncident, InterviewSession

MAX_WARNINGS = 3

COUNTABLE_SECURITY_EVENTS = {
    'FACE_MISSING',
    'MULTIPLE_PEOPLE',
    'HEAD_ORIENTATION',
    'PHONE_DETECTED',
    'PROHIBITED_OBJECT',
    'AUDIO_VIDEO_MISMATCH',
    'TAB_SWITCH',
    'FULLSCREEN_EXIT',
}

TECHNICAL_ONLY_EVENTS = {
    'CAMERA_OBSTRUCTED',
    'CAMERA_DISCONNECTED',
    'MICROPHONE_DISCONNECTED',
    'VIDEO_INTERRUPTED',
}

ALL_SECURITY_EVENTS = COUNTABLE_SECURITY_EVENTS | TECHNICAL_ONLY_EVENTS

ALLOWED_MODES = {'practice', 'standard', 'strict'}

WARNING_COPY = {
    1: (
        'Security Warning 1 of 3',
        '{reason} Correct this immediately. You have two warnings remaining.',
    ),
    2: (
        'FINAL SECURITY WARNING',
        '{reason} This is your final opportunity. One more confirmed security violation will terminate your interview.',
    ),
    3: (
        'INTERVIEW TERMINATED',
        'The maximum security warning limit has been reached. Your interview has been terminated under the selected monitoring rules.',
    ),
}


def sanitize_evidence(raw: Any) -> dict[str, Any]:
    """Keep only bounded scalar/list metadata; never store raw video, images, or full landmark arrays."""
    if not isinstance(raw, dict):
        return {}
    allowed_keys = {
        'duration_ms',
        'confidence',
        'frames_confirmed',
        'detected_class',
        'people_count',
        'yaw',
        'pitch',
        'correlation',
        'lag_ms',
        'sample_count',
        'visibility_state',
        'fullscreen',
        'model_name',
        'observation_gap_ms',
        'correction_given',
        'grace_elapsed_ms',
    }
    clean: dict[str, Any] = {}
    for k, v in raw.items():
        if k not in allowed_keys:
            continue
        if isinstance(v, (int, float, bool)) or v is None:
            clean[k] = v
        elif isinstance(v, str):
            clean[k] = v[:120]
    return clean


def serialize_incident(inc: InterviewSecurityIncident) -> dict[str, Any]:
    return {
        'id': inc.id,
        'incident_id': str(inc.incident_id),
        'incident_type': inc.incident_type,
        'description': inc.description,
        'warning_number': inc.warning_number,
        'evidence': inc.evidence or {},
        'acknowledged': inc.acknowledged,
        'acknowledged_at': inc.acknowledged_at.isoformat() if inc.acknowledged_at else None,
        'review_requested': inc.review_requested,
        'review_note': inc.review_note,
        'created_at': inc.created_at.isoformat() if inc.created_at else None,
    }


def serialize_security_status(session: InterviewSession) -> dict[str, Any]:
    incidents = list(session.security_incidents.order_by('warning_number', 'created_at'))
    return {
        'session_id': str(session.id),
        'security_mode': session.security_mode,
        'status': session.status,
        'warning_count': session.warning_count,
        'max_warnings': MAX_WARNINGS,
        'remaining_warnings': max(0, MAX_WARNINGS - session.warning_count),
        'terminated': session.status == 'terminated',
        'termination_reason': session.termination_reason,
        'terminated_at': session.terminated_at.isoformat() if session.terminated_at else None,
        'accommodations': session.accommodations or {},
        'incidents': [serialize_incident(i) for i in incidents],
    }


@transaction.atomic
def register_security_incident(user, session_id, incident: dict[str, Any]) -> dict[str, Any]:
    """
    Atomically validates and records a distinct security incident for a Strict Proctored interview.
    Uses SELECT ... FOR UPDATE to prevent race conditions and idempotent `incident_id` to prevent duplicates.
    """
    session = get_object_or_404(
        InterviewSession.objects.select_for_update(),
        id=session_id,
        user=user,
    )

    if session.security_mode not in ('strict', 'standard'):
        raise ValueError('Security monitoring is not enabled for this session.')

    inc_type = str(incident.get('type') or '').strip().upper()
    if inc_type not in ALL_SECURITY_EVENTS:
        raise ValueError(f'Unsupported security event type: {inc_type}')

    if inc_type in TECHNICAL_ONLY_EVENTS:
        # Technical failures must pause for recovery rather than counting as misconduct
        return {
            'warningCount': session.warning_count,
            'remainingWarnings': max(0, MAX_WARNINGS - session.warning_count),
            'terminated': session.status == 'terminated',
            'counted': False,
            'reason': 'technical_pause_required',
        }

    raw_id = str(incident.get('id') or '').strip()
    try:
        inc_uuid = uuid.UUID(raw_id)
    except Exception as exc:
        raise ValueError('A valid UUID incident id is required.') from exc

    existing = InterviewSecurityIncident.objects.filter(session=session, incident_id=inc_uuid).first()
    if existing:
        return {
            'warningCount': session.warning_count,
            'remainingWarnings': max(0, MAX_WARNINGS - session.warning_count),
            'terminated': session.status == 'terminated',
            'counted': False,
            'duplicate': True,
            'incident': serialize_incident(existing),
        }

    if session.status == 'terminated':
        return {
            'warningCount': session.warning_count,
            'remainingWarnings': 0,
            'terminated': True,
            'counted': False,
        }

    if session.status not in ('in_progress', 'paused', 'created'):
        raise ValueError('Interview session is not active.')

    evidence = sanitize_evidence(incident.get('evidence'))
    description = str(incident.get('description') or inc_type.replace('_', ' ').title()).strip()[:400]

    # Basic backend evidence sanity checks
    if inc_type in ('PHONE_DETECTED', 'PROHIBITED_OBJECT'):
        conf = evidence.get('confidence')
        if conf is not None and float(conf) < 0.55:
            return {
                'warningCount': session.warning_count,
                'remainingWarnings': max(0, MAX_WARNINGS - session.warning_count),
                'terminated': False,
                'counted': False,
                'reason': 'insufficient_confidence',
            }

    session.warning_count = min(MAX_WARNINGS, session.warning_count + 1)
    wnum = session.warning_count

    created = InterviewSecurityIncident.objects.create(
        session=session,
        incident_id=inc_uuid,
        incident_type=inc_type,
        description=description,
        warning_number=wnum,
        evidence=evidence,
    )

    if session.warning_count >= MAX_WARNINGS and (
        session.security_mode == 'strict' or (session.accommodations or {}).get('autoTerminate') is True
    ):
        session.status = 'terminated'
        session.termination_reason = 'Maximum security warning limit reached'
        session.terminated_at = timezone.now()
        session.save(update_fields=['warning_count', 'status', 'termination_reason', 'terminated_at', 'updated_at'])
    else:
        session.save(update_fields=['warning_count', 'updated_at'])

    # Mirror strict interview warning / termination into Admin Live Activity & Auth/Security feed
    try:
        from apps.analytics.telemetry import record_activity_event
        record_activity_event(
            user=user,
            category='security',
            action='interview.terminated_security' if session.status == 'terminated' else 'interview.security_warning',
            feature='interview_proctoring',
            path=f'/interview/practice/{session.id}',
            status='error' if session.status == 'terminated' else 'warning',
            metadata={
                'session_id': str(session.id),
                'interview_type': session.interview_type,
                'incident_type': inc_type,
                'warning_number': wnum,
                'max_warnings': MAX_WARNINGS,
                'terminated': session.status == 'terminated',
                'description': description[:200],
                'evidence': evidence,
            },
        )
    except Exception:
        pass

    title_tpl, msg_tpl = WARNING_COPY[wnum]
    if session.security_mode == 'standard' and not (session.accommodations or {}).get('autoTerminate'):
        title_tpl, msg_tpl = 'Standard interview warning', '{reason} Please correct this issue.'
    return {
        'warningCount': session.warning_count,
        'remainingWarnings': max(0, MAX_WARNINGS - session.warning_count),
        'terminated': session.status == 'terminated',
        'counted': True,
        'duplicate': False,
        'warningTitle': title_tpl,
        'warningMessage': msg_tpl.format(reason=description),
        'incident': serialize_incident(created),
    }


def build_security_incident_report(session: InterviewSession) -> dict[str, Any]:
    incidents = list(session.security_incidents.order_by('warning_number', 'created_at'))
    answered = session.questions.select_related('answer').filter(answer__isnull=False)
    answered_items = []
    for q in answered:
        ans = q.answer
        answered_items.append({
            'sequence': q.sequence,
            'question': q.question,
            'transcript': ans.transcript,
            'score': ans.score,
            'skipped': ans.skipped,
        })

    return {
        'session_id': str(session.id),
        'interview_type': session.interview_type,
        'target_role': session.target_role,
        'security_mode': session.security_mode,
        'status': session.status,
        'status_label': (
            'Terminated — Security warning limit reached.'
            if session.status == 'terminated'
            else session.status.replace('_', ' ').title()
        ),
        'started_at': session.started_at.isoformat() if session.started_at else None,
        'terminated_at': session.terminated_at.isoformat() if session.terminated_at else None,
        'duration_seconds': session.duration_seconds,
        'warning_count': session.warning_count,
        'max_warnings': MAX_WARNINGS,
        'termination_reason': session.termination_reason,
        'accommodations': session.accommodations or {},
        'incidents': [serialize_incident(i) for i in incidents],
        'answered_before_termination': answered_items,
        'overall_score': session.overall_score,
        'limitations': [
            'Client-side browser proctoring cannot prevent external devices outside camera view and is not tamper-proof.',
            'Head orientation and lip-audio correlation are probabilistic signals, not proof of misconduct.',
            'This report is intended for mock interview practice and coaching, not automated disciplinary decisions.',
        ],
    }
