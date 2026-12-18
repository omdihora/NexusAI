from django.db import models
from django.contrib.auth.models import User


class Notification(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='notifications')
    title = models.CharField(max_length=140)
    message = models.TextField()
    kind = models.CharField(max_length=24, default='info')
    category = models.CharField(max_length=32, default='system', db_index=True)
    action_url = models.CharField(max_length=200, blank=True)
    reminder_id = models.PositiveIntegerField(null=True, blank=True, db_index=True)
    is_read = models.BooleanField(default=False, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']
