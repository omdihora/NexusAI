import uuid
from django.db import models
from django.contrib.auth.models import User


class CustomAgent(models.Model):
    uuid = models.UUIDField(default=uuid.uuid4, editable=False, unique=True)
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='custom_agents')
    name = models.CharField(max_length=100)
    slug = models.CharField(max_length=120, db_index=True)
    icon = models.CharField(max_length=40, default='Bot')
    description = models.TextField(blank=True)
    system_prompt = models.TextField()
    instructions = models.TextField(blank=True)
    provider = models.CharField(max_length=32, default='auto')
    model_id = models.CharField(max_length=120, blank=True)
    temperature = models.FloatField(default=0.5)
    max_tokens = models.PositiveIntegerField(default=1024)
    enabled_tools = models.JSONField(default=list, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)


class AgentExecution(models.Model):
    uuid = models.UUIDField(default=uuid.uuid4, editable=False, unique=True)
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='agent_executions')
    agent_slug = models.CharField(max_length=120)
    custom_agent = models.ForeignKey(CustomAgent, null=True, blank=True, on_delete=models.SET_NULL)
    objective = models.TextField()
    plan = models.JSONField(default=list, blank=True)
    status = models.CharField(max_length=32, default='pending', db_index=True)
    final_response = models.TextField(blank=True)
    error_message = models.TextField(blank=True)
    duration_ms = models.PositiveIntegerField(default=0)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)


class AgentExecutionStep(models.Model):
    execution = models.ForeignKey(AgentExecution, on_delete=models.CASCADE, related_name='steps')
    step_number = models.PositiveIntegerField()
    title = models.CharField(max_length=180)
    tool_name = models.CharField(max_length=64, blank=True)
    status = models.CharField(max_length=32, default='pending')
    input_data = models.JSONField(default=dict, blank=True)
    output_data = models.JSONField(default=dict, blank=True)
    requires_confirmation = models.BooleanField(default=False)
    confirmed = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['step_number']
