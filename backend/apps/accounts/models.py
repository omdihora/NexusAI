import uuid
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
    location_consent_status = models.CharField(max_length=24, default='unset', db_index=True)
    retain_precise_coordinates = models.BooleanField(default=False)
    location_consent_updated_at = models.DateTimeField(null=True, blank=True)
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


class UserDevice(models.Model):
    """
    Recognized browser/device records linked to a user via a cryptographically random
    first-party identifier (no invasive hardware fingerprinting).
    All reported device metadata is treated as unverified client-reported info.
    """
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='devices')
    device_id = models.CharField(max_length=64, db_index=True)
    device_category = models.CharField(max_length=24, default='Unknown', db_index=True)
    device_brand = models.CharField(max_length=80, default='Not Available')
    device_model = models.CharField(max_length=120, default='Not Available')
    os_name = models.CharField(max_length=64, default='Unknown', db_index=True)
    os_version = models.CharField(max_length=64, default='Not Available')
    browser_name = models.CharField(max_length=64, default='Unknown', db_index=True)
    browser_version = models.CharField(max_length=64, default='Not Available')
    screen_resolution = models.CharField(max_length=32, default='Not Available')
    browser_language = models.CharField(max_length=32, default='Unknown')
    timezone = models.CharField(max_length=64, default='UTC')
    user_agent = models.CharField(max_length=512, blank=True)
    client_hints = models.JSONField(default=dict, blank=True)
    metadata_verified = models.BooleanField(default=False)
    is_trusted = models.BooleanField(default=False)
    login_count = models.PositiveIntegerField(default=1)
    first_login_at = models.DateTimeField(auto_now_add=True, db_index=True)
    last_login_at = models.DateTimeField(auto_now=True, db_index=True)
    last_ip_address = models.CharField(max_length=64, blank=True)
    last_approx_location = models.CharField(max_length=120, blank=True)

    class Meta:
        db_table = 'user_devices'
        ordering = ['-last_login_at', '-id']
        constraints = [
            models.UniqueConstraint(fields=['user', 'device_id'], name='uniq_user_device_id'),
        ]
        indexes = [
            models.Index(fields=['user', '-last_login_at']),
            models.Index(fields=['device_category', '-last_login_at']),
            models.Index(fields=['os_name', 'browser_name']),
        ]


class UserSession(models.Model):
    """
    Structured session lifecycle table tracking active/logged-out/revoked sessions,
    auth method, device linkage, heartbeat last_active_at, and logout_at timestamps.
    """
    STATUS_CHOICES = [
        ('active', 'Active'),
        ('logged_out', 'Logged Out'),
        ('revoked', 'Revoked'),
        ('expired', 'Expired'),
    ]

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='tracked_sessions')
    device = models.ForeignKey(UserDevice, null=True, blank=True, on_delete=models.SET_NULL, related_name='sessions')
    session_key = models.CharField(max_length=64, unique=True)
    session_meta = models.OneToOneField(
        UserSessionMeta,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='detailed_session',
    )
    auth_method = models.CharField(max_length=32, default='password', db_index=True)
    status = models.CharField(max_length=24, choices=STATUS_CHOICES, default='active', db_index=True)
    device_category = models.CharField(max_length=24, default='Unknown', db_index=True)
    device_brand = models.CharField(max_length=80, default='Not Available')
    device_model = models.CharField(max_length=120, default='Not Available')
    os_name = models.CharField(max_length=64, default='Unknown')
    os_version = models.CharField(max_length=64, default='Not Available')
    browser_name = models.CharField(max_length=64, default='Unknown')
    browser_version = models.CharField(max_length=64, default='Not Available')
    screen_resolution = models.CharField(max_length=32, default='Not Available')
    browser_language = models.CharField(max_length=32, default='Unknown')
    timezone = models.CharField(max_length=64, default='UTC')
    ip_address = models.CharField(max_length=64, blank=True)
    approx_location = models.CharField(max_length=120, blank=True)
    last_path = models.CharField(max_length=160, blank=True)
    login_at = models.DateTimeField(auto_now_add=True, db_index=True)
    last_active_at = models.DateTimeField(auto_now=True, db_index=True)
    logout_at = models.DateTimeField(null=True, blank=True, db_index=True)

    class Meta:
        db_table = 'user_sessions'
        ordering = ['-last_active_at', '-id']
        indexes = [
            models.Index(fields=['user', 'status', '-last_active_at']),
            models.Index(fields=['status', '-last_active_at']),
            models.Index(fields=['device', '-login_at']),
        ]


