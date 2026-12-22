from django.contrib import admin
from .models import (
    AuditLog,
    FaceTemplate,
    LoginHistory,
    LoginLocation,
    PasskeyCredential,
    PasswordResetToken,
    UserDevice,
    UserProfile,
    UserSession,
    UserSessionMeta,
    VoiceChallenge,
    VoiceProfile,
    VoiceSettings,
    VoiceVerificationLog,
)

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


@admin.register(VoiceProfile)
class VoiceProfileAdmin(admin.ModelAdmin):
    # Never expose encrypted/raw biometric embeddings in admin forms or list views
    exclude = ('protected',)
    list_display = ('id', 'user', 'is_enrolled', 'is_enabled', 'samples', 'enrollment_quality', 'model', 'consent_at', 'last_verified', 'updated_at')
    list_filter = ('is_enrolled', 'is_enabled', 'model')
    search_fields = ('user__email', 'user__username')
    readonly_fields = ('samples', 'dimensions', 'enrollment_quality', 'model', 'consent_at', 'last_verified', 'created_at', 'updated_at')
    actions = ('disable_voice_auth', 'enable_voice_auth', 'revoke_voice_profile')

    @admin.action(description='Disable voice authentication for selected profiles')
    def disable_voice_auth(self, request, queryset):
        cnt = queryset.update(is_enabled=False)
        AuditLog.objects.create(user=request.user, action='admin.voice_disabled', metadata={'count': cnt})

    @admin.action(description='Enable voice authentication for selected profiles')
    def enable_voice_auth(self, request, queryset):
        cnt = queryset.update(is_enabled=True)
        AuditLog.objects.create(user=request.user, action='admin.voice_enabled', metadata={'count': cnt})

    @admin.action(description='Revoke & delete biometric voice profile')
    def revoke_voice_profile(self, request, queryset):
        uids = list(queryset.values_list('user_id', flat=True))
        cnt, _ = queryset.delete()
        AuditLog.objects.create(user=request.user, action='admin.voice_revoked', metadata={'count': cnt, 'user_ids': uids[:50]})


@admin.register(VoiceVerificationLog)
class VoiceVerificationLogAdmin(admin.ModelAdmin):
    list_display = ('id', 'user', 'verification_type', 'verification_result', 'similarity_score', 'spoof_detection_result', 'failure_reason', 'timestamp')
    list_filter = ('verification_type', 'verification_result', 'spoof_detection_result')
    search_fields = ('user__email', 'user__username', 'failure_reason')
    readonly_fields = ('user', 'verification_type', 'verification_result', 'similarity_score', 'spoof_detection_result', 'failure_reason', 'timestamp')


@admin.register(VoiceChallenge)
class VoiceChallengeAdmin(admin.ModelAdmin):
    list_display = ('id', 'user', 'challenge_text', 'created_at', 'expires_at', 'used_at')
    list_filter = ('used_at',)
    search_fields = ('user__email', 'challenge_text')
    readonly_fields = ('id', 'created_at', 'expires_at', 'used_at')


@admin.register(VoiceSettings)
class VoiceSettingsAdmin(admin.ModelAdmin):
    list_display = ('id', 'user', 'assistant_nickname', 'wake_word_enabled', 'voice_login_enabled', 'owner_only_commands', 'updated_at')
    list_filter = ('wake_word_enabled', 'voice_login_enabled', 'owner_only_commands')
    search_fields = ('user__email', 'assistant_nickname')
