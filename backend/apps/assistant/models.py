import uuid
from django.contrib.auth.models import User
from django.db import models
from django.utils import timezone


class AssistantProfile(models.Model):
    PRESET_CHOICES = [
        ('friendly', 'Friendly Companion'),
        ('professional', 'Professional Assistant'),
        ('study_coach', 'Study Coach'),
        ('productivity_coach', 'Productivity Coach'),
        ('coding_mentor', 'Coding Mentor'),
        ('motivational', 'Motivational Assistant'),
        ('custom', 'Custom Personality'),
    ]
    LENGTH_CHOICES = [
        ('concise', 'Concise'),
        ('balanced', 'Balanced'),
        ('detailed', 'Detailed'),
    ]

    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name='assistant_profile')
    assistant_name = models.CharField(max_length=64, default='NexusAI')
    personality_preset = models.CharField(max_length=32, choices=PRESET_CHOICES, default='friendly')
    communication_style = models.CharField(max_length=120, default='Warm, clear, structured, and helpful')
    tone = models.CharField(max_length=64, default='Encouraging & Direct')
    response_length = models.CharField(max_length=16, choices=LENGTH_CHOICES, default='balanced')
    preferred_language = models.CharField(max_length=16, default='auto')
    greeting_style = models.CharField(max_length=160, blank=True, default='')
    characteristics = models.JSONField(default=list, blank=True)
    avatar_url = models.URLField(max_length=500, blank=True)
    custom_instructions = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'assistant_profiles'


class ConsentPreference(models.Model):
    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name='assistant_consent')
    memory_enabled = models.BooleanField(default=True)
    auto_memory_extraction = models.BooleanField(default=True)
    chat_history_enabled = models.BooleanField(default=True)
    sensitive_memory_consent = models.BooleanField(default=False)
    activity_analysis_consent = models.BooleanField(default=True)
    auto_daily_summary = models.BooleanField(default=False)
    auto_weekly_summary = models.BooleanField(default=False)
    email_reminders_enabled = models.BooleanField(default=True)
    browser_notifications_enabled = models.BooleanField(default=False)
    retention_policy = models.CharField(max_length=40, default='until_user_deletion')
    memory_retention_days = models.PositiveIntegerField(default=365)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'consent_preferences'


class UserPreference(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='assistant_preferences')
    key = models.CharField(max_length=80, db_index=True)
    value = models.TextField()
    category = models.CharField(max_length=32, default='general', db_index=True)
    confidence = models.FloatField(default=0.9)
    source_conversation = models.ForeignKey(
        'core.Conversation',
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='derived_preferences',
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'user_preferences'
        unique_together = [('user', 'key')]
        indexes = [models.Index(fields=['user', 'category'])]


class UserMemory(models.Model):
    CATEGORY_CHOICES = [
        ('identity', 'Identity'),
        ('assistant_name', 'Assistant Name'),
        ('preference', 'Preference'),
        ('goal', 'Goal'),
        ('habit', 'Habit'),
        ('schedule', 'Schedule'),
        ('skill', 'Skill'),
        ('education', 'Education'),
        ('interest', 'Interest'),
        ('sensitive', 'Sensitive'),
        ('general', 'General'),
    ]
    SOURCE_CHOICES = [
        ('explicit', 'User Explicit'),
        ('inferred', 'AI Inferred'),
        ('corrected', 'User Corrected'),
    ]

    uuid = models.UUIDField(default=uuid.uuid4, editable=False, unique=True, db_index=True)
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='memories')
    category = models.CharField(max_length=24, choices=CATEGORY_CHOICES, default='general', db_index=True)
    memory_key = models.CharField(max_length=120, blank=True, db_index=True)
    content = models.TextField()
    confidence = models.FloatField(default=0.9)
    source_type = models.CharField(max_length=16, choices=SOURCE_CHOICES, default='explicit')
    source_conversation = models.ForeignKey(
        'core.Conversation',
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='memories',
    )
    is_sensitive = models.BooleanField(default=False, db_index=True)
    is_active = models.BooleanField(default=True, db_index=True)
    memory_type = models.CharField(max_length=24, default='semantic', db_index=True)
    importance = models.FloatField(default=0.7)
    structured_value = models.JSONField(default=dict, blank=True)
    version = models.PositiveIntegerField(default=1)
    conflict_status = models.CharField(max_length=24, default='none', db_index=True)
    conflict_note = models.CharField(max_length=255, blank=True)
    embedding_vector = models.JSONField(default=list, blank=True)
    sparse_vector = models.JSONField(default=dict, blank=True)
    last_accessed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'user_memories'
        ordering = ['-updated_at', '-id']
        indexes = [
            models.Index(fields=['user', 'is_active', 'category']),
            models.Index(fields=['user', 'memory_key']),
            models.Index(fields=['user', 'is_active', 'memory_type']),
        ]


