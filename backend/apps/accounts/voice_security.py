"""
Production-oriented Voice Authentication & Owner-Only AI Assistant endpoints.
Never generates mock scores or bypasses verification when speaker models are unavailable.
"""
import json
import logging
import os
import secrets
from datetime import timedelta

from cryptography.fernet import InvalidToken
from django.contrib.auth import get_user_model, login
from django.middleware.csrf import get_token
from django.urls import path
from django.utils import timezone
from rest_framework.decorators import api_view, permission_classes, throttle_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import SimpleRateThrottle

from .models import (
    AssistantPreferences,
    VoiceChallenge,
    VoiceProfile,
    VoiceSettings,
    VoiceVerificationLog,
)
from .voice import embedding, enrollment_ready, model_version, normalize, profile_cipher

logger = logging.getLogger(__name__)

ENROLLMENT_SENTENCES = [
    'Hello Nexus, this is my personal AI assistant.',
    'I am registering my voice for secure access.',
    'Artificial intelligence makes everyday tasks easier.',
    'Please recognize my voice whenever I speak.',
    'Today I am setting up my personal assistant.',
]

CHALLENGE_WORDS_1 = ['Blue', 'Silver', 'Golden', 'Quiet', 'Bright', 'Amber', 'Rapid', 'Solar']
CHALLENGE_WORDS_2 = ['seven', 'three', 'nine', 'four', 'eight', 'six', 'five', 'two']
CHALLENGE_WORDS_3 = ['mountain', 'river', 'harbor', 'forest', 'planet', 'horizon', 'meadow', 'bridge']
CHALLENGE_WORDS_4 = ['forty-two', 'eighteen', 'seventy-five', 'twenty-nine', 'sixty-one', 'thirty-four', 'fifty-eight']

REQUIRED_SAMPLES = 5
CHALLENGE_TTL_SECONDS = 90


class VoiceSecurityThrottle(SimpleRateThrottle):
    scope = 'auth'

    def get_cache_key(self, request, view):
        ident = request.user.pk if (request.user and request.user.is_authenticated) else self.get_ident(request)
        return self.cache_format % {'scope': self.scope, 'ident': f'vsec:{ident}'}


def _generate_challenge_phrase() -> str:
    return (
        f'{secrets.choice(CHALLENGE_WORDS_1)} '
        f'{secrets.choice(CHALLENGE_WORDS_2)} '
        f'{secrets.choice(CHALLENGE_WORDS_3)} '
        f'{secrets.choice(CHALLENGE_WORDS_4)}.'
    )


def _get_or_create_settings(user) -> VoiceSettings:
    prefs = AssistantPreferences.objects.filter(user=user).first()
    obj, _ = VoiceSettings.objects.get_or_create(
        user=user,
        defaults={
            'assistant_nickname': (prefs.nickname if prefs else 'Nexus')[:32],
            'wake_word_enabled': bool(prefs.wake if prefs else True),
            'voice_login_enabled': True,
            'owner_only_commands': True,
        },
    )
    return obj


def _anti_spoof_status() -> str:
    """Honest check: reports whether an external AASIST/anti-spoof ONNX model is configured."""
    return 'configured' if os.getenv('VOICE_ANTISPOOF_MODEL_PATH', '').strip() and os.path.isfile(os.getenv('VOICE_ANTISPOOF_MODEL_PATH', '')) else 'unavailable'


def _log_verification(user, v_type: str, result: str, score=None, spoof='unavailable', reason=''):
    VoiceVerificationLog.objects.create(
        user=user,
        verification_type=v_type,
        verification_result=result,
        similarity_score=round(float(score), 4) if score is not None else None,
        spoof_detection_result=spoof,
        failure_reason=str(reason or '')[:200],
    )


