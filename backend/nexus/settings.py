from pathlib import Path
from urllib.parse import urlparse
import os
from dotenv import load_dotenv
import dj_database_url

BASE_DIR = Path(__file__).resolve().parent.parent
load_dotenv(BASE_DIR / '.env')

DEBUG = os.getenv('DEBUG', 'true').lower() == 'true'
SECRET_KEY = (
    os.getenv('SECRET_KEY')
    or os.getenv('DJANGO_SECRET_KEY')
    or 'local-development-only-change-this'
)
if not DEBUG and SECRET_KEY == 'local-development-only-change-this':
    raise RuntimeError('Set SECRET_KEY or DJANGO_SECRET_KEY in production')

ALLOWED_HOSTS = [
    h.strip() for h in os.getenv('ALLOWED_HOSTS', 'localhost,127.0.0.1').split(',') if h.strip()
]
RENDER_EXTERNAL_HOSTNAME = os.getenv('RENDER_EXTERNAL_HOSTNAME', '').strip()
if RENDER_EXTERNAL_HOSTNAME and RENDER_EXTERNAL_HOSTNAME not in ALLOWED_HOSTS:
    ALLOWED_HOSTS.append(RENDER_EXTERNAL_HOSTNAME)

ROOT_URLCONF = 'nexus.urls'
WSGI_APPLICATION = 'nexus.wsgi.application'
ASGI_APPLICATION = 'nexus.asgi.application'

INSTALLED_APPS = [
    'django.contrib.auth',
    'django.contrib.contenttypes',
    'django.contrib.sessions',
    'django.contrib.admin',
    'django.contrib.messages',
    'django.contrib.staticfiles',
    'corsheaders',
    'rest_framework',
    'drf_spectacular',
    'core',
    'apps.accounts',
    'apps.agents',
    'apps.knowledge_base',
    'apps.prompts',
    'apps.analytics',
    'apps.notifications',
    'apps.assistant',
    'apps.interviews',
]

MIDDLEWARE = [
    'corsheaders.middleware.CorsMiddleware',
    'django.middleware.gzip.GZipMiddleware',
    'django.middleware.security.SecurityMiddleware',
    'whitenoise.middleware.WhiteNoiseMiddleware',
    'django.contrib.sessions.middleware.SessionMiddleware',
    'django.middleware.common.CommonMiddleware',
    'django.middleware.csrf.CsrfViewMiddleware',
    'django.contrib.auth.middleware.AuthenticationMiddleware',
    'django.contrib.messages.middleware.MessageMiddleware',
    'django.middleware.clickjacking.XFrameOptionsMiddleware',
    'nexus.middleware.NexusPermissionsHeaderMiddleware',
    'nexus.middleware.NexusPerformanceMiddleware',
    'apps.analytics.middleware.ActivityTelemetryMiddleware',
]

DATABASES = {
    'default': dj_database_url.config(
        default=f'sqlite:///{BASE_DIR / "db.sqlite3"}',
        conn_max_age=600,
        conn_health_checks=True,
        ssl_require=os.getenv('DATABASE_URL', '').startswith('postgres'),
    )
}

TEMPLATES = [
    {
        'BACKEND': 'django.template.backends.django.DjangoTemplates',
        'APP_DIRS': True,
        'OPTIONS': {
            'context_processors': [
                'django.template.context_processors.request',
                'django.contrib.auth.context_processors.auth',
                'django.contrib.messages.context_processors.messages',
            ]
        },
    }
]

DEFAULT_AUTO_FIELD = 'django.db.models.BigAutoField'

AUTH_PASSWORD_VALIDATORS = [
    {'NAME': 'django.contrib.auth.password_validation.MinimumLengthValidator', 'OPTIONS': {'min_length': 8}},
    {'NAME': 'django.contrib.auth.password_validation.CommonPasswordValidator'},
    {'NAME': 'django.contrib.auth.password_validation.NumericPasswordValidator'},
]

REST_FRAMEWORK = {
    'DEFAULT_AUTHENTICATION_CLASSES': ['rest_framework.authentication.SessionAuthentication'],
    'DEFAULT_PERMISSION_CLASSES': ['rest_framework.permissions.IsAuthenticated'],
    'DEFAULT_SCHEMA_CLASS': 'drf_spectacular.openapi.AutoSchema',
    'URL_FORMAT_OVERRIDE': None,
    'DEFAULT_THROTTLE_CLASSES': [
        'rest_framework.throttling.UserRateThrottle',
        'rest_framework.throttling.AnonRateThrottle',
        'rest_framework.throttling.ScopedRateThrottle',
    ],
    'DEFAULT_THROTTLE_RATES': {
        'user': '240/min',
        'anon': '120/min',
        'auth': '30/min',
        'otp': '12/min',
        'upload': '30/min',
    },
}

SPECTACULAR_SETTINGS = {
    'TITLE': 'Nexus AI API',
    'DESCRIPTION': 'Multi-model AI Agent, Model Arena, RAG Knowledge Base, and Auth API',
    'VERSION': '2.0.0',
    'SERVE_INCLUDE_SCHEMA': False,
}

def _split_origins(raw):
    out = []
    for o in raw.split(','):
        val = o.strip().rstrip('/')
        if not val:
            continue
        if not val.startswith(('http://', 'https://')):
            scheme = 'http' if ('localhost' in val or '127.0.0.1' in val) else 'https'
            val = f'{scheme}://{val}'
        out.append(val)
    return out


