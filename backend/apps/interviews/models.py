import uuid

from django.conf import settings
from django.db import models


class InterviewSession(models.Model):
    STATUS_CHOICES = [
        ('created', 'Created'),
        ('in_progress', 'In Progress'),
        ('paused', 'Paused'),
        ('completed', 'Completed'),
        ('terminated', 'Terminated'),
    ]
    SECURITY_MODE_CHOICES = [
        ('practice', 'Guided Practice'),
        ('standard', 'Standard Interview'),
        ('strict', 'Strict Proctored Interview'),
    ]
    DIFFICULTY_CHOICES = [
        ('beginner', 'Beginner'),
        ('intermediate', 'Intermediate'),
        ('advanced', 'Advanced'),
        ('adaptive', 'Adaptive'),
    ]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='interview_sessions')
    interview_type = models.CharField(max_length=100, db_index=True)
    target_role = models.CharField(max_length=150, blank=True, default='')
    target_company = models.CharField(max_length=150, blank=True, default='')
    experience_level = models.CharField(max_length=60, blank=True, default='fresher')
    difficulty = models.CharField(max_length=30, choices=DIFFICULTY_CHOICES, default='intermediate')
    practice_mode = models.CharField(max_length=40, default='guided')
    language = models.CharField(max_length=20, default='en-IN')
    status = models.CharField(max_length=30, choices=STATUS_CHOICES, default='created', db_index=True)
    question_count = models.PositiveIntegerField(default=10)
    duration_minutes = models.PositiveIntegerField(default=15)
    duration_seconds = models.PositiveIntegerField(default=0)
    overall_score = models.FloatField(null=True, blank=True)
    score_coverage = models.FloatField(null=True, blank=True)
    rubric_version = models.CharField(max_length=20, default='v1.0')
    resume_text = models.TextField(blank=True, default='')
    job_description = models.TextField(blank=True, default='')
    preferences = models.JSONField(default=dict, blank=True)
    consents = models.JSONField(default=dict, blank=True)
    security_mode = models.CharField(max_length=30, choices=SECURITY_MODE_CHOICES, default='practice', db_index=True)
    warning_count = models.PositiveSmallIntegerField(default=0)
    termination_reason = models.TextField(blank=True, default='')
    terminated_at = models.DateTimeField(null=True, blank=True)
    accommodations = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    started_at = models.DateTimeField(null=True, blank=True)
    completed_at = models.DateTimeField(null=True, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'interview_sessions'
        ordering = ['-created_at']
        indexes = [
            models.Index(fields=['user', 'status', '-created_at']),
            models.Index(fields=['user', 'interview_type']),
        ]


class InterviewQuestion(models.Model):
    session = models.ForeignKey(InterviewSession, on_delete=models.CASCADE, related_name='questions')
    question = models.TextField()
    sequence = models.PositiveIntegerField()
    category = models.CharField(max_length=100, blank=True, default='')
    is_follow_up = models.BooleanField(default=False)
    follow_up_index = models.PositiveIntegerField(default=0)
    hint = models.TextField(blank=True, default='')
    source = models.CharField(max_length=32, default='ai')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'interview_questions'
        ordering = ['sequence']
        constraints = [
            models.UniqueConstraint(fields=['session', 'sequence'], name='unique_interview_question'),
        ]


class InterviewAnswer(models.Model):
    question = models.OneToOneField(InterviewQuestion, on_delete=models.CASCADE, related_name='answer')
    transcript = models.TextField(blank=True, default='')
    speech_metrics = models.JSONField(default=dict, blank=True)
    visual_metrics = models.JSONField(default=dict, blank=True)
    evaluation = models.JSONField(default=dict, blank=True)
    rubric_version = models.CharField(max_length=20, default='v1.0')
    model_used = models.CharField(max_length=100, blank=True, default='')
    score = models.FloatField(null=True, blank=True)
    coverage = models.FloatField(null=True, blank=True)
    skipped = models.BooleanField(default=False)
    duration_seconds = models.FloatField(default=0.0)
    idempotency_key = models.CharField(max_length=100, blank=True, default='', db_index=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'interview_answers'


class InterviewCoachingEvent(models.Model):
    session = models.ForeignKey(InterviewSession, on_delete=models.CASCADE, related_name='coaching_events')
    event_type = models.CharField(max_length=100, db_index=True)
    message = models.TextField()
    severity = models.CharField(max_length=20, default='info')
    timestamp_ms = models.PositiveBigIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'interview_coaching_events'
        ordering = ['timestamp_ms', 'id']
        indexes = [
            models.Index(fields=['session', 'timestamp_ms']),
        ]


class InterviewReport(models.Model):
    session = models.OneToOneField(InterviewSession, on_delete=models.CASCADE, related_name='report')
    report_data = models.JSONField(default=dict, blank=True)
    rubric_version = models.CharField(max_length=20, default='v1.0')
    generated_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'interview_reports'


class InterviewRecordingMeta(models.Model):
    session = models.OneToOneField(InterviewSession, on_delete=models.CASCADE, related_name='recording_meta')
    storage_mode = models.CharField(max_length=20, default='local')
    mime_type = models.CharField(max_length=80, blank=True, default='video/webm')
    duration_seconds = models.FloatField(default=0.0)
    file_size = models.PositiveBigIntegerField(default=0)
    timeline_events = models.JSONField(default=list, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'interview_recordings'


class LiveConversationSession(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='live_sessions')
    title = models.CharField(max_length=160, default='Nexus Live Conversation')
    language = models.CharField(max_length=20, default='en-IN')
    is_temporary = models.BooleanField(default=False, db_index=True)
    duration_seconds = models.PositiveIntegerField(default=0)
    model_used = models.CharField(max_length=100, blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'live_conversation_sessions'
        ordering = ['-updated_at']
        indexes = [models.Index(fields=['user', 'is_temporary', '-updated_at'])]


class LiveConversationMessage(models.Model):
    session = models.ForeignKey(LiveConversationSession, on_delete=models.CASCADE, related_name='messages')
    role = models.CharField(max_length=16)  # user | assistant
    content = models.TextField()
    model_used = models.CharField(max_length=100, blank=True, default='')
    interrupted = models.BooleanField(default=False)
    had_camera_frame = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'live_conversation_messages'
        ordering = ['id']


class InterviewSecurityIncident(models.Model):
    session = models.ForeignKey(InterviewSession, on_delete=models.CASCADE, related_name='security_incidents')
    incident_id = models.UUIDField(default=uuid.uuid4)
    incident_type = models.CharField(max_length=100, db_index=True)
    description = models.TextField()
    warning_number = models.PositiveSmallIntegerField()
    evidence = models.JSONField(default=dict, blank=True)
    acknowledged = models.BooleanField(default=False)
    acknowledged_at = models.DateTimeField(null=True, blank=True)
    review_requested = models.BooleanField(default=False)
    review_note = models.TextField(blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        db_table = 'interview_security_incidents'
        ordering = ['warning_number', 'created_at']
        constraints = [
            models.UniqueConstraint(fields=['session', 'incident_id'], name='unique_security_incident'),
        ]
        indexes = [
            models.Index(fields=['session', 'created_at']),
            models.Index(fields=['session', 'incident_type']),
        ]