def _serialize_status(user) -> dict:
    vp = VoiceProfile.objects.filter(user=user).first()
    vs = _get_or_create_settings(user)
    return {
        'enrolled': bool(vp and vp.is_enrolled),
        'is_enabled': bool(vp and vp.is_enabled),
        'sample_count': vp.samples if vp else 0,
        'required_samples': REQUIRED_SAMPLES,
        'enrollment_quality': round(float(vp.enrollment_quality), 3) if vp else 0.0,
        'model_version': vp.model if vp else '',
        'consent_timestamp': vp.consent_at.isoformat() if vp and vp.consent_at else None,
        'last_verified_at': vp.last_verified.isoformat() if vp and vp.last_verified else None,
        'model_available': enrollment_ready(),
        'anti_spoof_status': _anti_spoof_status(),
        'settings': {
            'assistant_nickname': vs.assistant_nickname,
            'wake_word_enabled': vs.wake_word_enabled,
            'voice_login_enabled': vs.voice_login_enabled,
            'owner_only_commands': vs.owner_only_commands,
        },
    }


@api_view(['GET'])
@permission_classes([IsAuthenticated])
def voice_status(request):
    return Response(_serialize_status(request.user))


@api_view(['GET', 'PATCH'])
@permission_classes([IsAuthenticated])
def voice_settings(request):
    vs = _get_or_create_settings(request.user)
    if request.method == 'PATCH':
        d = request.data or {}
        if 'assistant_nickname' in d:
            nick = str(d.get('assistant_nickname') or '').strip()[:32]
            if len(nick) < 2:
                return Response({'error': 'Assistant name must be at least 2 characters.'}, status=400)
            vs.assistant_nickname = nick
            AssistantPreferences.objects.update_or_create(user=request.user, defaults={'nickname': nick[:30]})
        for bf in ('wake_word_enabled', 'voice_login_enabled', 'owner_only_commands'):
            if bf in d:
                setattr(vs, bf, bool(d[bf]))
        vs.save()
    return Response({
        'assistant_nickname': vs.assistant_nickname,
        'wake_word_enabled': vs.wake_word_enabled,
        'voice_login_enabled': vs.voice_login_enabled,
        'owner_only_commands': vs.owner_only_commands,
        'updated_at': vs.updated_at.isoformat() if vs.updated_at else None,
    })


@api_view(['POST'])
@permission_classes([IsAuthenticated])
@throttle_classes([VoiceSecurityThrottle])
def enroll_start(request):
    if request.data.get('consent') is not True:
        return Response({'error': 'Explicit microphone and biometric storage consent is required.'}, status=400)
    existing = VoiceProfile.objects.filter(user=request.user, is_enrolled=True).first()
    if existing and request.data.get('replace_existing') is not True:
        return Response({'error': 'Voice profile already exists. Use reset before re-enrolling.'}, status=409)
    if not enrollment_ready():
        return Response(
            {'error': 'Speaker embedding model is currently unavailable on this server. Enrollment cannot be simulated.'},
            status=503,
        )
    cipher = profile_cipher()
    version = model_version()
    sentences = list(ENROLLMENT_SENTENCES)
    pending = {
        'uid': request.user.pk,
        'start': timezone.now().isoformat(),
        'samples': [],
        'version': version,
        'sentences': sentences,
    }
    request.session['voice_enroll_v2'] = pending
    return Response({
        'samples': 0,
        'required_samples': REQUIRED_SAMPLES,
        'phrase': sentences[0],
        'sentences': sentences,
        'model_version': version,
    })


