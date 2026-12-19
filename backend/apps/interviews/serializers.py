from rest_framework import serializers

from .services.question_bank import VALID_CATEGORY_IDS


class SpeechMetricsSerializer(serializers.Serializer):
    wordCount = serializers.IntegerField(min_value=0, max_value=20000, required=False)
    wordsPerMinute = serializers.FloatField(min_value=0, max_value=600, allow_null=True, required=False)
    detectedFillerWords = serializers.IntegerField(min_value=0, max_value=5000, required=False)
    fillerRate = serializers.FloatField(min_value=0, max_value=100, allow_null=True, required=False)
    speakingSeconds = serializers.FloatField(min_value=0, max_value=7200, required=False)
    silenceSeconds = serializers.FloatField(min_value=0, max_value=7200, required=False)
    longPauses = serializers.IntegerField(min_value=0, max_value=500, required=False)


class VisualMetricsSerializer(serializers.Serializer):
    cameraFacingPercentage = serializers.FloatField(min_value=0, max_value=100, allow_null=True, required=False)
    validObservationSeconds = serializers.FloatField(min_value=0, max_value=7200, required=False)
    faceMissingSeconds = serializers.FloatField(min_value=0, max_value=7200, required=False)
    orientationChanges = serializers.IntegerField(min_value=0, max_value=5000, required=False)


class CreateInterviewSerializer(serializers.Serializer):
    interview_type = serializers.CharField(max_length=100)
    target_role = serializers.CharField(max_length=150, required=False, allow_blank=True, default='')
    target_company = serializers.CharField(max_length=150, required=False, allow_blank=True, default='')
    experience_level = serializers.CharField(max_length=60, required=False, allow_blank=True, default='fresher')
    difficulty = serializers.ChoiceField(choices=['beginner', 'intermediate', 'advanced', 'adaptive'], default='intermediate')
    practice_mode = serializers.ChoiceField(choices=['guided', 'exam', 'audio_only', 'text', 'resume', 'rapid'], default='guided')
    language = serializers.CharField(max_length=20, required=False, default='en-IN')
    question_count = serializers.IntegerField(min_value=1, max_value=50, default=10)
    duration_minutes = serializers.IntegerField(min_value=5, max_value=60, default=15)
    resume_text = serializers.CharField(max_length=25000, required=False, allow_blank=True, default='')
    job_description = serializers.CharField(max_length=15000, required=False, allow_blank=True, default='')
    recording_enabled = serializers.BooleanField(default=False)
    consents = serializers.DictField(required=False, default=dict)
    preferences = serializers.DictField(required=False, default=dict)

    def validate_interview_type(self, value: str) -> str:
        clean = str(value or '').strip().lower()
        if clean not in VALID_CATEGORY_IDS:
            raise serializers.ValidationError(f'Unsupported interview category: {clean}')
        return clean


class SubmitAnswerSerializer(serializers.Serializer):
    question_id = serializers.IntegerField(min_value=1)
    transcript = serializers.CharField(max_length=30000, allow_blank=False)
    duration_seconds = serializers.FloatField(min_value=0, max_value=3600, default=0)
    speech_metrics = SpeechMetricsSerializer(required=False)
    visual_metrics = VisualMetricsSerializer(required=False)
    idempotency_key = serializers.CharField(max_length=100, required=False, allow_blank=True, default='')


class SkipQuestionSerializer(serializers.Serializer):
    question_id = serializers.IntegerField(min_value=1, required=False)


class CoachingEventSerializer(serializers.Serializer):
    event_type = serializers.CharField(max_length=100)
    message = serializers.CharField(max_length=500)
    severity = serializers.ChoiceField(choices=['info', 'warning', 'success'], default='info')
    timestamp_ms = serializers.IntegerField(min_value=0, max_value=86400000, default=0)


class MetricsSyncSerializer(serializers.Serializer):
    duration_seconds = serializers.IntegerField(min_value=0, max_value=86400, required=False)
    recording_meta = serializers.DictField(required=False)