FRONTEND_URL = _split_origins(os.getenv('FRONTEND_URL', 'http://localhost:5173'))[0]
_default_rp_id = urlparse(FRONTEND_URL).hostname or 'localhost'
WEBAUTHN_RP_ID = os.getenv('WEBAUTHN_RP_ID') or _default_rp_id
WEBAUTHN_ORIGIN = (os.getenv('WEBAUTHN_ORIGIN') or FRONTEND_URL).rstrip('/')

from corsheaders.defaults import default_headers

CORS_ALLOWED_ORIGINS = _split_origins(os.getenv('CORS_ALLOWED_ORIGINS', os.getenv('FRONTEND_URL', 'http://localhost:5173')))
CORS_ALLOWED_ORIGIN_REGEXES = [
    r.strip() for r in os.getenv('CORS_ORIGIN_REGEXES', '').split(',') if r.strip()
]
CORS_ALLOW_CREDENTIALS = True
CORS_EXPOSE_HEADERS = ['Content-Disposition']
CORS_ALLOW_HEADERS = [
    *default_headers,
    'x-nexus-device-id',
    'x-nexus-device-meta',
]
CSRF_TRUSTED_ORIGINS = _split_origins(os.getenv('CSRF_TRUSTED_ORIGINS', os.getenv('FRONTEND_URL', 'http://localhost:5173')))
if any('.vercel.app' in o for o in CORS_ALLOWED_ORIGINS) or RENDER_EXTERNAL_HOSTNAME:
    vercel_regex = r'^https://nexus-[a-z0-9-]+\.vercel\.app$'
    if vercel_regex not in CORS_ALLOWED_ORIGIN_REGEXES:
        CORS_ALLOWED_ORIGIN_REGEXES.append(vercel_regex)
    if 'https://nexus-*.vercel.app' not in CSRF_TRUSTED_ORIGINS:
        CSRF_TRUSTED_ORIGINS.append('https://nexus-*.vercel.app')
if any('.onrender.com' in o for o in CORS_ALLOWED_ORIGINS) or RENDER_EXTERNAL_HOSTNAME:
    render_regex = r'^https://nexus-[a-z0-9-]+\.onrender\.com$'
    if render_regex not in CORS_ALLOWED_ORIGIN_REGEXES:
        CORS_ALLOWED_ORIGIN_REGEXES.append(render_regex)
    if 'https://nexus-*.onrender.com' not in CSRF_TRUSTED_ORIGINS:
        CSRF_TRUSTED_ORIGINS.append('https://nexus-*.onrender.com')
if RENDER_EXTERNAL_HOSTNAME:
    render_origin = f'https://{RENDER_EXTERNAL_HOSTNAME}'
    if render_origin not in CSRF_TRUSTED_ORIGINS:
        CSRF_TRUSTED_ORIGINS.append(render_origin)

SECURE_CONTENT_TYPE_NOSNIFF = True
X_FRAME_OPTIONS = 'DENY'
if not DEBUG:
    SECURE_PROXY_SSL_HEADER = ('HTTP_X_FORWARDED_PROTO', 'https')
    USE_X_FORWARDED_HOST = True
    SECURE_SSL_REDIRECT = os.getenv('SECURE_SSL_REDIRECT', 'true').lower() == 'true'
    SECURE_HSTS_SECONDS = int(os.getenv('SECURE_HSTS_SECONDS', '31536000'))
    SECURE_HSTS_INCLUDE_SUBDOMAINS = True
    SECURE_HSTS_PRELOAD = True
SECURE_CROSS_ORIGIN_OPENER_POLICY = 'same-origin-allow-popups'

CROSS_SITE_COOKIES = os.getenv('CROSS_SITE_COOKIES', 'false' if DEBUG else 'true').lower() == 'true'
SESSION_COOKIE_HTTPONLY = True
SESSION_COOKIE_SECURE = not DEBUG
CSRF_COOKIE_SECURE = not DEBUG
SESSION_COOKIE_SAMESITE = 'None' if (not DEBUG and CROSS_SITE_COOKIES) else 'Lax'
CSRF_COOKIE_SAMESITE = 'None' if (not DEBUG and CROSS_SITE_COOKIES) else 'Lax'
SESSION_COOKIE_AGE = 60 * 60 * 24 * 14  # 14 days when Remember Me is enabled

EMAIL_BACKEND = os.getenv('EMAIL_BACKEND', 'django.core.mail.backends.console.EmailBackend')
EMAIL_HOST = os.getenv('EMAIL_HOST', 'smtp.gmail.com')
EMAIL_PORT = int(os.getenv('EMAIL_PORT', '587'))
EMAIL_USE_TLS = os.getenv('EMAIL_USE_TLS', 'true').lower() == 'true'
EMAIL_HOST_USER = os.getenv('EMAIL_HOST_USER', '')
EMAIL_HOST_PASSWORD = os.getenv('EMAIL_HOST_PASSWORD', '')
DEFAULT_FROM_EMAIL = EMAIL_HOST_USER or 'nexus@example.com'

DATA_UPLOAD_MAX_MEMORY_SIZE = 25 * 1024 * 1024  # 25 MB
FILE_UPLOAD_MAX_MEMORY_SIZE = 15 * 1024 * 1024  # 15 MB
MAX_UPLOAD_FILE_MB = int(os.getenv('MAX_UPLOAD_FILE_MB', '10'))
MAX_UPLOAD_FILES_PER_MESSAGE = int(os.getenv('MAX_UPLOAD_FILES_PER_MESSAGE', '5'))
MAX_SCANNED_PAGES_VISION = int(os.getenv('MAX_SCANNED_PAGES_VISION', '6'))

STATIC_URL = 'static/'
STATIC_ROOT = BASE_DIR / 'staticfiles'
USE_TZ = True
LANGUAGE_CODE = 'en-us'
TIME_ZONE = 'UTC'
