from django.contrib import admin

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


@admin.register(InterviewSession)
class InterviewSessionAdmin(admin.ModelAdmin):
    list_display = ('id', 'user', 'interview_type', 'target_role', 'difficulty', 'status', 'overall_score', 'duration_seconds', 'created_at')
    list_filter = ('status', 'difficulty', 'interview_type', 'practice_mode')
    search_fields = ('user__email', 'user__username', 'target_role', 'target_company', 'interview_type')
    readonly_fields = ('id', 'created_at', 'updated_at')


@admin.register(InterviewQuestion)
class InterviewQuestionAdmin(admin.ModelAdmin):
    list_display = ('id', 'session', 'sequence', 'category', 'is_follow_up', 'source', 'created_at')
    list_filter = ('is_follow_up', 'source', 'category')
    search_fields = ('question', 'session__user__email')


@admin.register(InterviewAnswer)
class InterviewAnswerAdmin(admin.ModelAdmin):
    list_display = ('id', 'question', 'score', 'coverage', 'model_used', 'skipped', 'duration_seconds', 'created_at')
    list_filter = ('skipped', 'model_used')
    search_fields = ('transcript', 'question__question')


@admin.register(InterviewCoachingEvent)
class InterviewCoachingEventAdmin(admin.ModelAdmin):
    list_display = ('id', 'session', 'event_type', 'severity', 'timestamp_ms', 'created_at')
    list_filter = ('severity', 'event_type')
    search_fields = ('message',)


@admin.register(InterviewReport)
class InterviewReportAdmin(admin.ModelAdmin):
    list_display = ('id', 'session', 'rubric_version', 'generated_at')
    readonly_fields = ('generated_at',)


@admin.register(InterviewRecordingMeta)
class InterviewRecordingMetaAdmin(admin.ModelAdmin):
    list_display = ('id', 'session', 'storage_mode', 'mime_type', 'duration_seconds', 'file_size', 'created_at')
    list_filter = ('storage_mode',)


@admin.register(LiveConversationSession)
class LiveConversationSessionAdmin(admin.ModelAdmin):
    list_display = ('id', 'user', 'title', 'language', 'is_temporary', 'model_used', 'duration_seconds', 'updated_at')
    list_filter = ('is_temporary', 'language')
    search_fields = ('user__email', 'user__username', 'title')
    readonly_fields = ('id', 'created_at', 'updated_at')


@admin.register(LiveConversationMessage)
class LiveConversationMessageAdmin(admin.ModelAdmin):
    list_display = ('id', 'session', 'role', 'model_used', 'interrupted', 'had_camera_frame', 'created_at')
    list_filter = ('role', 'interrupted', 'had_camera_frame')
    search_fields = ('content', 'session__user__email')


@admin.register(InterviewSecurityIncident)
class InterviewSecurityIncidentAdmin(admin.ModelAdmin):
    list_display = ('id', 'session', 'warning_number', 'incident_type', 'acknowledged', 'review_requested', 'created_at')
    list_filter = ('incident_type', 'warning_number', 'acknowledged', 'review_requested')
    search_fields = ('description', 'session__user__email')
    readonly_fields = ('incident_id', 'created_at')
