import base64
import json
import logging
import os
import re
import secrets
from datetime import timedelta
from functools import lru_cache

from cryptography.fernet import Fernet, InvalidToken
from django.conf import settings
from django.utils.crypto import salted_hmac
from django.urls import path

import speaker_model
from django.utils import timezone
from django.contrib.auth import get_user_model, login
from django.middleware.csrf import get_token
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes, throttle_classes
from rest_framework.permissions import AllowAny
from rest_framework.throttling import SimpleRateThrottle
from apps.analytics.admin_views import IsVerifiedAdmin
from rest_framework.response import Response

from .models import AssistantPreferences, VoiceProfile, VoiceCommand

MODEL = 'speechbrain/spkrec-ecapa-voxceleb'
ROUTES = {
    'interview studio': '/interview', 'interview': '/interview',
    'nexus live': '/live', 'life assistant': '/app/assistant',
    'settings': '/app/settings', 'chat': '/app/chat', 'model arena': '/app/arena',
    'knowledge base': '/app/knowledge', 'agents': '/app/agents',
    'research': '/app/research', 'saved responses': '/app/saved',
}


class Preferences(serializers.ModelSerializer):
    nickname = serializers.RegexField(r'^[^\W\d_]+(?: [^\W\d_]+)?$', max_length=30, min_length=2)
    rate = serializers.FloatField(min_value=.5, max_value=2)
    pitch = serializers.FloatField(min_value=.5, max_value=2)

    class Meta:
        model = AssistantPreferences
        exclude = ('id', 'user')


@api_view(['GET', 'PATCH'])
def preferences(request):
    obj, _ = AssistantPreferences.objects.get_or_create(user=request.user)
    if request.method == 'PATCH':
        data = Preferences(obj, data=request.data, partial=True)
        data.is_valid(raise_exception=True)
        obj = data.save()
    return Response(Preferences(obj).data)


@api_view(['GET', 'DELETE', 'POST'])
def history(request):
    rows = VoiceCommand.objects.filter(user=request.user)
    rows.filter(created__lt=timezone.now()-timedelta(days=30)).delete()
    if request.method == 'POST':
        intent = request.data.get('intent')
        categories = MODEL_DESTINATIONS | {'NEW_CHAT', 'GO_BACK', 'CREATE_REMINDER',
            'CREATE_GOAL', 'CREATE_HABIT', 'CREATE_TASK', 'SAVE_MEMORY', 'SAVE_JOURNAL'}
        if (isinstance(intent, str) and intent in categories and
                AssistantPreferences.objects.filter(user=request.user, history=True).exists()):
            rows.create(user=request.user, intent=intent)
        return Response(status=204)
    if request.method == 'DELETE':
        rows.delete()
    return Response(list(rows.order_by('-created').values('intent', 'created')[:100]))


@api_view(['POST'])
def command(request, execute=False):
    text = str(request.data.get('text', ''))[:300].lower().strip(' .?!')
    target = re.sub(r'^(please )?(open|show|go to|take me to|launch) (my |the )?', '', text)
    result = {'intent': 'navigate', 'target': target, 'route': ROUTES.get(target)}
    match = re.fullmatch(r'remind me to (.{1,150}) in ([1-9]\d{0,2}) (minute|hour)s?', text)
    if match:
        title, amount, unit = match.groups()
        result = {'intent': 'reminder', 'target': title}
        if execute:
            if request.data.get('confirmed') is not True:
                return Response({'error': 'Confirm reminder first'}, status=400)
            from apps.assistant.models import Reminder
            Reminder.objects.create(user=request.user, title=title,
                                    remind_at=timezone.now()+timedelta(**{unit+'s': int(amount)}))
    elif not result['route']:
        return Response({'error': 'Unsupported voice command'}, status=400)
    if execute and AssistantPreferences.objects.filter(user=request.user, history=True).exists():
        VoiceCommand.objects.filter(user=request.user, created__lt=timezone.now()-timedelta(days=30)).delete()
        VoiceCommand.objects.create(user=request.user, intent=result['intent'])
    return Response(result)


def profile_cipher():
    explicit = os.getenv('VOICE_ENCRYPTION_KEY')
    if explicit:
        return Fernet(explicit)
    if not settings.SECRET_KEY or settings.SECRET_KEY == 'local-development-only-change-this':
        raise RuntimeError('A private Django secret or voice key is required')
    key = salted_hmac('accounts.voice.encryption.v1', 'speaker-template',
                      secret=settings.SECRET_KEY, algorithm='sha256').digest()
    return Fernet(base64.urlsafe_b64encode(key))


