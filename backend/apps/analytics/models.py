from django.db import models
from django.contrib.auth.models import User


class APIUsageRecord(models.Model):
    user = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name='api_usage')
    provider = models.CharField(max_length=32, db_index=True)
    model_id = models.CharField(max_length=120, blank=True)
    endpoint = models.CharField(max_length=80)
    status_code = models.PositiveIntegerField(default=200)
    duration_ms = models.PositiveIntegerField(default=0)
    prompt_tokens = models.PositiveIntegerField(default=0)
    completion_tokens = models.PositiveIntegerField(default=0)
    success = models.BooleanField(default=True, db_index=True)
    error_message = models.CharField(max_length=255, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
