import hashlib
import json
from django.db import models
from django.contrib.auth.models import User


class APIUsageRecord(models.Model):
    user = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name='api_usage')
    provider = models.CharField(max_length=32, db_index=True)
    model_id = models.CharField(max_length=120, blank=True)
    endpoint = models.CharField(max_length=80)
    feature = models.CharField(max_length=32, default='chat', db_index=True)
    status_code = models.PositiveIntegerField(default=200)
    duration_ms = models.PositiveIntegerField(default=0)
    prompt_tokens = models.PositiveIntegerField(default=0)
    completion_tokens = models.PositiveIntegerField(default=0)
    detected_language = models.CharField(max_length=24, blank=True, db_index=True)
    target_language = models.CharField(max_length=24, blank=True, db_index=True)
    is_translation = models.BooleanField(default=False, db_index=True)
    success = models.BooleanField(default=True, db_index=True)
    error_message = models.CharField(max_length=255, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        indexes = [
            models.Index(fields=['user', 'created_at']),
            models.Index(fields=['success', 'created_at']),
        ]


class UserActivityEvent(models.Model):
    user = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name='activity_events')
    user_email_snapshot = models.CharField(max_length=150, blank=True, db_index=True)
    session_key = models.CharField(max_length=64, blank=True, db_index=True)
    category = models.CharField(max_length=32, db_index=True)
    action = models.CharField(max_length=80, db_index=True)
    path = models.CharField(max_length=200, blank=True, db_index=True)
    feature = models.CharField(max_length=64, blank=True, db_index=True)
    status = models.CharField(max_length=16, default='success', db_index=True)
    status_code = models.PositiveIntegerField(default=200)
    duration_ms = models.PositiveIntegerField(default=0)
    browser = models.CharField(max_length=64, blank=True)
    os = models.CharField(max_length=64, blank=True)
    device_type = models.CharField(max_length=24, blank=True, db_index=True)
    approx_location = models.CharField(max_length=120, blank=True)
    ip_hash = models.CharField(max_length=64, blank=True, db_index=True)
    metadata = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ['-created_at', '-id']
        indexes = [
            models.Index(fields=['user', '-created_at']),
            models.Index(fields=['user', 'category', '-created_at']),
            models.Index(fields=['user', 'action', '-created_at']),
            models.Index(fields=['category', '-created_at']),
            models.Index(fields=['status', '-created_at']),
        ]


class AdminAuditLog(models.Model):
    """
    Append-only tamper-resistant cryptographic hash-chained ledger of administrative actions.
    """
    actor = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name='admin_audit_entries')
    actor_email = models.CharField(max_length=150, db_index=True)
    actor_role = models.CharField(max_length=32, default='admin')
    action = models.CharField(max_length=80, db_index=True)
    target_user_id = models.PositiveIntegerField(null=True, blank=True, db_index=True)
    target_label = models.CharField(max_length=160, blank=True)
    ip_hash = models.CharField(max_length=64, blank=True)
    user_agent = models.CharField(max_length=200, blank=True)
    metadata = models.JSONField(default=dict, blank=True)
    prev_hash = models.CharField(max_length=64, blank=True)
    entry_hash = models.CharField(max_length=64, unique=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ['-id']

    def compute_hash(self, ts_iso: str) -> str:
        payload = json.dumps(
            {
                'prev_hash': self.prev_hash,
                'ts': ts_iso,
                'actor_email': self.actor_email,
                'actor_role': self.actor_role,
                'action': self.action,
                'target_user_id': self.target_user_id,
                'target_label': self.target_label,
                'ip_hash': self.ip_hash,
                'metadata': self.metadata or {},
            },
            sort_keys=True,
            separators=(',', ':'),
            default=str,
        )
        return hashlib.sha256(payload.encode('utf-8')).hexdigest()

    def save(self, *args, **kwargs):
        if self.pk is not None:
            raise PermissionError('AdminAuditLog entries are append-only and cannot be modified.')
        super().save(*args, **kwargs)


class PlatformSettings(models.Model):
    singleton_key = models.PositiveSmallIntegerField(default=1, unique=True)
    feature_chat = models.BooleanField(default=True)
    feature_agents = models.BooleanField(default=True)
    feature_arena = models.BooleanField(default=True)
    feature_research = models.BooleanField(default=True)
    feature_knowledge = models.BooleanField(default=True)
    feature_prompts = models.BooleanField(default=True)
    feature_voice = models.BooleanField(default=True)
    feature_web_search = models.BooleanField(default=True)
    default_search_mode = models.CharField(max_length=16, default='auto')
    feature_face_auth = models.BooleanField(default=True)
    feature_passkeys = models.BooleanField(default=True)
    feature_registration = models.BooleanField(default=True)
    default_daily_ai_requests = models.PositiveIntegerField(default=250)
    default_daily_tokens = models.PositiveIntegerField(default=250000)
    max_upload_mb = models.PositiveIntegerField(default=10)
    activity_retention_days = models.PositiveIntegerField(default=90)
    api_log_retention_days = models.PositiveIntegerField(default=90)
    device_retention_days = models.PositiveIntegerField(default=180)
    location_retention_days = models.PositiveIntegerField(default=90)
    require_admin_2fa = models.BooleanField(default=False)
    maintenance_mode = models.BooleanField(default=False)
    privacy_notice_version = models.CharField(max_length=32, default='2026.12')
    updated_by = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL)
    updated_at = models.DateTimeField(auto_now=True)

    @classmethod
    def get_solo(cls):
        obj, _ = cls.objects.get_or_create(singleton_key=1)
        return obj


