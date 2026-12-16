from django.db import models
from django.conf import settings
from django.contrib.auth.models import User


class UserProfile(models.Model):
    ROLE_CHOICES = [
        ('user', 'User'),
        ('moderator', 'Moderator'),
        ('admin', 'Administrator'),
        ('superadmin', 'Super Administrator'),
    ]
    STATUS_CHOICES = [
        ('active', 'Active'),
        ('suspended', 'Suspended'),
        ('deactivated', 'Deactivated'),
    ]

    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name='profile')
    role = models.CharField(max_length=24, choices=ROLE_CHOICES, default='user', db_index=True)
    account_status = models.CharField(max_length=24, choices=STATUS_CHOICES, default='active', db_index=True)
    suspended_reason = models.CharField(max_length=255, blank=True)
    daily_ai_request_limit = models.PositiveIntegerField(default=0)
    daily_token_limit = models.PositiveIntegerField(default=0)
    analytics_consent = models.BooleanField(default=True)
    search_analytics_consent = models.BooleanField(default=False)
    shared_support_access = models.BooleanField(default=False)
    admin_2fa_enabled = models.BooleanField(default=False)
    admin_2fa_secret_encrypted = models.BinaryField(null=True, blank=True)
    admin_last_verified_at = models.DateTimeField(null=True, blank=True)
    last_activity_at = models.DateTimeField(null=True, blank=True, db_index=True)
    auth_provider = models.CharField(max_length=24, default='email')
    email_verified = models.BooleanField(default=False)
    google_sub = models.CharField(max_length=128, blank=True, db_index=True)
    webauthn_user_handle = models.BinaryField(null=True, blank=True, unique=True)
    avatar_url = models.URLField(max_length=500, blank=True)
    language = models.CharField(max_length=16, default='en')
    timezone = models.CharField(max_length=64, default='UTC')
    theme = models.CharField(max_length=16, default='dark')
    font_size = models.CharField(max_length=16, default='md')
    reduced_motion = models.BooleanField(default=False)
    default_provider = models.CharField(max_length=32, default='auto')
    default_model = models.CharField(max_length=120, blank=True)
    default_agent = models.CharField(max_length=64, blank=True)
    response_length = models.CharField(max_length=16, default='balanced')
    creativity = models.FloatField(default=0.7)
    custom_instructions = models.TextField(blank=True)
    terms_accepted_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)


class PasswordResetToken(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='password_resets')
    digest = models.CharField(max_length=128)
    expires = models.DateTimeField()
    attempts = models.PositiveIntegerField(default=0)
    used = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)


class UserSessionMeta(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='session_metas')
    session_key = models.CharField(max_length=64, unique=True)
    user_agent = models.CharField(max_length=255, blank=True)
    browser = models.CharField(max_length=64, blank=True)
    os = models.CharField(max_length=64, blank=True)
    device_type = models.CharField(max_length=24, blank=True, default='Desktop')
    ip_address = models.CharField(max_length=64, blank=True)
    approx_location = models.CharField(max_length=120, blank=True)
    last_path = models.CharField(max_length=160, blank=True)
    is_revoked = models.BooleanField(default=False, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True)
    last_seen_at = models.DateTimeField(auto_now=True, db_index=True)


class AuditLog(models.Model):
    user = models.ForeignKey(User, null=True, blank=True, on_delete=models.SET_NULL, related_name='audit_logs')
    action = models.CharField(max_length=80, db_index=True)
    target = models.CharField(max_length=120, blank=True)
    metadata = models.JSONField(default=dict, blank=True)
    ip_address = models.CharField(max_length=64, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)


class PasskeyCredential(models.Model):
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='passkeys',
    )
    credential_id = models.BinaryField(unique=True)
    public_key = models.BinaryField()
    user_handle = models.BinaryField(default=b'')
    sign_count = models.PositiveBigIntegerField(default=0)
    device_name = models.CharField(max_length=150, default='My Device')
    aaguid = models.CharField(max_length=64, blank=True)
    device_type = models.CharField(max_length=32, blank=True)
    backed_up = models.BooleanField(default=False)
    transports = models.JSONField(default=list, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    last_used_at = models.DateTimeField(null=True, blank=True)
    is_active = models.BooleanField(default=True)

    def __str__(self):
        return self.device_name


class FaceTemplate(models.Model):
    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='face_template',
    )
    encrypted_embedding = models.BinaryField()
    encrypted_photo = models.BinaryField(null=True, blank=True)
    photo_mime_type = models.CharField(max_length=32, default='image/jpeg')
    engine = models.CharField(max_length=32, default='insightface')
    model_name = models.CharField(max_length=64, default='buffalo_sc')
    embedding_dim = models.PositiveIntegerField(default=512)
    sample_count = models.PositiveIntegerField(default=1)
    consent_given = models.BooleanField(default=False)
    allow_login = models.BooleanField(default=False)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    last_verified_at = models.DateTimeField(null=True, blank=True)

    def __str__(self):
        return f'FaceTemplate({self.user.email}, {self.engine}:{self.model_name})'
