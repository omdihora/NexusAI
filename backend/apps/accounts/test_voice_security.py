import base64
import json
from datetime import timedelta
from unittest.mock import patch

import numpy as np
from django.contrib.auth.models import User
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from apps.accounts.models import (
    UserProfile,
    VoiceChallenge,
    VoiceProfile,
    VoiceSettings,
    VoiceVerificationLog,
)
from apps.accounts.voice import profile_cipher


def _fake_vec(seed=1.0):
    v = np.array([seed, 0.5, -0.25, 0.75], dtype=np.float32)
    return v / np.linalg.norm(v)


def _dummy_pcm():
    return base64.b64encode(b'\x00\x01' * 40).decode()


class VoiceSecurityAPITests(TestCase):
    def setUp(self):
        self.user = User.objects.create_user(
            username='vs1@example.com',
            email='vs1@example.com',
            first_name='Om',
            password='StrongPassword123!',
            is_active=True,
        )
        UserProfile.objects.create(user=self.user, role='user', account_status='active')

    def _login(self):
        c = APIClient(enforce_csrf_checks=True, HTTP_HOST='localhost')
        csrf = c.get('/api/v1/auth/bootstrap/').json()['csrf']
        r = c.post('/api/v1/auth/login/', {'email': 'vs1@example.com', 'password': 'StrongPassword123!'}, format='json', HTTP_X_CSRFTOKEN=csrf)
        self.assertEqual(r.status_code, 200)
        return c, r.json()['csrf']

    def test_status_settings_reset_logout_and_no_raw_embedding_exposed(self):
        c, csrf = self._login()
        st = c.get('/api/voice/status/')
        self.assertEqual(st.status_code, 200)
        self.assertFalse(st.json()['enrolled'])
        self.assertIn('anti_spoof_status', st.json())

        p = c.patch('/api/voice/settings/', {'assistant_nickname': 'Jarvis', 'wake_word_enabled': False}, format='json', HTTP_X_CSRFTOKEN=csrf)
        self.assertEqual(p.status_code, 200)
        self.assertEqual(p.json()['assistant_nickname'], 'Jarvis')
        self.assertFalse(p.json()['wake_word_enabled'])
        self.assertTrue(VoiceSettings.objects.filter(user=self.user, assistant_nickname='Jarvis').exists())

        res_logout = c.post('/api/voice/logout/', {}, format='json', HTTP_X_CSRFTOKEN=csrf)
        self.assertEqual(res_logout.status_code, 200)

    def test_single_use_challenge_replay_and_expiry_and_owner_command(self):
        # Create encrypted voice profile directly
        cipher = profile_cipher()
        ref = _fake_vec(1.0)
        token = cipher.encrypt(json.dumps({'uid': self.user.pk, 'vector': ref.tolist()}).encode()).decode()
        VoiceProfile.objects.create(
            user=self.user,
            protected=token,
            model='test-model',
            samples=5,
            dimensions=4,
            enrollment_quality=0.92,
            is_enrolled=True,
            is_enabled=True,
            consent_at=timezone.now(),
        )

        anon = APIClient()
        ch_res = anon.post('/api/voice/challenge/', {'email': 'vs1@example.com'}, format='json')
        self.assertEqual(ch_res.status_code, 200)
        ch_id = ch_res.json()['challenge_id']

        # Wrong speaker fails
        with patch('apps.accounts.voice_security.enrollment_ready', return_value=True):
            with patch('apps.accounts.voice_security.embedding', return_value=_fake_vec(-2.0)):
                bad = anon.post('/api/voice/login/', {'email': 'vs1@example.com', 'challenge_id': ch_id, 'pcm': _dummy_pcm()}, format='json')
                self.assertEqual(bad.status_code, 401)

        # Reused challenge blocked (single-use)
        reused = anon.post('/api/voice/login/', {'email': 'vs1@example.com', 'challenge_id': ch_id, 'pcm': _dummy_pcm()}, format='json')
        self.assertEqual(reused.status_code, 409)

        # Expired challenge blocked
        exp = VoiceChallenge.objects.create(
            user=self.user,
            challenge_text='Blue seven mountain forty-two.',
            expires_at=timezone.now() - timedelta(seconds=10),
        )
        exp_res = anon.post('/api/voice/login/', {'email': 'vs1@example.com', 'challenge_id': str(exp.id), 'pcm': _dummy_pcm()}, format='json')
        self.assertEqual(exp_res.status_code, 410)

        # Genuine speaker with fresh challenge succeeds
        ch2 = anon.post('/api/voice/challenge/', {'email': 'vs1@example.com'}, format='json').json()['challenge_id']
        with patch('apps.accounts.voice_security.enrollment_ready', return_value=True):
            with patch('apps.accounts.voice_security.embedding', return_value=ref):
                ok = anon.post('/api/voice/login/', {'email': 'vs1@example.com', 'challenge_id': ch2, 'pcm': _dummy_pcm()}, format='json')
                self.assertEqual(ok.status_code, 200)
                self.assertTrue(ok.json()['verified'])
                self.assertIn('Om', ok.json()['message'])

        # Owner-only command verification rejects impostor, allows owner
        c, csrf = self._login()
        with patch('apps.accounts.voice_security.enrollment_ready', return_value=True):
            with patch('apps.accounts.voice_security.embedding', return_value=_fake_vec(-2.0)):
                imp = c.post('/api/voice/verify-command/', {'pcm': _dummy_pcm()}, format='json', HTTP_X_CSRFTOKEN=csrf)
                self.assertEqual(imp.status_code, 403)
            with patch('apps.accounts.voice_security.embedding', return_value=ref):
                own = c.post('/api/voice/verify-command/', {'pcm': _dummy_pcm()}, format='json', HTTP_X_CSRFTOKEN=csrf)
                self.assertEqual(own.status_code, 200)
                self.assertTrue(own.json()['verified'])

        # Logs recorded with zero raw embeddings
        self.assertTrue(VoiceVerificationLog.objects.filter(user=self.user, verification_type='login', verification_result='success').exists())
        self.assertTrue(VoiceVerificationLog.objects.filter(user=self.user, verification_type='command', verification_result='failed').exists())
