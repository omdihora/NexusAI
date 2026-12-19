import uuid
from django.db import models
from django.contrib.auth.models import User
from django.utils import timezone


class Verification(models.Model):
    user = models.OneToOneField(User, on_delete=models.CASCADE)
    purpose = models.CharField(max_length=24, default='register')
    digest = models.CharField(max_length=128)
    expires = models.DateTimeField()
    attempts = models.PositiveIntegerField(default=0)
    locked_until = models.DateTimeField(null=True, blank=True)
    last_sent_at = models.DateTimeField(default=timezone.now)


class Conversation(models.Model):
    uuid = models.UUIDField(default=uuid.uuid4, editable=False, db_index=True)
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='conversations')
    title = models.CharField(max_length=120, default='New conversation')
    is_pinned = models.BooleanField(default=False, db_index=True)
    is_archived = models.BooleanField(default=False, db_index=True)
    is_temporary = models.BooleanField(default=False, db_index=True)
    shared_with_admin = models.BooleanField(default=False, db_index=True)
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


class ConversationAttachment(models.Model):
    uuid = models.UUIDField(default=uuid.uuid4, editable=False, unique=True, db_index=True)
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='chat_attachments')
    conversation = models.ForeignKey(Conversation, on_delete=models.CASCADE, related_name='attachments')
    message = models.ForeignKey(Message, null=True, blank=True, on_delete=models.SET_NULL, related_name='attachments')
    filename = models.CharField(max_length=255)
    ext = models.CharField(max_length=20)
    mime_type = models.CharField(max_length=120)
    file_size = models.PositiveIntegerField(default=0)
    kind = models.CharField(max_length=24, default='document')
    page_count = models.PositiveIntegerField(default=1)
    is_scanned = models.BooleanField(default=False)
    ocr_languages = models.CharField(max_length=64, blank=True)
    status = models.CharField(max_length=24, default='ready')
    error_message = models.TextField(blank=True)
    extracted_text = models.TextField(blank=True)
    analysis_metadata = models.JSONField(default=dict, blank=True)
    knowledge_document = models.ForeignKey(
        'knowledge_base.KnowledgeDocument',
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='chat_attachments',
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['created_at', 'id']
        indexes = [
            models.Index(fields=['conversation', 'user', 'created_at']),
        ]


class AttachmentVisualAsset(models.Model):
    attachment = models.ForeignKey(ConversationAttachment, on_delete=models.CASCADE, related_name='visual_assets')
    page_number = models.PositiveIntegerField(default=1)
    label = models.CharField(max_length=120, blank=True)
    mime_type = models.CharField(max_length=64, default='image/jpeg')
    width = models.PositiveIntegerField(default=0)
    height = models.PositiveIntegerField(default=0)
    is_preview = models.BooleanField(default=False)
    image_bytes = models.BinaryField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['page_number', 'id']


class Passkey(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='legacy_passkeys')
    credential_id = models.CharField(max_length=1024, unique=True)
    public_key = models.BinaryField()
    sign_count = models.PositiveIntegerField(default=0)
    device_name = models.CharField(max_length=120, default='Device Passkey')
    created_at = models.DateTimeField(default=timezone.now)
    last_used_at = models.DateTimeField(null=True, blank=True)