@api_view(['POST'])
@permission_classes([IsAuthenticated])
@throttle_classes([VoiceSecurityThrottle])
def enroll_sample(request):
    import numpy as np

    pending = request.session.get('voice_enroll_v2')
    if not pending or pending.get('uid') != request.user.pk:
        return Response({'error': 'Enrollment session not started or expired. Restart enrollment.'}, status=400)
    started = timezone.datetime.fromisoformat(pending['start'])
    if timezone.now() - started > timedelta(minutes=15):
        request.session.pop('voice_enroll_v2', None)
        return Response({'error': 'Enrollment session expired. Please start again.'}, status=400)
    samples = pending.get('samples', [])
    if len(samples) >= REQUIRED_SAMPLES:
        return Response({'samples': len(samples), 'required_samples': REQUIRED_SAMPLES, 'ready_to_complete': True})

    try:
        cipher = profile_cipher()
        vec = embedding(request.data.get('pcm'))
    except ValueError:
        _log_verification(request.user, 'enrollment', 'failed', reason='poor_audio_quality')
        return Response(
            {'error': 'Sample unclear. Speak clearly for at least 3 seconds in a quiet room without clipping.'},
            status=400,
        )
    except (KeyError, ImportError, OSError, RuntimeError):
        _log_verification(request.user, 'enrollment', 'unavailable', reason='model_unavailable')
        return Response({'error': 'Speaker model service unavailable.'}, status=503)

    if samples:
        prior = np.array([json.loads(cipher.decrypt(s.encode())) for s in samples])
        min_sim = float(np.min(prior @ vec))
        if min_sim < 0.45:
            _log_verification(request.user, 'enrollment', 'failed', score=min_sim, reason='inconsistent_speaker')
            return Response(
                {'error': 'Voice differed significantly from earlier samples. Use the same speaker and microphone.'},
                status=400,
            )

    samples.append(cipher.encrypt(json.dumps(vec.tolist()).encode()).decode())
    pending['samples'] = samples
    request.session['voice_enroll_v2'] = pending
    nxt_idx = len(samples)
    sentences = pending.get('sentences') or ENROLLMENT_SENTENCES
    return Response({
        'samples': nxt_idx,
        'required_samples': REQUIRED_SAMPLES,
        'ready_to_complete': nxt_idx >= REQUIRED_SAMPLES,
        'phrase': sentences[nxt_idx] if nxt_idx < len(sentences) else '',
    })


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def enroll_complete(request):
    import numpy as np

    pending = request.session.get('voice_enroll_v2')
    if not pending or pending.get('uid') != request.user.pk or len(pending.get('samples', [])) != REQUIRED_SAMPLES:
        return Response({'error': f'All {REQUIRED_SAMPLES} valid voice samples are required before completing enrollment.'}, status=400)

    cipher = profile_cipher()
    vectors = np.array([json.loads(cipher.decrypt(s.encode())) for s in pending['samples']])
    sim_matrix = vectors @ vectors.T
    min_pair = float(np.min(sim_matrix))
    mean_pair = float(np.mean(sim_matrix))
    if min_pair < 0.45:
        _log_verification(request.user, 'enrollment', 'failed', score=min_pair, reason='consistency_check_failed')
        return Response({'error': 'Enrollment samples were not consistent enough. Please re-enroll.'}, status=400)

    ref_vec = normalize(vectors.mean(axis=0)).tolist()
    token = cipher.encrypt(json.dumps({'uid': request.user.pk, 'vector': ref_vec}).encode())
    started = timezone.datetime.fromisoformat(pending['start'])
    VoiceProfile.objects.update_or_create(
        user=request.user,
        defaults={
            'protected': token.decode(),
            'samples': REQUIRED_SAMPLES,
            'dimensions': len(ref_vec),
            'model': pending['version'],
            'enrollment_quality': round(mean_pair, 4),
            'is_enrolled': True,
            'is_enabled': True,
            'consent_at': started,
            'last_verified': None,
        },
    )
    request.session.pop('voice_enroll_v2', None)
    _log_verification(request.user, 'enrollment', 'success', score=mean_pair, spoof=_anti_spoof_status())
    return Response({'enrolled': True, 'enrollment_quality': round(mean_pair, 4), 'sample_count': REQUIRED_SAMPLES})


