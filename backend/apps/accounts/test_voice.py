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