class LoginHistory(models.Model):
    """
    Immutable per-attempt / per-device authentication audit ledger capturing device,
    OS/browser specs, auth method, suspicious signals, and corresponding session.
    """
    user = models.ForeignKey(User, null=True, blank=True, on_delete=models.CASCADE, related_name='login_history')
    device = models.ForeignKey(UserDevice, null=True, blank=True, on_delete=models.SET_NULL, related_name='logins')
    user_session = models.ForeignKey(UserSession, null=True, blank=True, on_delete=models.SET_NULL, related_name='login_events')
    user_name_snapshot = models.CharField(max_length=150, blank=True)
    user_email_snapshot = models.CharField(max_length=150, blank=True, db_index=True)
    auth_method = models.CharField(max_length=32, default='password', db_index=True)
    outcome = models.CharField(max_length=24, default='success', db_index=True)
    is_new_device = models.BooleanField(default=False, db_index=True)
    is_suspicious = models.BooleanField(default=False, db_index=True)
    suspicious_reason = models.CharField(max_length=200, blank=True)
    session_key = models.CharField(max_length=64, blank=True, db_index=True)
    device_category = models.CharField(max_length=24, default='Unknown', db_index=True)
    device_brand = models.CharField(max_length=80, default='Not Available')
    device_model = models.CharField(max_length=120, default='Not Available')
    os_name = models.CharField(max_length=64, default='Unknown', db_index=True)
    os_version = models.CharField(max_length=64, default='Not Available')
    browser_name = models.CharField(max_length=64, default='Unknown', db_index=True)
    browser_version = models.CharField(max_length=64, default='Not Available')
    screen_resolution = models.CharField(max_length=32, default='Not Available')
    browser_language = models.CharField(max_length=32, default='Unknown')
    timezone = models.CharField(max_length=64, default='UTC')
    ip_address = models.CharField(max_length=64, blank=True)
    approx_location = models.CharField(max_length=120, blank=True)
    user_agent = models.CharField(max_length=512, blank=True)
    metadata = models.JSONField(default=dict, blank=True)
    login_at = models.DateTimeField(auto_now_add=True, db_index=True)
    logout_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = 'login_history'
        ordering = ['-login_at', '-id']
        indexes = [
            models.Index(fields=['user', '-login_at']),
            models.Index(fields=['device', '-login_at']),
            models.Index(fields=['outcome', '-login_at']),
            models.Index(fields=['auth_method', '-login_at']),
            models.Index(fields=['is_new_device', '-login_at']),
            models.Index(fields=['is_suspicious', '-login_at']),
        ]


class LoginLocation(models.Model):
    """
    Consent-based login location & geographic analytics ledger linked cleanly to
    User, LoginHistory (login_event), UserSession, and UserDevice without duplicating
    device tables. Retains approximate city-level location by default; exact coordinates
    are stored only when separately consented to by the user.
    """
    CONSENT_CHOICES = [
        ('granted', 'Granted'),
        ('denied', 'Denied'),
        ('unavailable', 'Unavailable'),
        ('timeout', 'Timeout'),
        ('skipped', 'Skipped'),
        ('withdrawn', 'Withdrawn'),
    ]

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='login_locations')
    login_event = models.ForeignKey(
        LoginHistory,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='location_records',
    )
    user_session = models.ForeignKey(
        UserSession,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='location_records',
    )
    device = models.ForeignKey(
        UserDevice,
        null=True,
        blank=True,
        on_delete=models.SET_NULL,
        related_name='location_records',
    )
    session_key = models.CharField(max_length=64, blank=True, db_index=True)
    auth_method = models.CharField(max_length=32, default='password', db_index=True)
    device_category = models.CharField(max_length=24, default='Unknown', db_index=True)
    browser_name = models.CharField(max_length=64, default='Unknown')
    os_name = models.CharField(max_length=64, default='Unknown')
    consent_status = models.CharField(max_length=24, choices=CONSENT_CHOICES, default='skipped', db_index=True)
    permission_state = models.CharField(max_length=24, default='unknown')
    precision_level = models.CharField(max_length=24, default='none')
    approx_latitude = models.DecimalField(max_digits=7, decimal_places=2, null=True, blank=True)
    approx_longitude = models.DecimalField(max_digits=8, decimal_places=2, null=True, blank=True)
    precise_latitude = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)
    precise_longitude = models.DecimalField(max_digits=10, decimal_places=6, null=True, blank=True)
    accuracy_meters = models.FloatField(null=True, blank=True)
    city = models.CharField(max_length=120, blank=True, db_index=True)
    district = models.CharField(max_length=120, blank=True)
    state = models.CharField(max_length=120, blank=True, db_index=True)
    country = models.CharField(max_length=120, blank=True, db_index=True)
    country_code = models.CharField(max_length=8, blank=True, db_index=True)
    postal_code = models.CharField(max_length=32, blank=True)
    display_location = models.CharField(max_length=255, blank=True)
    timezone = models.CharField(max_length=64, blank=True, default='')
    geocode_provider = models.CharField(max_length=32, blank=True)
    is_unusual_location = models.BooleanField(default=False, db_index=True)
    unusual_reason = models.CharField(max_length=200, blank=True)
    captured_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        db_table = 'login_locations'
        ordering = ['-created_at', '-id']
        indexes = [
            models.Index(fields=['user', '-created_at']),
            models.Index(fields=['consent_status', '-created_at']),
            models.Index(fields=['country', 'state', 'city']),
            models.Index(fields=['device_category', '-created_at']),
            models.Index(fields=['is_unusual_location', '-created_at']),
        ]