@api_view(['POST'])
@permission_classes([AllowAny])
@throttle_classes([VoiceSecurityThrottle])
def issue_challenge(request):
    email = str(request.data.get('email') or '').strip().lower()
    if not email or '@' not in email:
        return Response({'error': 'Enter a valid registered email address.'}, status=400)
    UserModel = get_user_model()
    user = UserModel.objects.filter(email__iexact=email).first() or UserModel.objects.filter(username__iexact=email).first()
    if not user or not user.is_active:
        return Response({'error': 'Unable to issue a voice challenge for this account.'}, status=400)
    vs = _get_or_create_settings(user)
    if not vs.voice_login_enabled:
        return Response({'error': 'Unable to issue a voice challenge for this account.'}, status=400)
    if not VoiceProfile.objects.filter(user=user, is_enrolled=True, is_enabled=True).exists():
        return Response({'error': 'Unable to issue a voice challenge for this account.'}, status=400)

    phrase = _generate_challenge_phrase()
    ch = VoiceChallenge.objects.create(
        user=user,
        challenge_text=phrase,
        session_identifier=request.session.session_key or '',
        expires_at=timezone.now() + timedelta(seconds=CHALLENGE_TTL_SECONDS),
    )
    return Response({
        'challenge_id': str(ch.id),
        'challenge_text': phrase,
        'expires_at': ch.expires_at.isoformat(),
        'ttl_seconds': CHALLENGE_TTL_SECONDS,
    })


@api_view(['POST'])
@permission_classes([AllowAny])
@throttle_classes([VoiceSecurityThrottle])
def voice_challenge_login(request):
    import numpy as np

    email = str(request.data.get('email') or '').strip().lower()
    challenge_id = str(request.data.get('challenge_id') or '').strip()
    pcm = request.data.get('pcm')
    if not email or not challenge_id or not pcm:
        return Response({'error': 'Email, challenge_id, and voice sample are required.'}, status=400)

    UserModel = get_user_model()
    user = UserModel.objects.filter(email__iexact=email).first() or UserModel.objects.filter(username__iexact=email).first()
    if not user or not user.is_active:
        return Response({'error': 'Voice verification failed.'}, status=401)

    now = timezone.now()
    # Atomic single-use claim prevents concurrent replay races
    claimed = VoiceChallenge.objects.filter(
        id=challenge_id,
        user=user,
        used_at__isnull=True,
        expires_at__gt=now,
    ).update(used_at=now)
    if not claimed:
        ch = VoiceChallenge.objects.filter(id=challenge_id, user=user).first()
        if not ch:
            _log_verification(user, 'login', 'blocked', reason='invalid_challenge')
            return Response({'error': 'Invalid voice challenge.'}, status=400)
        if ch.used_at is not None:
            _log_verification(user, 'login', 'blocked', reason='reused_challenge')
            return Response({'error': 'This challenge has already been used. Request a new challenge.'}, status=409)
        _log_verification(user, 'login', 'blocked', reason='expired_challenge')
        return Response({'error': 'Challenge expired. Please request a new spoken phrase.'}, status=410)

    if not enrollment_ready():
        _log_verification(user, 'login', 'unavailable', reason='model_unavailable')
        return Response({'error': 'Voice verification unavailable. Use passkey, password, or OTP.'}, status=503)

    row = VoiceProfile.objects.filter(user=user, is_enrolled=True, is_enabled=True).first()
    if not row:
        _log_verification(user, 'login', 'failed', reason='not_enrolled_or_disabled')
        return Response({'error': 'Voice verification failed.'}, status=401)

    try:
        cipher = profile_cipher()
        saved = json.loads(cipher.decrypt(row.protected.encode()))
        if saved.get('uid') != user.pk:
            raise ValueError('UID mismatch')
        vec = embedding(pcm)
        score = float(vec @ np.array(saved['vector']))
        threshold = float(os.environ.get('VOICE_THRESHOLD', '.65'))
        spoof_state = _anti_spoof_status()
        if score < threshold:
            _log_verification(user, 'login', 'failed', score=score, spoof=spoof_state, reason='below_threshold')
            return Response({'error': 'Voice verification failed.'}, status=401)

        row.last_verified = timezone.now()
        row.save(update_fields=['last_verified', 'updated_at'])
        _log_verification(user, 'login', 'success', score=score, spoof=spoof_state)
        login(request, user, backend='django.contrib.auth.backends.ModelBackend')
        csrf = get_token(request)
        try:
            from .device_tracker import record_login_device_and_session
            record_login_device_and_session(request, user, auth_method='voice_challenge')
        except Exception:
            pass
        return Response({
            'verified': True,
            'message': f'Welcome back, {user.first_name or user.username}.',
            'csrf': csrf,
            'user': {'id': user.pk, 'email': user.email or user.username, 'name': user.first_name or user.username},
        })
    except InvalidToken:
        _log_verification(user, 'login', 'failed', reason='encryption_key_mismatch')
        return Response({'error': 'Voice profile key changed. Please re-enroll.'}, status=409)
    except ValueError:
        _log_verification(user, 'login', 'failed', reason='invalid_audio')
        return Response({'error': 'Voice verification failed. Please repeat the sentence clearly.'}, status=400)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
