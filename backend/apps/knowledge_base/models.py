import uuid
from django.db import models
from django.contrib.auth.models import User


class KnowledgeDocument(models.Model):
    uuid = models.UUIDField(default=uuid.uuid4, editable=False, unique=True)
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='knowledge_documents')
    filename = models.CharField(max_length=255)
    file_type = models.CharField(max_length=20)
    file_size = models.PositiveIntegerField(default=0)
    chunk_count = models.PositiveIntegerField(default=0)
    status = models.CharField(max_length=24, default='indexed')
    external_ai_consent = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)


class DocumentChunk(models.Model):
    document = models.ForeignKey(KnowledgeDocument, on_delete=models.CASCADE, related_name='chunks')
    chunk_index = models.PositiveIntegerField()
    page_number = models.PositiveIntegerField(null=True, blank=True)
    section_label = models.CharField(max_length=120, blank=True)
    content = models.TextField()
    vector_json = models.JSONField(default=dict, blank=True)
    embedding_vector = models.JSONField(default=list, blank=True)
    token_count = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ['chunk_index']
