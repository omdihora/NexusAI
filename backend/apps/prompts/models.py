import uuid
from django.db import models
from django.contrib.auth.models import User


class PromptTemplate(models.Model):
    uuid = models.UUIDField(default=uuid.uuid4, editable=False, unique=True)
    user = models.ForeignKey(User, null=True, blank=True, on_delete=models.CASCADE, related_name='custom_prompts')
    title = models.CharField(max_length=140)
    category = models.CharField(max_length=64, db_index=True)
    description = models.CharField(max_length=280, blank=True)
    content = models.TextField()
    is_system = models.BooleanField(default=False, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)


class FavoritePrompt(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='favorite_prompts')
    prompt = models.ForeignKey(PromptTemplate, on_delete=models.CASCADE, related_name='favorited_by')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        unique_together = ('user', 'prompt')


class SavedResponse(models.Model):
    uuid = models.UUIDField(default=uuid.uuid4, editable=False, unique=True)
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='saved_responses')
    conversation_id = models.IntegerField(null=True, blank=True)
    title = models.CharField(max_length=160)
    content = models.TextField()
    model = models.CharField(max_length=120, blank=True)
    tags = models.JSONField(default=list, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)


class ModelComparison(models.Model):
    uuid = models.UUIDField(default=uuid.uuid4, editable=False, unique=True)
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='model_comparisons')
    prompt = models.TextField()
    models_json = models.JSONField(default=list)
    results_json = models.JSONField(default=list)
    preferred_model = models.CharField(max_length=120, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