class MemoryVersion(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='memory_versions')
    memory = models.ForeignKey(UserMemory, null=True, blank=True, on_delete=models.CASCADE, related_name='versions')
    memory_key = models.CharField(max_length=120, blank=True, db_index=True)
    version_number = models.PositiveIntegerField(default=1)
    previous_content = models.TextField(blank=True)
    new_content = models.TextField(blank=True)
    previous_structured_value = models.JSONField(default=dict, blank=True)
    new_structured_value = models.JSONField(default=dict, blank=True)
    change_reason = models.CharField(max_length=32, default='created')
    source_message_id = models.PositiveIntegerField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        db_table = 'memory_versions'
        ordering = ['-version_number', '-id']
        indexes = [models.Index(fields=['user', 'memory_key', '-version_number'])]


class MemoryEmbedding(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='memory_embeddings')
    memory = models.OneToOneField(UserMemory, on_delete=models.CASCADE, related_name='embedding_record')
    embedding_model = models.CharField(max_length=80, default='gemini-embedding-001')
    dimensions = models.PositiveIntegerField(default=512)
    embedding_vector = models.JSONField(default=list, blank=True)
    sparse_vector = models.JSONField(default=dict, blank=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'memory_embeddings'
        indexes = [models.Index(fields=['user', 'embedding_model'])]


class MemorySource(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='memory_sources')
    memory = models.ForeignKey(UserMemory, on_delete=models.CASCADE, related_name='sources')
    conversation = models.ForeignKey('core.Conversation', null=True, blank=True, on_delete=models.SET_NULL, related_name='memory_sources')
    message = models.ForeignKey('core.Message', null=True, blank=True, on_delete=models.SET_NULL, related_name='memory_sources')
    excerpt = models.TextField(blank=True)
    language = models.CharField(max_length=24, blank=True, default='en')
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        db_table = 'memory_sources'
        ordering = ['-created_at', '-id']
        indexes = [models.Index(fields=['user', '-created_at'])]


class MemoryOperationLog(models.Model):
    user = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name='memory_operation_logs')
    operation = models.CharField(max_length=24, db_index=True)
    status = models.CharField(max_length=16, default='success', db_index=True)
    provider_used = models.CharField(max_length=64, blank=True)
    facts_extracted = models.PositiveIntegerField(default=0)
    facts_saved = models.PositiveIntegerField(default=0)
    memories_retrieved = models.PositiveIntegerField(default=0)
    duration_ms = models.PositiveIntegerField(default=0)
    error_message = models.CharField(max_length=255, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        db_table = 'memory_operation_logs'
        ordering = ['-created_at', '-id']
        indexes = [
            models.Index(fields=['operation', 'status', '-created_at']),
            models.Index(fields=['-created_at']),
        ]


class ConversationSummary(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='conversation_summaries')
    conversation = models.OneToOneField(
        'core.Conversation',
        on_delete=models.CASCADE,
        related_name='assistant_summary',
    )
    summary_text = models.TextField()
    topics = models.JSONField(default=list, blank=True)
    last_message_id = models.PositiveIntegerField(default=0)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'conversation_summaries'
        indexes = [models.Index(fields=['user', '-updated_at'])]


class UserGoal(models.Model):
    CATEGORY_CHOICES = [
        ('personal', 'Personal'),
        ('educational', 'Educational'),
        ('professional', 'Professional'),
        ('fitness', 'Fitness'),
        ('financial', 'Financial'),
        ('skill', 'Skill Development'),
        ('custom', 'Custom'),
    ]
    STATUS_CHOICES = [
        ('active', 'Active'),
        ('paused', 'Paused'),
        ('completed', 'Completed'),
        ('archived', 'Archived'),
    ]

    uuid = models.UUIDField(default=uuid.uuid4, editable=False, unique=True, db_index=True)
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='goals')
    title = models.CharField(max_length=160)
    description = models.TextField(blank=True)
    category = models.CharField(max_length=24, choices=CATEGORY_CHOICES, default='personal', db_index=True)
    priority = models.CharField(max_length=16, default='medium')
    status = models.CharField(max_length=16, choices=STATUS_CHOICES, default='active', db_index=True)
    target_value = models.FloatField(default=100.0)
    current_value = models.FloatField(default=0.0)
    unit = models.CharField(max_length=24, default='%')
    progress_pct = models.FloatField(default=0.0)
    deadline = models.DateField(null=True, blank=True, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'user_goals'
        ordering = ['status', 'deadline', '-updated_at']
        indexes = [models.Index(fields=['user', 'status', 'deadline'])]


class GoalMilestone(models.Model):
    goal = models.ForeignKey(UserGoal, on_delete=models.CASCADE, related_name='milestones')
    title = models.CharField(max_length=180)
    is_completed = models.BooleanField(default=False)
    completed_at = models.DateTimeField(null=True, blank=True)
    due_date = models.DateField(null=True, blank=True)
    order_index = models.PositiveIntegerField(default=0)

    class Meta:
        db_table = 'goal_milestones'
        ordering = ['order_index', 'id']


class UserHabit(models.Model):
    FREQ_CHOICES = [
        ('daily', 'Daily'),
        ('weekly', 'Weekly'),
        ('custom', 'Custom'),
    ]
    STATUS_CHOICES = [
        ('active', 'Active'),
        ('paused', 'Paused'),
        ('archived', 'Archived'),
    ]

    uuid = models.UUIDField(default=uuid.uuid4, editable=False, unique=True, db_index=True)
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='habits')
    goal = models.ForeignKey(UserGoal, null=True, blank=True, on_delete=models.SET_NULL, related_name='habits')
    title = models.CharField(max_length=160)
    category = models.CharField(max_length=32, default='health')
    frequency = models.CharField(max_length=16, choices=FREQ_CHOICES, default='daily')
    custom_days = models.JSONField(default=list, blank=True)
    target_count = models.FloatField(default=1.0)
    unit = models.CharField(max_length=24, default='times')
    reminder_time = models.CharField(max_length=10, blank=True, default='')
    status = models.CharField(max_length=16, choices=STATUS_CHOICES, default='active', db_index=True)
    current_streak = models.PositiveIntegerField(default=0)
    best_streak = models.PositiveIntegerField(default=0)
    last_completed_date = models.DateField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'user_habits'
        ordering = ['status', '-current_streak', 'title']
        indexes = [models.Index(fields=['user', 'status'])]


