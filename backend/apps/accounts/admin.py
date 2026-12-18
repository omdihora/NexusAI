from django.contrib import admin
from .models import AuditLog, FaceTemplate, LoginHistory, LoginLocation, PasskeyCredential, PasswordResetToken, UserDevice, UserProfile, UserSession, UserSessionMeta

admin.site.register(UserProfile)
admin.site.register(PasswordResetToken)
admin.site.register(UserSessionMeta)
admin.site.register(AuditLog)
admin.site.register(FaceTemplate)
admin.site.register(UserDevice)
admin.site.register(UserSession)
admin.site.register(LoginHistory)
admin.site.register(LoginLocation)


@admin.register(PasskeyCredential)
class PasskeyCredentialAdmin(admin.ModelAdmin):
    list_display = ('id', 'user', 'device_name', 'sign_count', 'is_active', 'created_at', 'last_used_at')
    list_filter = ('is_active',)
    search_fields = ('device_name', 'user__email')
