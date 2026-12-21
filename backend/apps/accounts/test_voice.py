import base64
import os
import wave
from pathlib import Path
from unittest import skipUnless
from unittest.mock import patch
from cryptography.fernet import Fernet
from django.contrib.auth.models import User
from rest_framework.test import APITestCase
from apps.assistant.models import Reminder
from .models import VoiceProfile


class VoiceTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user('speaker')
        self.client.force_authenticate(self.user)

    def test_preferences(self):
        url = '/api/voice/preferences/'
        self.assertEqual(self.client.patch(url, {'nickname': 'Nova'}).status_code, 200)
        self.assertEqual(self.client.get(url).data['nickname'], 'Nova')
        self.client.force_authenticate(User.objects.create_user('other'))
        self.assertEqual(self.client.get(url).data['nickname'], 'Nexus')
        self.assertEqual(self.client.get('/api/admin/voice/profiles/').status_code, 403)

    def test_commands(self):
        url = '/api/voice/commands/execute/'
        self.assertEqual(self.client.post(url, {'text': 'delete account'}).status_code, 400)
        self.assertEqual(self.client.post(url, {'text': 'open settings'}).data['route'], '/app/settings')
        data = {'text': 'remind me to study in 5 minutes'}
        self.assertEqual(self.client.post(url, data).status_code, 400)
        self.client.post(url, dict(data, confirmed=True), format='json')
        self.assertEqual(Reminder.objects.get(user=self.user).title, 'study')

    @patch.dict('os.environ', VOICE_MODEL_DIR='.', VOICE_MODEL_REVISION='test',
                VOICE_ENCRYPTION_KEY=Fernet.generate_key().decode())
    @patch('apps.accounts.voice.encoder')
    @patch('apps.accounts.voice.embedding')
    def test_profile(self, embed, model):
        import numpy as np
        embed.return_value = np.array([1., 0.])
        def post(action, **data):
            return self.client.post('/api/voice/'+action+'/', data, format='json')
        self.assertEqual(post('enrollment/start').status_code, 400)
        self.assertEqual(post('enrollment/start', consent=True).status_code, 200)
        for i in range(3):
            self.assertEqual(post('enrollment/sample').data['samples'], i+1)
        self.assertTrue(post('enrollment/complete').data['enrolled'])
        self.assertEqual(post('verify').data['status'], 'match')
        embed.return_value = np.array([0., 1.])
        self.assertEqual(post('verify').data['status'], 'uncertain')
        self.client.delete('/api/voice/profile/')
        self.assertFalse(VoiceProfile.objects.exists())

    def test_standard_policy(self):
        import uuid
        from apps.interviews.models import InterviewSession
        from apps.interviews.services.security import register_security_incident
        for enabled in (False, True):
            session = InterviewSession.objects.create(user=self.user, security_mode='standard',
                accommodations={'autoTerminate': enabled}, interview_type='python')
            for i in range(3):
                result = register_security_incident(self.user, session.pk,
                    {'type': 'TAB_SWITCH', 'id': str(uuid.uuid4())})
                self.assertEqual(result['terminated'], enabled and i == 2)
            self.assertEqual(session.security_incidents.count(), 3)

    def test_duplicate_skip(self):
        from apps.interviews.models import InterviewSession
        session = InterviewSession.objects.create(user=self.user, status='in_progress',
            question_count=1, interview_type='python')
        q = session.questions.create(sequence=1, question='Hello?')
        url = f'/api/interviews/{session.pk}/skip-question/'
        data = {'question_id': str(q.pk)}
        self.assertTrue(self.client.post(url, data).data['completed'])
        self.assertEqual(self.client.post(url, data).status_code, 409)
        self.assertTrue(q.answer.skipped)

    @patch.dict(os.environ, VOICE_ENCRYPTION_KEY='', VOICE_MODEL_DIR='')
    def test_default_profile_key(self):
        from .voice import profile_cipher
        from cryptography.fernet import InvalidToken
        with self.settings(SECRET_KEY='test-only-secret-a'):
            token = profile_cipher().encrypt(b'test')
            self.assertEqual(profile_cipher().decrypt(token), b'test')
        with self.settings(SECRET_KEY='test-only-secret-b'):
            with self.assertRaises(InvalidToken):
                profile_cipher().decrypt(token)
        with self.settings(SECRET_KEY='local-development-only-change-this'):
            with self.assertRaises(RuntimeError):
                profile_cipher()

    @skipUnless(os.getenv('VOICE_TEST_WAV_DIR'), 'Needs four synthetic 16 kHz test WAVs')
    @patch.dict(os.environ, VOICE_ENCRYPTION_KEY='', VOICE_MODEL_DIR='')
    def test_real_enrollment(self):
        def request(action, **data):
            result = self.client.post('/api/v1/voice/' + action + '/', data, format='json')
            self.assertEqual(result.status_code, 200, result.data)
            return result.data

        def audio(number):
            with wave.open(str(Path(os.environ['VOICE_TEST_WAV_DIR']) / f'check{number}.wav')) as f:
                return base64.b64encode(f.readframes(f.getnframes())).decode()

        with self.settings(SECRET_KEY='synthetic-enrollment-test-only'):
            self.assertTrue(self.client.get('/health/?voice=1').json()['voice_enrollment'])
            request('enrollment/start', consent=True)
            bad = self.client.post('/api/v1/voice/enrollment/sample/',
                                   {'pcm': base64.b64encode(bytes(160000)).decode()}, format='json')
            self.assertEqual(bad.status_code, 400)
            for i, number in enumerate((3412, 5657, 8236)):
                self.assertEqual(request('enrollment/sample', pcm=audio(number))['samples'], i+1)
            self.assertTrue(request('enrollment/complete')['enrolled'])
            profile = VoiceProfile.objects.get(user=self.user)
            self.assertEqual(profile.dimensions, 512)
            self.assertNotIn('vector', profile.protected)
            self.assertEqual(request('verify', pcm=audio(7467))['status'], 'match')
            self.client.delete('/api/v1/voice/profile/')
            self.assertFalse(VoiceProfile.objects.exists())

    @patch.dict(os.environ, GEMINI_API_KEY='test', CONFIRM_GEMINI_FREE='true')
    @patch('apps.accounts.voice.resolve_with_gemini')
    def test_model_allowlist(self, gemini):
        def resolve(data):
            gemini.return_value = data
            return self.client.post('/api/v1/voice/commands/resolve/', {'transcript':'where are my preferences?'})
        action = dict(type='ACTION', action='OPEN_SETTINGS', parameters={})
        self.assertEqual(resolve(action).data, action)
        for bad in [dict(action, action='OPEN_ADMIN'), dict(action, parameters={'url':'/admin'}),
                    dict(action, action='CREATE_GOAL'), dict(action, script='alert(1)'), []]:
            self.assertEqual(resolve(bad).status_code, 502)
        self.assertEqual(resolve(dict(type='CONVERSATION', response='Hello')).status_code, 200)
        self.client.force_authenticate(None)
        self.assertEqual(resolve(action).status_code, 403)

    def test_voice_history_only_opted_in_categories(self):
        url = '/api/v1/voice/commands/history/'
        self.client.post(url, {'intent': 'OPEN_SETTINGS'})
        self.assertEqual(self.client.get(url).data, [])
        self.client.patch('/api/v1/voice/preferences/', {'history': True}, format='json')
        self.client.post(url, {'intent': 'private transcript'})
        self.client.post(url, {'intent': 'OPEN_SETTINGS', 'transcript': 'private transcript'})
        rows = self.client.get(url).data
        self.assertEqual([row['intent'] for row in rows], ['OPEN_SETTINGS'])
        self.assertNotIn('private transcript', str(rows))

    def test_assistant_write_contracts(self):
        for path, payload, field in [
                ('goals', {'title':'Read books'}, 'goal'),
                ('habits', {'title':'Walk'}, 'habit'),
                ('tasks', {'title':'Practice'}, 'task'),
                ('journal', {'content':'A good day'}, 'entry'),
                ('reminders', {'natural_text':'Remind me to study in 10 minutes',
                               'channels':['in_app']}, 'reminder')]:
            result = self.client.post('/api/v1/assistant/' + path + '/', payload, format='json')
            self.assertEqual(result.status_code, 201, result.data)
            self.assertIn(field, result.data)
