from unittest.mock import patch
from django.contrib.auth.models import User
from django.test import TestCase
from rest_framework.test import APIClient

from apps.accounts.models import UserProfile
from apps.interviews.models import InterviewQuestion, InterviewSession
from apps.interviews.services.scoring import HR_WEIGHTS, TECHNICAL_WEIGHTS, calculate_score


class InterviewScoringUnitTests(TestCase):
    def test_weighted_scoring_and_missing_metrics(self):
        res = calculate_score(
            {
                'technical_accuracy': 80,
                'answer_relevance': 90,
                'communication': 70,
                'speaking_fluency': None,
                'grammar_vocabulary': 85,
                'answer_structure': 75,
            },
            TECHNICAL_WEIGHTS,
        )
        self.assertIsNotNone(res['score'])
        self.assertEqual(res['coverage'], 0.85)

    def test_all_missing_returns_none_never_fake_score(self):
        res = calculate_score({}, HR_WEIGHTS)
        self.assertIsNone(res['score'])
        self.assertEqual(res['coverage'], 0.0)


class InterviewStudioAPITests(TestCase):
    def setUp(self):
        self.u1 = User.objects.create_user(username='iv1@example.com', email='iv1@example.com', password='StrongPassword123!', is_active=True)
        UserProfile.objects.create(user=self.u1, role='user', account_status='active')
        self.u2 = User.objects.create_user(username='iv2@example.com', email='iv2@example.com', password='StrongPassword123!', is_active=True)
        UserProfile.objects.create(user=self.u2, role='user', account_status='active')

    def _login(self, email):
        c = APIClient(enforce_csrf_checks=True, HTTP_HOST='localhost')
        csrf = c.get('/api/v1/auth/bootstrap/').json()['csrf']
        r = c.post('/api/v1/auth/login/', {'email': email, 'password': 'StrongPassword123!'}, format='json', HTTP_X_CSRFTOKEN=csrf)
        self.assertEqual(r.status_code, 200)
        return c, r.json()['csrf']

    def test_full_interview_lifecycle_isolation_idempotency_and_fallback(self):
        anon = APIClient()
        self.assertIn(anon.get('/api/interviews/history/').status_code, (401, 403))

        c1, csrf1 = self._login('iv1@example.com')
        c2, csrf2 = self._login('iv2@example.com')

        cats = c1.get('/api/interviews/categories/')
        self.assertEqual(cats.status_code, 200)
        self.assertEqual(len(cats.json()['categories']), 25)

        created = c1.post(
            '/api/interviews/create/',
            {
                'interview_type': 'python',
                'target_role': 'Python Backend Developer',
                'difficulty': 'intermediate',
                'practice_mode': 'guided',
                'language': 'en-IN',
                'question_count': 2,
                'duration_minutes': 10,
                'recording_enabled': True,
                'consents': {'camera': True, 'microphone': True, 'recording': True},
            },
            format='json',
            HTTP_X_CSRFTOKEN=csrf1,
        )
        self.assertEqual(created.status_code, 201)
        sid = created.json()['session_id']

        # Cross-user isolation enforced
        self.assertEqual(c2.get(f'/api/interviews/{sid}/').status_code, 404)
        self.assertEqual(c2.delete(f'/api/interviews/{sid}/', HTTP_X_CSRFTOKEN=csrf2).status_code, 404)

        # Start using local fallback when external AI providers are unavailable
        with patch('apps.interviews.services.provider_router.call_interview_json_llm', return_value=(None, '', 'quota_exhausted')):
            started = c1.post(f'/api/interviews/{sid}/start/', {}, format='json', HTTP_X_CSRFTOKEN=csrf1)
        self.assertEqual(started.status_code, 200)
        q1 = started.json()['current_question']
        self.assertTrue(len(q1['question']) > 5)

        # Submit answer with mocked validated evaluation + idempotency check
        mock_eval_raw = {
            'scores': {
                'technical_accuracy': 85,
                'answer_relevance': 90,
                'communication': 80,
                'speaking_fluency': 78,
                'grammar_vocabulary': 88,
                'answer_structure': 82,
            },
            'strengths': ['Clear comparison between mutable lists and immutable tuples.'],
            'improvements': ['Mention memory overhead difference.'],
            'technical_errors': [],
            'missing_concepts': ['hashability for dict keys'],
            'improved_answer': 'Lists are mutable sequences while tuples are immutable and hashable when elements are hashable.',
            'evidence': ['lists are mutable'],
            'limitations': [],
            'next_question': 'When can a tuple be used as a dictionary key?',
            'is_follow_up': True,
        }
        with patch('apps.interviews.services.evaluator.call_interview_json_llm', return_value=(mock_eval_raw, 'gemini:gemini-3.5-flash-lite', '')):
            sub = c1.post(
                f'/api/interviews/{sid}/submit-answer/',
                {
                    'question_id': q1['id'],
                    'transcript': 'Lists are mutable and tuples are immutable in Python.',
                    'duration_seconds': 24.5,
                    'idempotency_key': 'idem-q1-001',
                    'speech_metrics': {'wordCount': 9, 'wordsPerMinute': 125, 'detectedFillerWords': 0, 'fillerRate': 0},
                    'visual_metrics': {'cameraFacingPercentage': 92, 'validObservationSeconds': 22.0, 'orientationChanges': 1},
                },
                format='json',
                HTTP_X_CSRFTOKEN=csrf1,
            )
        self.assertEqual(sub.status_code, 200)
        self.assertTrue(sub.json()['answer']['evaluation_available'])
        self.assertIsNotNone(sub.json()['answer']['score'])
        self.assertTrue(sub.json()['next_question']['is_follow_up'])

        # Duplicate submission with same idempotency key returns duplicate=True
        dup = c1.post(
            f'/api/interviews/{sid}/submit-answer/',
            {
                'question_id': q1['id'],
                'transcript': 'Lists are mutable and tuples are immutable in Python.',
                'duration_seconds': 24.5,
                'idempotency_key': 'idem-q1-001',
            },
            format='json',
            HTTP_X_CSRFTOKEN=csrf1,
        )
        self.assertEqual(dup.status_code, 200)
        self.assertTrue(dup.json()['duplicate'])

        # Skip Q2
        q2 = sub.json()['next_question']
        sk = c1.post(f'/api/interviews/{sid}/skip-question/', {'question_id': q2['id']}, format='json', HTTP_X_CSRFTOKEN=csrf1)
        self.assertEqual(sk.status_code, 200)
        self.assertTrue(sk.json()['completed'])

        # Coaching events + pause/resume
        ev = c1.post(
            f'/api/interviews/{sid}/coaching-events/',
            {'event_type': 'CAMERA_ORIENTATION', 'message': 'Try facing the camera.', 'severity': 'warning', 'timestamp_ms': 4200},
            format='json',
            HTTP_X_CSRFTOKEN=csrf1,
        )
        self.assertEqual(ev.status_code, 201)

        # Complete & verify report + progress + history
        comp = c1.post(f'/api/interviews/{sid}/complete/', {'duration_seconds': 180}, format='json', HTTP_X_CSRFTOKEN=csrf1)
        self.assertEqual(comp.status_code, 200)
        rep = comp.json()['report']
        self.assertEqual(rep['questions_answered'], 1)
        self.assertEqual(rep['questions_skipped'], 1)
        self.assertEqual(rep['camera_facing_percentage'], 92)
        self.assertIsNotNone(rep['overall_score'])

        prog = c1.get('/api/interviews/progress/')
        self.assertEqual(prog.status_code, 200)
        self.assertEqual(prog.json()['completed_sessions'], 1)

        hist = c1.get('/api/interviews/history/')
        self.assertEqual(hist.status_code, 200)
        self.assertEqual(len(hist.json()['sessions']), 1)

        # Delete session
        self.assertEqual(c1.delete(f'/api/interviews/{sid}/', HTTP_X_CSRFTOKEN=csrf1).status_code, 204)
        self.assertEqual(InterviewSession.objects.filter(id=sid).count(), 0)