@throttle_classes([VoiceSecurityThrottle])
def verify_command(request):
    """Owner-only speaker verification bound to the exact command audio PCM."""
    import numpy as np

    vs = _get_or_create_settings(request.user)
    if not vs.owner_only_commands:
        return Response({'verified': True, 'owner_only': False})
    if not enrollment_ready():
        _log_verification(request.user, 'command', 'unavailable', reason='model_unavailable')
        return Response({'verified': False, 'error': 'Voice verification unavailable.'}, status=503)

    row = VoiceProfile.objects.filter(user=request.user, is_enrolled=True, is_enabled=True).first()
    if not row:
        _log_verification(request.user, 'command', 'failed', reason='not_enrolled')
        return Response({'verified': False, 'error': 'Enroll your voice first to enable owner-only commands.'}, status=403)

    try:
        cipher = profile_cipher()
        saved = json.loads(cipher.decrypt(row.protected.encode()))
        if saved.get('uid') != request.user.pk:
            raise ValueError('UID mismatch')
        vec = embedding(request.data.get('pcm'), command=True)
        score = float(vec @ np.array(saved['vector']))
        threshold = float(os.environ.get('VOICE_COMMAND_THRESHOLD', '.38'))
        matched = score >= threshold
        _log_verification(
            request.user,
            'command',
            'success' if matched else 'failed',
            score=score,
            spoof=_anti_spoof_status(),
            reason='' if matched else f'speaker_mismatch:{score:.2f}<{threshold:.2f}',
        )
        if not matched:
            return Response(
                {
                    'verified': False,
                    'score': round(score, 3),
                    'threshold': round(threshold, 2),
                    'error': f'Voice not recognized (match {round(score * 100)}%, need {round(threshold * 100)}%). Only the registered owner can give commands.',
                },
                status=403,
            )
        row.last_verified = timezone.now()
        row.save(update_fields=['last_verified', 'updated_at'])
        return Response({'verified': True, 'score': round(score, 3), 'status': 'Voice recognized.'})
    except ValueError:
        _log_verification(request.user, 'command', 'failed', reason='invalid_audio')
        return Response({'verified': False, 'error': 'Speak a little louder or clearer so I can verify your voice.'}, status=400)


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def voice_reset(request):
    request.session.pop('voice_enroll_v2', None)
    request.session.pop('voice_pending', None)
    VoiceChallenge.objects.filter(user=request.user, used_at__isnull=True).update(used_at=timezone.now())
    return Response({'status': 'reset', **_serialize_status(request.user)})


@api_view(['POST'])
@permission_classes([IsAuthenticated])
def voice_logout(request):
    request.session.pop('voice_enroll_v2', None)
    request.session.pop('voice_pending', None)
    VoiceChallenge.objects.filter(user=request.user, used_at__isnull=True).update(used_at=timezone.now())
    return Response({'status': 'voice_state_cleared'})


urlpatterns = [
    path('voice/enroll/start/', enroll_start),
    path('voice/enroll/sample/', enroll_sample),
    path('voice/enroll/complete/', enroll_complete),
    path('voice/challenge/', issue_challenge),
    path('voice/login/', voice_challenge_login),
    path('voice/verify-command/', verify_command),
    path('voice/status/', voice_status),
    path('voice/settings/', voice_settings),
    path('voice/reset/', voice_reset),
    path('voice/logout/', voice_logout),
]