def model_version():
    if os.getenv('VOICE_MODEL_DIR'):
        return MODEL + '@' + os.environ['VOICE_MODEL_REVISION']
    return '3dspeaker/campplus@' + speaker_model.DIGEST


@lru_cache(maxsize=1)
def encoder():
    if not os.getenv('VOICE_MODEL_DIR'):
        return speaker_model.load()
    from speechbrain.inference.speaker import EncoderClassifier
    from pathlib import Path
    from speechbrain.utils.fetching import LocalStrategy
    path = Path(os.environ['VOICE_MODEL_DIR']).resolve().as_posix()
    return EncoderClassifier.from_hparams(source=path, savedir=path,
        overrides={'pretrained_path': path}, local_strategy=LocalStrategy.NO_LINK,
        run_opts={'device': 'cpu'})


def enrollment_ready():
    from django.core.cache import cache
    key = 'voice:readiness:v1'
    ready = cache.get(key)
    if ready is None:
        try:
            profile_cipher()
            model_version()
            if not os.getenv('VOICE_MODEL_DIR') and not speaker_model.MODEL_PATH.is_file():
                return False
            encoder()
            ready = True
        except (KeyError, ValueError, ImportError, OSError, RuntimeError):
            ready = False
        cache.set(key, ready, 60)
    return ready


def normalize(x):
    import numpy as np
    norm = np.linalg.norm(x)
    if not np.isfinite(norm) or norm < 1e-8:
        raise ValueError
    return x / norm


