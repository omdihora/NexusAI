from typing import Any

from .scoring import aggregate_session_scores


def build_interview_report(session) -> dict[str, Any]:
    questions = list(session.questions.select_related('answer').order_by('sequence'))
    answers = [q.answer for q in questions if hasattr(q, 'answer')]
    score_agg = aggregate_session_scores(answers, session.interview_type)

    strengths: list[str] = []
    improvements: list[str] = []
    tech_errors: list[str] = []
    missing_concepts: list[str] = []
    wpm_vals: list[float] = []
    filler_total = 0
    dur_vals: list[float] = []
    long_pauses = 0
    facing_vals: list[float] = []
    valid_obs_total = 0.0
    q_details: list[dict[str, Any]] = []

    for q in questions:
        ans = getattr(q, 'answer', None)
        if not ans:
            q_details.append({
                'question_id': q.id,
                'sequence': q.sequence,
                'question': q.question,
                'category': q.category,
                'is_follow_up': q.is_follow_up,
                'skipped': False,
                'answered': False,
                'transcript': '',
                'score': None,
                'evaluation': {},
                'speech_metrics': {},
                'visual_metrics': {},
            })
            continue

        ev = ans.evaluation if isinstance(ans.evaluation, dict) else {}
        sm = ans.speech_metrics if isinstance(ans.speech_metrics, dict) else {}
        vm = ans.visual_metrics if isinstance(ans.visual_metrics, dict) else {}
        if not ans.skipped:
            strengths.extend(str(x) for x in (ev.get('strengths') or [])[:3])
            improvements.extend(str(x) for x in (ev.get('improvements') or [])[:3])
            tech_errors.extend(str(x) for x in (ev.get('technical_errors') or [])[:3])
            missing_concepts.extend(str(x) for x in (ev.get('missing_concepts') or [])[:3])
            if isinstance(sm.get('wordsPerMinute'), (int, float)):
                wpm_vals.append(float(sm['wordsPerMinute']))
            if isinstance(sm.get('detectedFillerWords'), (int, float)):
                filler_total += int(sm['detectedFillerWords'])
            if isinstance(sm.get('longPauses'), (int, float)):
                long_pauses += int(sm['longPauses'])
            if isinstance(ans.duration_seconds, (int, float)) and ans.duration_seconds > 0:
                dur_vals.append(float(ans.duration_seconds))
            if isinstance(vm.get('cameraFacingPercentage'), (int, float)):
                facing_vals.append(float(vm['cameraFacingPercentage']))
            if isinstance(vm.get('validObservationSeconds'), (int, float)):
                valid_obs_total += float(vm['validObservationSeconds'])

        q_details.append({
            'question_id': q.id,
            'sequence': q.sequence,
            'question': q.question,
            'category': q.category,
            'is_follow_up': q.is_follow_up,
            'skipped': ans.skipped,
            'answered': not ans.skipped,
            'transcript': ans.transcript,
            'duration_seconds': round(float(ans.duration_seconds or 0), 1),
            'score': ans.score,
            'coverage': ans.coverage,
            'model_used': ans.model_used,
            'evaluation': ev,
            'speech_metrics': sm,
            'visual_metrics': vm,
        })

    scored_qs = [x for x in q_details if x['answered'] and isinstance(x['score'], (int, float))]
    scored_qs.sort(key=lambda x: x['score'], reverse=True)
    strongest = scored_qs[:2]
    weakest = list(reversed(scored_qs[-2:])) if len(scored_qs) > 1 else []

    def _dedupe(items: list[str], limit: int = 8) -> list[str]:
        seen = set()
        out = []
        for it in items:
            clean = it.strip()
            if clean and clean.lower() not in seen:
                seen.add(clean.lower())
                out.append(clean)
            if len(out) >= limit:
                break
        return out

    coaching_events = list(
        session.coaching_events.order_by('timestamp_ms').values('event_type', 'message', 'severity', 'timestamp_ms')[:80]
    )

    return {
        'session_id': str(session.id),
        'interview_type': session.interview_type,
        'target_role': session.target_role,
        'target_company': session.target_company,
        'difficulty': session.difficulty,
        'practice_mode': session.practice_mode,
        'language': session.language,
        'duration_seconds': session.duration_seconds,
        'questions_asked': len(questions),
        'questions_answered': score_agg['answered_count'],
        'questions_skipped': score_agg['skipped_count'],
        'overall_score': score_agg['overall_score'],
        'score_coverage': score_agg['score_coverage'],
        'partial_assessment': score_agg['partial_assessment'],
        'metric_averages': score_agg['metric_averages'],
        'rubric_version': score_agg['rubric_version'],
        'weights_used': score_agg['weights_used'],
        'words_per_minute': round(sum(wpm_vals) / len(wpm_vals)) if wpm_vals else None,
        'filler_count': filler_total if score_agg['answered_count'] > 0 else None,
        'avg_answer_duration': round(sum(dur_vals) / len(dur_vals), 1) if dur_vals else None,
        'long_pause_count': long_pauses,
        'camera_facing_percentage': round(sum(facing_vals) / len(facing_vals)) if facing_vals else None,
        'valid_observation_seconds': round(valid_obs_total, 1),
        'strengths': _dedupe(strengths, 8),
        'improvements': _dedupe(improvements, 8),
        'technical_errors': _dedupe(tech_errors, 8),
        'missing_concepts': _dedupe(missing_concepts, 8),
        'strongest_answers': [{'sequence': x['sequence'], 'question': x['question'], 'score': x['score']} for x in strongest],
        'weakest_answers': [{'sequence': x['sequence'], 'question': x['question'], 'score': x['score']} for x in weakest],
        'questions': q_details,
        'coaching_events': coaching_events,
        'assessment_note': (
            'All scores are AI-assisted practice estimates based on demonstrated answer transcripts. '
            'Facial movements, head orientation, posture, and accent never reduce answer-quality scores.'
        ),
    }


def build_progress_analytics(sessions) -> dict[str, Any]:
    completed = [s for s in sessions if s.status == 'completed']
    trend = [
        {
            'session_id': str(s.id),
            'date': (s.completed_at or s.created_at).strftime('%Y-%m-%d'),
            'interview_type': s.interview_type,
            'target_role': s.target_role or s.interview_type,
            'difficulty': s.difficulty,
            'score': s.overall_score,
            'coverage': s.score_coverage,
            'rubric_version': s.rubric_version,
        }
        for s in sorted(completed, key=lambda x: x.created_at)
        if s.overall_score is not None
    ]
    by_type: dict[str, list[float]] = {}
    for s in completed:
        if s.overall_score is not None:
            by_type.setdefault(s.interview_type, []).append(float(s.overall_score))
    category_averages = [
        {'category': k, 'avg_score': round(sum(v) / len(v), 1), 'sessions': len(v)}
        for k, v in sorted(by_type.items())
    ]
    scores = [s.overall_score for s in completed if s.overall_score is not None]
    return {
        'total_sessions': len(sessions),
        'completed_sessions': len(completed),
        'average_score': round(sum(scores) / len(scores), 1) if scores else None,
        'best_score': round(max(scores), 1) if scores else None,
        'score_trend': trend[-30:],
        'category_averages': category_averages,
    }