class EmailDeliveryLog(models.Model):
    """
    Sanitized Resend email delivery, OTP verification outcome, and quota telemetry
    exclusively for protected Admin Panel visibility. Never stores raw OTP codes or email bodies.
    """
    user = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name='email_logs')
    recipient_email = models.CharField(max_length=150, blank=True, db_index=True)
    category = models.CharField(max_length=32, db_index=True)
    resend_email_id = models.CharField(max_length=120, blank=True, db_index=True)
    provider = models.CharField(max_length=24, default='resend', db_index=True)
    mode = models.CharField(max_length=16, default='testing', db_index=True)
    delivery_status = models.CharField(max_length=24, default='sent', db_index=True)
    verification_outcome = models.CharField(max_length=24, blank=True, db_index=True)
    attempts_count = models.PositiveSmallIntegerField(default=0)
    credits_used = models.PositiveSmallIntegerField(default=0)
    webhook_event = models.CharField(max_length=64, blank=True)
    ip_hash = models.CharField(max_length=64, blank=True, db_index=True)
    error_detail = models.CharField(max_length=255, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    delivered_at = models.DateTimeField(null=True, blank=True)
    verified_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ['-created_at', '-id']
        indexes = [
            models.Index(fields=['provider', 'created_at']),
            models.Index(fields=['category', 'created_at']),
            models.Index(fields=['delivery_status', 'created_at']),
        ]


class WebSearchLog(models.Model):
    """
    Sanitized real-time internet search telemetry & quota monitoring for Admin Portal.
    Stores query previews only when user search_analytics_consent is enabled.
    """
    user = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name='web_search_logs')
    intent = models.CharField(max_length=32, default='general_web', db_index=True)
    search_mode = models.CharField(max_length=16, default='auto', db_index=True)
    provider_used = models.CharField(max_length=64, default='ddgs', db_index=True)
    model_id = models.CharField(max_length=120, blank=True, db_index=True)
    query_preview = models.CharField(max_length=255, blank=True)
    news_category = models.CharField(max_length=32, blank=True, default='')
    source_count = models.PositiveSmallIntegerField(default=0)
    rejected_count = models.PositiveSmallIntegerField(default=0)
    cache_hit = models.BooleanField(default=False, db_index=True)
    duration_ms = models.PositiveIntegerField(default=0)
    success = models.BooleanField(default=True, db_index=True)
    error_message = models.CharField(max_length=255, blank=True)
    diagnostics_detail = models.JSONField(default=dict, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ['-created_at', '-id']
        indexes = [
            models.Index(fields=['provider_used', 'created_at']),
            models.Index(fields=['success', 'created_at']),
            models.Index(fields=['model_id', 'created_at']),
        ]


class ProviderModelHealth(models.Model):
    """
    Persisted centralized health, verification, capability, and circuit-breaker telemetry
    for configured AI providers & models. Never stores raw credentials or API keys.
    """
    provider = models.CharField(max_length=32, db_index=True)
    model_id = models.CharField(max_length=160, db_index=True)
    display_name = models.CharField(max_length=180, blank=True)
    free_tier = models.BooleanField(default=True, db_index=True)
    context_window = models.PositiveIntegerField(null=True, blank=True)
    capabilities = models.JSONField(default=list, blank=True)
    supports_streaming = models.BooleanField(default=True)
    supports_multimodal = models.BooleanField(default=False)
    supports_tools = models.BooleanField(default=False)
    status = models.CharField(max_length=24, default='untested', db_index=True)
    available_for_selection = models.BooleanField(default=True, db_index=True)
    error_category = models.CharField(max_length=32, blank=True)
    last_error = models.CharField(max_length=255, blank=True)
    retry_after_until = models.DateTimeField(null=True, blank=True)
    circuit_open_until = models.DateTimeField(null=True, blank=True)
    consecutive_failures = models.PositiveIntegerField(default=0)
    success_count = models.PositiveIntegerField(default=0)
    failure_count = models.PositiveIntegerField(default=0)
    last_latency_ms = models.PositiveIntegerField(default=0)
    quota_info = models.JSONField(default=dict, blank=True)
    last_success_at = models.DateTimeField(null=True, blank=True)
    last_checked_at = models.DateTimeField(null=True, blank=True, db_index=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        unique_together = ('provider', 'model_id')
        ordering = ['provider', 'model_id']
        indexes = [
            models.Index(fields=['provider', 'status']),
            models.Index(fields=['available_for_selection', 'status']),
        ]