class AssistantPreferences(models.Model):
    user = models.OneToOneField(User, on_delete=models.CASCADE)
    nickname = models.CharField(max_length=30, default='Nexus')
    language = models.CharField(max_length=20, default='en-IN')
    wake = models.BooleanField(default=True)
    continuous = models.BooleanField(default=False)
    spoken = models.BooleanField(default=True)
    history = models.BooleanField(default=False)
    rate = models.FloatField(default=1)
    pitch = models.FloatField(default=1)


class VoiceProfile(models.Model):
    user = models.OneToOneField(User, on_delete=models.CASCADE)
    protected = models.TextField()
    model = models.CharField(max_length=120)
    samples = models.PositiveSmallIntegerField()
    dimensions = models.PositiveIntegerField()
    enrollment_quality = models.FloatField(default=0.0)
    is_enrolled = models.BooleanField(default=True, db_index=True)
    is_enabled = models.BooleanField(default=True, db_index=True)
    consent_at = models.DateTimeField()
    created_at = models.DateTimeField(auto_now_add=True, null=True)
    updated_at = models.DateTimeField(auto_now=True)
    last_verified = models.DateTimeField(null=True)


class VoiceChallenge(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='voice_challenges')
    challenge_text = models.CharField(max_length=160)
    session_identifier = models.CharField(max_length=128, blank=True, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField(db_index=True)
    used_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = 'voice_challenges'
        ordering = ['-created_at']
        indexes = [models.Index(fields=['user', 'expires_at'])]


class VoiceVerificationLog(models.Model):
    TYPE_CHOICES = [
        ('enrollment', 'Enrollment'),
        ('login', 'Login'),
        ('command', 'Command'),
        ('admin', 'Admin Action'),
    ]
    RESULT_CHOICES = [
        ('success', 'Success'),
        ('failed', 'Failed'),
        ('blocked', 'Blocked'),
        ('unavailable', 'Unavailable'),
    ]

    user = models.ForeignKey(User, null=True, blank=True, on_delete=models.CASCADE, related_name='voice_verification_logs')
    verification_type = models.CharField(max_length=24, choices=TYPE_CHOICES, db_index=True)
    verification_result = models.CharField(max_length=24, choices=RESULT_CHOICES, db_index=True)
    similarity_score = models.FloatField(null=True, blank=True)
    spoof_detection_result = models.CharField(max_length=40, default='unavailable')
    failure_reason = models.CharField(max_length=200, blank=True, default='')
    timestamp = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        db_table = 'voice_verification_logs'
        ordering = ['-timestamp']
        indexes = [
            models.Index(fields=['user', '-timestamp']),
            models.Index(fields=['verification_result', '-timestamp']),
        ]


class VoiceSettings(models.Model):
    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name='voice_settings')
    assistant_nickname = models.CharField(max_length=32, default='Nexus')
    wake_word_enabled = models.BooleanField(default=True)
    voice_login_enabled = models.BooleanField(default=True)
    owner_only_commands = models.BooleanField(default=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = 'voice_settings'


class VoiceCommand(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE)
    intent = models.CharField(max_length=50)
    created = models.DateTimeField(auto_now_add=True)


class AgentWorkflow(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(User, on_delete=models.CASCADE)
    kind = models.CharField(max_length=32, default='interview')
    status = models.CharField(max_length=20, default='pending')
    values = models.JSONField(default=dict)
    pending_field = models.CharField(max_length=32, blank=True)
    created = models.DateTimeField(auto_now_add=True)
    updated = models.DateTimeField(auto_now=True)
    expires = models.DateTimeField()
    completed = models.DateTimeField(null=True)
    session_id = models.UUIDField(null=True)
