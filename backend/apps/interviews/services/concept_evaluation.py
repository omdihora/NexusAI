from typing import Literal
from pydantic import BaseModel, Field


class ExpectedConcept(BaseModel):
    concept_id: str
    description: str
    weight: float = Field(gt=0, le=100)
    acceptable_alternatives: list[str] = Field(default_factory=list)


class QuestionRubric(BaseModel):
    question: str
    category: str
    difficulty: str
    expected_concepts: list[ExpectedConcept]
    common_misconceptions: list[str] = Field(default_factory=list)
    reference_answer: str
    reference_sources: list[str] = Field(default_factory=list)
    rubric_version: str = '1.0'


class ConceptEvaluation(BaseModel):
    concept_id: str
    status: Literal['correct', 'partially_correct', 'incorrect', 'not_mentioned', 'uncertain']
    awarded_fraction: float | None = Field(default=None, ge=0, le=1)
    transcript_evidence: str | None = None
    explanation: str


class ValidatedAnswerEvaluation(BaseModel):
    concepts: list[ConceptEvaluation]
    strengths: list[str] = Field(default_factory=list)
    corrections: list[str] = Field(default_factory=list)
    missing_concepts: list[str] = Field(default_factory=list)
    improved_answer: str = ''
    requires_review: bool = False
    limitations: list[str] = Field(default_factory=list)


def calculate_concept_score(rubric: QuestionRubric, evaluation: ValidatedAnswerEvaluation, min_coverage: float = 0.8) -> dict:
    expected = {c.concept_id: c for c in rubric.expected_concepts}
    seen = set()
    earned = 0.0
    assessed_weight = 0.0
    total_weight = sum(item.weight for item in expected.values())

    for result in evaluation.concepts:
        cid = result.concept_id
        if cid not in expected or cid in seen:
            raise ValueError(f'Invalid or duplicate concept evaluation: {cid}')
        seen.add(cid)
        if result.status == 'uncertain' or result.awarded_fraction is None:
            continue
        w = expected[cid].weight
        earned += w * result.awarded_fraction
        assessed_weight += w

    coverage = (assessed_weight / total_weight) if total_weight else 0.0
    if assessed_weight == 0 or coverage < min_coverage:
        return {'score': None, 'coverage': round(coverage, 3), 'status': 'insufficient_evidence'}

    return {
        'score': round((earned / assessed_weight) * 100, 2),
        'coverage': round(coverage, 3),
        'status': 'assessed',
    }


def classification_metrics(true_positive: int, false_positive: int, true_negative: int, false_negative: int) -> dict:
    total = true_positive + false_positive + true_negative + false_negative
    accuracy = ((true_positive + true_negative) / total) if total else None
    p_den = true_positive + false_positive
    r_den = true_positive + false_negative
    precision = (true_positive / p_den) if p_den else None
    recall = (true_positive / r_den) if r_den else None
    f1 = (
        round((2 * precision * recall) / (precision + recall), 4)
        if precision is not None and recall is not None and (precision + recall) > 0
        else None
    )
    return {
        'accuracy': round(accuracy, 4) if accuracy is not None else None,
        'precision': round(precision, 4) if precision is not None else None,
        'recall': round(recall, 4) if recall is not None else None,
        'f1': f1,
        'sample_size': total,
    }
