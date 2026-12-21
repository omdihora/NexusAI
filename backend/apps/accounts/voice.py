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
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAdminUser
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


@api_view(['GET', 'DELETE'])
def history(request):
    rows = VoiceCommand.objects.filter(user=request.user)
    rows.filter(created__lt=timezone.now()-timedelta(days=30)).delete()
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


def embedding(data):
    import numpy as np
    if not isinstance(data, str) or len(data) > 350000:
        raise ValueError
    audio = np.frombuffer(base64.b64decode(data, validate=True), dtype='<i2').astype('float32') / 32768
    if not 48000 <= len(audio) <= 160000 or np.mean(abs(audio) > .99) > .01:
        raise ValueError
    levels = np.sqrt(np.mean(audio[:len(audio)//320*320].reshape(-1, 320)**2, axis=1))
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
@permission_classes([IsAdminUser])
def admin_voice(request, detail=False):
    logging.getLogger('django').warning('Voice metadata access staff=%s detail=%s', request.user.pk, detail)
    rows = VoiceProfile.objects.all()
    if detail:
        return Response(list(rows.values('user_id', 'model', 'samples', 'updated_at', 'last_verified')[:100]))
    return Response({'profiles': rows.count(), 'commands': VoiceCommand.objects.count()})


urlpatterns = [
    path('voice/preferences/', preferences),
    path('voice/profile/', profile),
    path('voice/verify/', biometric, {'step': 'verify'}),
    path('voice/commands/history/', history),
    path('voice/commands/interpret/', command),
    path('voice/commands/execute/', command, {'execute': True}),
    path('admin/voice/statistics/', admin_voice),
    path('admin/voice/profiles/', admin_voice, {'detail': True}),
] + [path('voice/enrollment/'+step+'/', biometric, {'step': step}) for step in ('start', 'sample', 'complete')]
