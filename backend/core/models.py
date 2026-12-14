import uuid
from django.db import models
from django.contrib.auth.models import User
from django.utils import timezone


class Verification(models.Model):
    user = models.OneToOneField(User, on_delete=models.CASCADE)
    digest = models.CharField(max_length=128)
    expires = models.DateTimeField()
    attempts = models.PositiveIntegerField(default=0)
    last_sent_at = models.DateTimeField(default=timezone.now)


class Conversation(models.Model):
    uuid = models.UUIDField(default=uuid.uuid4, editable=False, db_index=True)
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='conversations')
    title = models.CharField(max_length=120, default='New conversation')
    is_pinned = models.BooleanField(default=False, db_index=True)
    is_archived = models.BooleanField(default=False, db_index=True)
    agent_slug = models.CharField(max_length=64, blank=True)
    provider = models.CharField(max_length=32, default='auto')
    model_id = models.CharField(max_length=120, blank=True)
    created = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        indexes = [
            models.Index(fields=['user', 'is_archived', '-is_pinned', '-updated_at']),
        ]


class Message(models.Model):
    conversation = models.ForeignKey(Conversation, on_delete=models.CASCADE, related_name='messages')
    role = models.CharField(max_length=16)
    content = models.TextField()
    model = models.CharField(max_length=100, blank=True)
    feedback = models.SmallIntegerField(default=0)
    duration_ms = models.PositiveIntegerField(default=0)
    token_count = models.PositiveIntegerField(default=0)
    citations = models.JSONField(default=list, blank=True)
    routing_info = models.JSONField(default=dict, blank=True)
    created = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)


class Passkey(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='legacy_passkeys')
    credential_id = models.CharField(max_length=1024, unique=True)
    public_key = models.BinaryField()
    sign_count = models.PositiveIntegerField(default=0)
    device_name = models.CharField(max_length=120, default='Device Passkey')
    created_at = models.DateTimeField(default=timezone.now)
    last_used_at = models.DateTimeField(null=True, blank=True)