def embedding(data, command=False):
    import numpy as np
    if not isinstance(data, str) or len(data) > 350000:
        raise ValueError
    audio = np.frombuffer(base64.b64decode(data, validate=True), dtype='<i2').astype('float32') / 32768
    min_samples = 16000 if command else 48000
    if not min_samples <= len(audio) <= 160000 or np.mean(abs(audio) > .99) > .02:
        raise ValueError
    frames = audio[:len(audio)//320*320].reshape(-1, 320)
    levels = np.sqrt(np.mean(frames**2, axis=1))
    if command:
        active = levels > .008
        if int(np.sum(active)) < 15:
            raise ValueError
        # Keep only voiced segments so short commands ("open YouTube") aren't diluted by silence
        voiced = frames[active].reshape(-1)
        if len(voiced) >= 8000:
            audio = voiced
    else:
        if sum(levels > .015) < 60 or np.percentile(levels, 90) < 3*np.percentile(levels, 10):
            raise ValueError
    if not os.getenv('VOICE_MODEL_DIR'):
        extractor = encoder()
        stream = extractor.create_stream()
        stream.accept_waveform(16000, audio)
        stream.input_finished()
        if not extractor.is_ready(stream):
            raise ValueError
        return normalize(np.asarray(extractor.compute(stream)))
    import torch
    with torch.inference_mode():
        return normalize(encoder().encode_batch(torch.from_numpy(audio)[None]).flatten().cpu().numpy())


@api_view(['GET', 'DELETE'])
def profile(request):
    rows = VoiceProfile.objects.filter(user=request.user)
    if request.method == 'DELETE':
        request.session.pop('voice_pending', None)
        rows.delete()
    return Response({'enrolled': rows.exists()})


@api_view(['POST'])
def biometric(request, step):
    import numpy as np
    user = request.user
    try:
        cipher = profile_cipher()
        version = model_version()
        if step == 'start':
            if request.data.get('consent') is not True:
                return Response({'error': 'Consent required'}, status=400)
            encoder()
            pending = dict(uid=user.pk, start=timezone.now().isoformat(), samples=[], version=version)
        elif step == 'verify':
            row = VoiceProfile.objects.filter(user=user, model=version).first()
            if not row:
                return Response({'error': 'Enroll first'}, status=400)
            saved = json.loads(cipher.decrypt(row.protected.encode()))
            if saved['uid'] != user.pk:
                raise ValueError
            score = float(embedding(request.data.get('pcm')) @ np.array(saved['vector']))
            matched = score >= float(os.environ.get('VOICE_THRESHOLD', '.65'))
            row.last_verified = timezone.now() if matched else None
            row.save(update_fields=['last_verified'])
            return Response({'status': 'match' if matched else 'uncertain'})
        else:
            pending = request.session.get('voice_pending', {})
            if pending.get('uid') != user.pk or pending.get('version') != version:
                raise ValueError
            start = timezone.datetime.fromisoformat(pending['start'])
            if timezone.now() - start > timedelta(minutes=10):
                request.session.pop('voice_pending', None)
                raise ValueError
            samples = pending['samples']
            if step == 'sample' and len(samples) < 3:
                try:
                    vec = embedding(request.data.get('pcm'))
                except ValueError:
                    return Response({'error': 'Sample unclear. Speak for at least three seconds in a quiet room and try this sample again.'}, status=400)
                if samples:
                    prior = np.array([json.loads(cipher.decrypt(s.encode())) for s in samples])
                    if np.min(prior @ vec) < .45:
                        return Response({'error': 'Sample differs from earlier recordings. Use the same microphone and try this sample again.'}, status=400)
                samples.append(cipher.encrypt(json.dumps(vec.tolist()).encode()).decode())
            elif step == 'complete' and len(samples) == 3:
                vectors = np.array([json.loads(cipher.decrypt(s.encode())) for s in samples])
                if np.min(vectors @ vectors.T) < .45:
                    raise ValueError
                vector = normalize(vectors.mean(axis=0)).tolist()
                token = cipher.encrypt(json.dumps(dict(uid=user.pk, vector=vector)).encode())
                VoiceProfile.objects.update_or_create(user=user, defaults=dict(
                    protected=token.decode(), samples=3, dimensions=len(vector), model=version, last_verified=None, consent_at=start))
                request.session.pop('voice_pending')
                return Response({'enrolled': True})
            else:
                raise ValueError
        request.session['voice_pending'] = pending
        return Response({'samples': len(pending['samples']), 'phrase': 'My voice is my own. Today I choose number ' + str(secrets.randbelow(9000)+1000)})
    except InvalidToken:
        return Response({'error': 'Voice profile key changed. Please enroll again.'}, status=409)
    except ValueError:
        return Response({'error': 'Check sample quality or restart enrollment'}, status=400)
    except (KeyError, ImportError, OSError, RuntimeError):
        logging.getLogger(__name__).exception('Speaker service initialization or inference failed')
        return Response({'error': 'Speaker service unavailable. Please retry in a moment.'}, status=503)


@api_view(['GET'])
@permission_classes([IsVerifiedAdmin])
def admin_voice(request, detail=False):
    logging.getLogger('django').warning('Voice metadata access staff=%s detail=%s', request.user.pk, detail)
    rows = VoiceProfile.objects.all()
    if detail:
        return Response(list(rows.values('user_id', 'model', 'samples', 'updated_at', 'last_verified')[:100]))
    return Response({'profiles': rows.count(), 'commands': VoiceCommand.objects.count()})


# Only read-only navigation is eligible for model selection. Never trust a
# model-supplied URL, executable, identity, administrator action or write.
MODEL_DESTINATIONS = frozenset("""
OPEN_SETTINGS OPEN_HOME OPEN_CHAT OPEN_INTERVIEW OPEN_INTERVIEW_SETUP
OPEN_INTERVIEW_HISTORY OPEN_INTERVIEW_PROGRESS OPEN_LIVE OPEN_LIVE_HISTORY
OPEN_LIVE_SETTINGS OPEN_HISTORY OPEN_LIFE_ASSISTANT OPEN_AGENTS OPEN_ARENA
OPEN_RESEARCH OPEN_KNOWLEDGE OPEN_PROMPTS OPEN_SAVED OPEN_MEMORY OPEN_PLANNER
OPEN_REMINDERS OPEN_GOALS OPEN_HABITS OPEN_PRODUCTIVITY OPEN_JOURNAL
OPEN_PERSONALITY OPEN_PRIVACY
""".split())


def resolve_with_gemini(text, key):
    from google import genai
    from google.genai import types
    instruction = (
        'You are NexusAI. For an explicit navigation request return only '
        '{"type":"ACTION","action":"OPEN_SETTINGS","parameters":{}} substituting '
        'one of these allowed destinations: ' + ', '.join(sorted(MODEL_DESTINATIONS)) +
        '. Otherwise return {"type":"CONVERSATION","response":"brief spoken answer"}. '
        'Never claim an action has happened. No account changes, invented user data, '
        'external tool calls or administrative operations. Reply in the user language.'
    )
    with genai.Client(api_key=key, http_options=types.HttpOptions(timeout=20000)) as client:
        config = types.GenerateContentConfig(system_instruction=instruction,
            response_mime_type='application/json', temperature=0.1, max_output_tokens=512)
        # Prioritize verified working gemini-3.5-flash-lite (2.5-flash-lite returns 404 on this key).
        for model in ('gemini-3.5-flash-lite', 'gemini-2.5-flash'):
            try:
                result = client.models.generate_content(model=model, contents=text, config=config)
                return json.loads(result.text)
            except genai.errors.ClientError as exc:
                if exc.code != 404 or model != 'gemini-3.5-flash-lite':
                    raise


@api_view(['POST'])
def resolve(request):
    text = request.data.get('transcript')
    if not isinstance(text, str) or not 1 <= len(text.strip()) <= 2000:
        return Response({'error': 'Provide a shorter spoken request.'}, status=400)
    key = os.getenv('GEMINI_API_KEY')
    if not key or os.getenv('CONFIRM_GEMINI_FREE', '').lower() != 'true':
        return Response({'error': 'Gemini is unavailable. Direct voice commands still work.'}, status=503)
    try:
        result = resolve_with_gemini(text, key)
    except Exception:
        return Response({'error': 'Gemini could not answer. Please try again.'}, status=502)
    if isinstance(result, dict):
        if (result.get('type') == 'ACTION' and set(result) == {'type', 'action', 'parameters'}
                and isinstance(result['action'], str) and result['action'] in MODEL_DESTINATIONS
                and result['parameters'] == {}):
            return Response(result)
        if (result.get('type') == 'CONVERSATION' and set(result) == {'type', 'response'}
                and isinstance(result['response'], str) and 1 <= len(result['response'].strip()) <= 4000):
            return Response(result)
    return Response({'error': 'Unrecognized assistant response.'}, status=502)


class VoiceLoginThrottle(SimpleRateThrottle):
    scope = 'auth'

    def get_cache_key(self, request, view):
        return self.cache_format % {'scope': self.scope, 'ident': f'vlogin:{self.get_ident(request)}'}


@api_view(['POST'])
@permission_classes([AllowAny])
@throttle_classes([VoiceLoginThrottle])
def voice_login(request):
    """Authenticate an enrolled user using their email + 6s PCM voice sample."""
    import numpy as np

    email = str(request.data.get('email') or '').strip().lower()
    pcm = request.data.get('pcm')
    if not email or '@' not in email:
        return Response({'error': 'Enter your registered email address first.'}, status=400)
    if not isinstance(pcm, str) or not pcm:
        return Response({'error': 'Voice sample is required.'}, status=400)

    UserModel = get_user_model()
    user = UserModel.objects.filter(email__iexact=email).first() or UserModel.objects.filter(username__iexact=email).first()
    if not user or not user.is_active:
        return Response({'error': 'No active account found for this email.'}, status=401)

    try:
        cipher = profile_cipher()
        version = model_version()
        row = VoiceProfile.objects.filter(user=user, model=version).first()
        if not row:
            return Response(
                {'error': 'No voice profile enrolled for this account yet. Sign in normally, then enroll your voice in Nexus Voice settings.'},
                status=404,
            )
        saved = json.loads(cipher.decrypt(row.protected.encode()))
        if saved.get('uid') != user.pk:
            raise ValueError('UID mismatch')
        vec = embedding(pcm)
        score = float(vec @ np.array(saved['vector']))
        threshold = float(os.environ.get('VOICE_THRESHOLD', '.65'))
        if score < threshold:
            row.save(update_fields=['updated_at'])
            return Response(
                {'error': 'Voice did not match closely enough. Speak clearly in a quiet room or use password/OTP login.'},
                status=401,
            )

        row.last_verified = timezone.now()
        row.save(update_fields=['last_verified', 'updated_at'])
        login(request, user, backend='django.contrib.auth.backends.ModelBackend')
        csrf = get_token(request)
        try:
            from apps.accounts.device_tracker import record_login_device_and_session
            record_login_device_and_session(request, user, auth_method='voice')
        except Exception:
            pass
        return Response({
            'user': {
                'id': user.pk,
                'email': user.email or user.username,
                'name': user.first_name or user.username,
            },
            'csrf': csrf,
            'verified_by': 'voice',
        })
    except InvalidToken:
        return Response({'error': 'Voice profile encryption key changed. Please sign in normally and re-enroll.'}, status=409)
    except ValueError:
        return Response({'error': 'Voice sample was unclear. Speak for at least 3 seconds in a quiet room and try again.'}, status=400)
    except (KeyError, ImportError, OSError, RuntimeError):
        logging.getLogger(__name__).exception('Voice login speaker inference failed')
        return Response({'error': 'Speaker verification service is temporarily unavailable. Use password, OTP, or Face ID.'}, status=503)


urlpatterns = [
    path('auth/voice-login/', voice_login),
    path('voice/commands/resolve/', resolve),
    path('voice/preferences/', preferences),
    path('voice/profile/', profile),
    path('voice/verify/', biometric, {'step': 'verify'}),
    path('voice/commands/history/', history),
    path('voice/commands/interpret/', command),
    path('voice/commands/execute/', command, {'execute': True}),
    path('admin/voice/statistics/', admin_voice),
    path('admin/voice/profiles/', admin_voice, {'detail': True}),
] + [path('voice/enrollment/'+step+'/', biometric, {'step': step}) for step in ('start', 'sample', 'complete')]