class HabitLog(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='habit_logs')
    habit = models.ForeignKey(UserHabit, on_delete=models.CASCADE, related_name='logs')
    log_date = models.DateField(db_index=True)
    completed = models.BooleanField(default=True)
    value_logged = models.FloatField(default=1.0)
    note = models.CharField(max_length=240, blank=True)
    source = models.CharField(max_length=24, default='manual_checkin')
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'habit_logs'
        unique_together = [('habit', 'log_date')]
        ordering = ['-log_date', '-id']
        indexes = [models.Index(fields=['user', '-log_date'])]


class UserRoutine(models.Model):
    uuid = models.UUIDField(default=uuid.uuid4, editable=False, unique=True, db_index=True)
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='routines')
    routine_date = models.DateField(db_index=True)
    scope = models.CharField(max_length=16, default='daily')
    title = models.CharField(max_length=160)
    timezone_name = models.CharField(max_length=64, default='UTC')
    status = models.CharField(max_length=16, default='draft', db_index=True)
    ai_generated = models.BooleanField(default=True)
    notes = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'user_routines'
        ordering = ['-routine_date', '-created_at']
        indexes = [models.Index(fields=['user', 'routine_date', 'status'])]


class RoutineTask(models.Model):
    PRIORITY_CHOICES = [
        ('low', 'Low'),
        ('medium', 'Medium'),
        ('high', 'High'),
        ('urgent', 'Urgent'),
    ]
    STATUS_CHOICES = [
        ('pending', 'Pending'),
        ('approved', 'Approved'),
        ('in_progress', 'In Progress'),
        ('completed', 'Completed'),
        ('skipped', 'Skipped'),
    ]

    uuid = models.UUIDField(default=uuid.uuid4, editable=False, unique=True, db_index=True)
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='routine_tasks')
    routine = models.ForeignKey(UserRoutine, null=True, blank=True, on_delete=models.SET_NULL, related_name='tasks')
    goal = models.ForeignKey(UserGoal, null=True, blank=True, on_delete=models.SET_NULL, related_name='tasks')
    habit = models.ForeignKey(UserHabit, null=True, blank=True, on_delete=models.SET_NULL, related_name='tasks')
    title = models.CharField(max_length=180)
    description = models.TextField(blank=True)
    category = models.CharField(max_length=32, default='work', db_index=True)
    priority = models.CharField(max_length=16, choices=PRIORITY_CHOICES, default='medium', db_index=True)
    task_date = models.DateField(db_index=True)
    start_time = models.TimeField(null=True, blank=True)
    end_time = models.TimeField(null=True, blank=True)
    estimated_minutes = models.PositiveIntegerField(default=30)
    actual_minutes = models.PositiveIntegerField(default=0)
    recurrence = models.CharField(max_length=16, default='none')
    is_break = models.BooleanField(default=False)
    status = models.CharField(max_length=16, choices=STATUS_CHOICES, default='approved', db_index=True)
    user_approved = models.BooleanField(default=True)
    order_index = models.PositiveIntegerField(default=0)
    completed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'routine_tasks'
        ordering = ['task_date', 'start_time', 'order_index', 'id']
        indexes = [models.Index(fields=['user', 'task_date', 'status'])]


