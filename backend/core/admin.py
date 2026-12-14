from django.contrib import admin
from .models import Verification, Conversation, Message, Passkey


@admin.register(Conversation)
class ConversationAdmin(admin.ModelAdmin):
    list_display = ('id', 'user', 'title', 'provider', 'is_pinned', 'is_archived', 'updated_at')
    search_fields = ('title', 'user__email')
    list_filter = ('provider', 'is_pinned', 'is_archived')


@admin.register(Message)
class MessageAdmin(admin.ModelAdmin):
    list_display = ('id', 'conversation', 'role', 'model', 'feedback', 'created')
    list_filter = ('role', 'feedback')


@admin.register(Passkey)
class PasskeyAdmin(admin.ModelAdmin):
    list_display = ('id', 'user', 'device_name', 'sign_count', 'created_at', 'last_used_at')


@admin.register(Verification)
class VerificationAdmin(admin.ModelAdmin):
    list_display = ('user', 'expires', 'attempts', 'last_sent_at')
