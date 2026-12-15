from django.contrib import admin
from .models import APIUsageRecord, AdminAuditLog, PlatformSettings, UserActivityEvent

admin.site.register(APIUsageRecord)
admin.site.register(PlatformSettings)


@admin.register(UserActivityEvent)
class UserActivityEventAdmin(admin.ModelAdmin):
    list_display = ('id', 'user_email_snapshot', 'category', 'action', 'status', 'device_type', 'created_at')
    list_filter = ('category', 'status', 'device_type')
    search_fields = ('user_email_snapshot', 'action', 'path', 'feature')


@admin.register(AdminAuditLog)
class AdminAuditLogAdmin(admin.ModelAdmin):
    list_display = ('id', 'actor_email', 'actor_role', 'action', 'target_label', 'created_at')
    list_filter = ('action', 'actor_role')
    search_fields = ('actor_email', 'target_label', 'action')

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False