class DailyActivity(models.Model):
    SOURCE_CHOICES = [
        ('user_reported', 'User Reported'),
        ('nexus_observed', 'NexusAI Observed'),
        ('task_completed', 'Task Completed'),
    ]

    uuid = models.UUIDField(default=uuid.uuid4, editable=False, unique=True, db_index=True)
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='daily_activities')
    goal = models.ForeignKey(UserGoal, null=True, blank=True, on_delete=models.SET_NULL, related_name='activities')
    task = models.ForeignKey(RoutineTask, null=True, blank=True, on_delete=models.SET_NULL, related_name='activities')
    title = models.CharField(max_length=180)
    category = models.CharField(max_length=32, default='working', db_index=True)
    activity_date = models.DateField(db_index=True)
    duration_minutes = models.PositiveIntegerField(default=30)
    source_type = models.CharField(max_length=24, choices=SOURCE_CHOICES, default='user_reported', db_index=True)
    notes = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'daily_activities'
        ordering = ['-activity_date', '-created_at']
        indexes = [models.Index(fields=['user', '-activity_date', 'category'])]


class Reminder(models.Model):
    STATUS_CHOICES = [
        ('scheduled', 'Scheduled'),
        ('sent', 'Sent'),
        ('snoozed', 'Snoozed'),
        ('cancelled', 'Cancelled'),
        ('failed', 'Failed'),
    ]

    uuid = models.UUIDField(default=uuid.uuid4, editable=False, unique=True, db_index=True)
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='reminders')
    task = models.ForeignKey(RoutineTask, null=True, blank=True, on_delete=models.SET_NULL, related_name='reminders')
    goal = models.ForeignKey(UserGoal, null=True, blank=True, on_delete=models.SET_NULL, related_name='reminders')
    habit = models.ForeignKey(UserHabit, null=True, blank=True, on_delete=models.SET_NULL, related_name='reminders')
    title = models.CharField(max_length=180)
    message = models.TextField(blank=True)
    category = models.CharField(max_length=24, default='one_time')
    remind_at = models.DateTimeField(db_index=True)
    timezone_name = models.CharField(max_length=64, default='UTC')
    recurrence = models.CharField(max_length=24, default='none')
    channels = models.JSONField(default=list, blank=True)
    status = models.CharField(max_length=16, choices=STATUS_CHOICES, default='scheduled', db_index=True)
    snoozed_until = models.DateTimeField(null=True, blank=True)
    retry_count = models.PositiveSmallIntegerField(default=0)
    last_triggered_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'reminders'
        ordering = ['remind_at', 'id']
        indexes = [models.Index(fields=['user', 'status', 'remind_at'])]


class ReminderDelivery(models.Model):
    reminder = models.ForeignKey(Reminder, on_delete=models.CASCADE, related_name='deliveries')
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='reminder_deliveries')
    channel = models.CharField(max_length=24, default='in_app')
    status = models.CharField(max_length=24, default='delivered')
    detail = models.CharField(max_length=255, blank=True)
    triggered_at = models.DateTimeField(default=timezone.now, db_index=True)

    class Meta:
        db_table = 'reminder_deliveries'
        ordering = ['-triggered_at']
        indexes = [models.Index(fields=['user', '-triggered_at'])]


class JournalEntry(models.Model):
    uuid = models.UUIDField(default=uuid.uuid4, editable=False, unique=True, db_index=True)
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='journal_entries')
    entry_date = models.DateField(db_index=True)
    title = models.CharField(max_length=180, default='Daily Reflection')
    content = models.TextField(blank=True)
    ai_draft = models.TextField(blank=True)
    is_ai_assisted = models.BooleanField(default=False)
    user_approved = models.BooleanField(default=True)
    mood = models.CharField(max_length=32, blank=True)
    tags = models.JSONField(default=list, blank=True)
    period_type = models.CharField(max_length=16, default='daily')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'journal_entries'
        ordering = ['-entry_date', '-updated_at']
        indexes = [models.Index(fields=['user', '-entry_date'])]


class ProductivitySummary(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='productivity_summaries')
    period_type = models.CharField(max_length=16, default='weekly', db_index=True)
    period_start = models.DateField(db_index=True)
    period_end = models.DateField()
    metrics = models.JSONField(default=dict, blank=True)
    summary_text = models.TextField(blank=True)
    recommendations = models.JSONField(default=list, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'productivity_summaries'
        ordering = ['-period_start', '-created_at']
        indexes = [models.Index(fields=['user', 'period_type', '-period_start'])]
