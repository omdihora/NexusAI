import math
from typing import Any

RUBRIC_VERSION = 'v1.0'

TECHNICAL_WEIGHTS = {
    'technical_accuracy': 0.30,
    'answer_relevance': 0.20,
    'communication': 0.15,
    'speaking_fluency': 0.15,
    'grammar_vocabulary': 0.10,
    'answer_structure': 0.10,
}

HR_WEIGHTS = {
    'answer_relevance': 0.30,
    'communication': 0.25,
    'answer_structure': 0.20,
    'speaking_fluency': 0.15,
    'grammar_vocabulary': 0.10,
}

IELTS_WEIGHTS = {
    'speaking_fluency': 0.25,
    'grammar_vocabulary': 0.25,
    'communication': 0.25,
    'answer_relevance': 0.15,
    'answer_structure': 0.10,
}

NON_TECHNICAL_TYPES = frozenset({
    'hr',
    'behavioral',
    'university_admission',
    'scholarship',
    'group_discussion',
})


def get_weights_for_type(interview_type: str) -> dict[str, float]:
    key = str(interview_type or '').strip().lower()
    if key == 'ielts_speaking':
        return dict(IELTS_WEIGHTS)
    if key in NON_TECHNICAL_TYPES:
        return dict(HR_WEIGHTS)
    return dict(TECHNICAL_WEIGHTS)


def calculate_score(scores: dict[str, Any], weights: dict[str, float]) -> dict[str, float | None]:
    total = 0.0
    available_weight = 0.0
    weight_sum = sum(weights.values()) if weights else 0.0

    for key, weight in weights.items():
        value = scores.get(key) if isinstance(scores, dict) else None
        if (
            isinstance(value, (int, float))
            and not isinstance(value, bool)
            and math.isfinite(value)
            and 0 <= value <= 100
        ):
            total += float(value) * weight
            available_weight += weight

    coverage = (available_weight / weight_sum) if weight_sum > 0 else 0.0
    if available_weight == 0:
        return {'score': None, 'coverage': 0.0}

    return {
        'score': round(total / available_weight, 2),
        'coverage': round(coverage, 2),
    }


def aggregate_session_scores(answers, interview_type: str) -> dict[str, Any]:
    weights = get_weights_for_type(interview_type)
    per_metric_values: dict[str, list[float]] = {k: [] for k in weights.keys()}
    per_metric_values.setdefault('technical_accuracy', [])
    per_metric_values.setdefault('answer_relevance', [])
    per_metric_values.setdefault('communication', [])
    per_metric_values.setdefault('speaking_fluency', [])
    per_metric_values.setdefault('grammar_vocabulary', [])
    per_metric_values.setdefault('answer_structure', [])

    answered_count = 0
    skipped_count = 0
    for ans in answers:
        if ans.skipped:
            skipped_count += 1
            continue
        answered_count += 1
        ev = ans.evaluation if isinstance(ans.evaluation, dict) else {}
        sc = ev.get('scores') if isinstance(ev.get('scores'), dict) else {}
        for k in list(per_metric_values.keys()):
            v = sc.get(k)
            if isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) and 0 <= v <= 100:
                per_metric_values[k].append(float(v))

    avg_metrics: dict[str, float | None] = {}
    for k, vals in per_metric_values.items():
        avg_metrics[k] = round(sum(vals) / len(vals), 2) if vals else None

    overall = calculate_score(avg_metrics, weights)
    return {
        'overall_score': overall['score'],
        'score_coverage': overall['coverage'],
        'partial_assessment': bool(answered_count == 0 or (overall['coverage'] or 0) < 0.5),
        'metric_averages': avg_metrics,
        'answered_count': answered_count,
        'skipped_count': skipped_count,
        'rubric_version': RUBRIC_VERSION,
        'weights_used': weights,
    }
