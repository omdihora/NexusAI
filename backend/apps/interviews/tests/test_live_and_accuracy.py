from unittest.mock import patch
from django.contrib.auth.models import User
from django.test import TestCase
from rest_framework.test import APIClient

from apps.accounts.models import UserProfile
from apps.interviews.models import LiveConversationMessage, LiveConversationSession
from apps.interviews.services.concept_evaluation import (
    ConceptEvaluation,
    ExpectedConcept,
    QuestionRubric,
    ValidatedAnswerEvaluation,
    calculate_concept_score,
    classification_metrics,
)


class ConceptEvaluationUnitTests(TestCase):
    def _sample_rubric(self):
        return QuestionRubric(
            question='Explain the difference between a list and a tuple in Python.',
            category='python',
            difficulty='beginner',
            expected_concepts=[
                ExpectedConcept(concept_id='mutability', description='List is mutable, tuple is immutable', weight=50),
                ExpectedConcept(concept_id='hashability', description='Tuple can be dict key if elements are hashable', weight=30),
                ExpectedConcept(concept_id='syntax', description='Square brackets vs parentheses', weight=20),
            ],
            reference_answer='Lists are mutable sequences using [], while tuples are immutable sequences using ().',
        )

    def test_full_coverage_concept_score(self):
        rubric = self._sample_rubric()
        evaluation = ValidatedAnswerEvaluation(
            concepts=[
                ConceptEvaluation(concept_id='mutability', status='correct', awarded_fraction=1.0, explanation='Accurate'),
                ConceptEvaluation(concept_id='hashability', status='partially_correct', awarded_fraction=0.5, explanation='Partial'),
                ConceptEvaluation(concept_id='syntax', status='incorrect', awarded_fraction=0.0, explanation='Missed'),
            ]
        )
        res = calculate_concept_score(rubric, evaluation)
        self.assertEqual(res['status'], 'assessed')
        self.assertEqual(res['coverage'], 1.0)
        self.assertEqual(res['score'], 65.0)

    def test_low_coverage_returns_insufficient_evidence(self):
        rubric = self._sample_rubric()
        evaluation = ValidatedAnswerEvaluation(
            concepts=[
                ConceptEvaluation(concept_id='mutability', status='uncertain', awarded_fraction=None, explanation='Unclear'),
                ConceptEvaluation(concept_id='hashability', status='uncertain', awarded_fraction=None, explanation='Unclear'),
                ConceptEvaluation(concept_id='syntax', status='correct', awarded_fraction=1.0, explanation='Accurate'),
            ]
        )
        res = calculate_concept_score(rubric, evaluation, min_coverage=0.8)
        self.assertEqual(res['status'], 'insufficient_evidence')
        self.assertIsNone(res['score'])
        self.assertEqual(res['coverage'], 0.2)

    def test_duplicate_or_unknown_concept_raises(self):
        rubric = self._sample_rubric()
        bad = ValidatedAnswerEvaluation(
            concepts=[
                ConceptEvaluation(concept_id='unknown', status='correct', awarded_fraction=1.0, explanation='Invalid'),
            ]
        )
        with self.assertRaises(ValueError):
            calculate_concept_score(rubric, bad)

    def test_classification_metrics(self):
        m = classification_metrics(true_positive=8, false_positive=2, true_negative=9, false_negative=1)
        self.assertEqual(m['sample_size'], 20)
        self.assertEqual(m['accuracy'], 0.85)
        self.assertEqual(m['precision'], 0.8)
        self.assertEqual(m['recall'], 0.8889)
        self.assertEqual(m['f1'], 0.8421)

        empty = classification_metrics(0, 0, 0, 0)
        self.assertIsNone(empty['accuracy'])
        self.assertIsNone(empty['f1'])


class NexusLiveAPITests(TestCase):
    def setUp(self):
        self.u1 = User.objects.create_user(username='live1@example.com', email='live1@example.com', password='StrongPassword123!', is_active=True)
        UserProfile.objects.create(user=self.u1, role='user', account_status='active')
        self.u2 = User.objects.create_user(username='live2@example.com', email='live2@example.com', password='StrongPassword123!', is_active=True)
        UserProfile.objects.create(user=self.u2, role='user', account_status='active')

    def _login(self, email):
        c = APIClient(enforce_csrf_checks=True, HTTP_HOST='localhost')
        csrf = c.get('/api/v1/auth/bootstrap/').json()['csrf']
        r = c.post('/api/v1/auth/login/', {'email': email, 'password': 'StrongPassword123!'}, format='json', HTTP_X_CSRFTOKEN=csrf)
        self.assertEqual(r.status_code, 200)
        return c, r.json()['csrf']

    def test_live_session_crud_isolation_temp_mode_and_stream(self):
        anon = APIClient()
        self.assertIn(anon.get('/api/interviews/live/sessions/').status_code, (401, 403))

        c1, csrf1 = self._login('live1@example.com')
        c2, csrf2 = self._login('live2@example.com')

        # Create normal persistent session
        created = c1.post(
            '/api/interviews/live/sessions/',
            {'title': 'Morning chat', 'language': 'en-IN', 'is_temporary': False},
            format='json',
            HTTP_X_CSRFTOKEN=csrf1,
        )
        self.assertEqual(created.status_code, 201)
        sid = created.json()['session']['id']

        # Cross-user isolation
        self.assertEqual(c2.get(f'/api/interviews/live/sessions/{sid}/').status_code, 404)
        self.assertEqual(c2.delete(f'/api/interviews/live/sessions/{sid}/', HTTP_X_CSRFTOKEN=csrf2).status_code, 404)

        # Mock streaming reply (returns (generator, model_used))
        def fake_stream(*args, **kwargs):
            def _gen():
                yield 'Hello '
                yield 'from Nexus Live.'
            return _gen(), 'gemini:gemini-3.5-flash-lite'

        with patch('apps.interviews.services.live_conversation.stream_live_reply', side_effect=fake_stream):
            with patch('services.assistant_intelligence.extract_and_persist_memories_sync') as mock_mem:
                resp = c1.post(
                    f'/api/interviews/live/sessions/{sid}/stream/',
                    {'message': 'Hi there!'},
                    format='json',
                    HTTP_X_CSRFTOKEN=csrf1,
                )
                self.assertEqual(resp.status_code, 200)
                body = b''.join(resp.streaming_content).decode('utf-8')
                self.assertIn('Hello ', body)
                self.assertIn('from Nexus Live.', body)
                self.assertIn('"type": "done"', body)
                self.assertEqual(mock_mem.call_count, 1)

        msgs = list(LiveConversationMessage.objects.filter(session_id=sid).order_by('id'))
        self.assertEqual(len(msgs), 2)
        self.assertEqual(msgs[0].role, 'user')
        self.assertEqual(msgs[1].role, 'assistant')
        self.assertEqual(msgs[1].content, 'Hello from Nexus Live.')

        # Temporary session does not persist messages or trigger memory extraction
        temp = c1.post(
            '/api/interviews/live/sessions/',
            {'title': 'Temp chat', 'language': 'en-IN', 'is_temporary': True},
            format='json',
            HTTP_X_CSRFTOKEN=csrf1,
        )
        self.assertEqual(temp.status_code, 201)
        tsid = temp.json()['session']['id']

        with patch('apps.interviews.services.live_conversation.stream_live_reply', side_effect=fake_stream):
            with patch('services.assistant_intelligence.extract_and_persist_memories_sync') as mock_mem:
                resp = c1.post(
                    f'/api/interviews/live/sessions/{tsid}/stream/',
                    {'message': 'Do not save this to memory.'},
                    format='json',
                    HTTP_X_CSRFTOKEN=csrf1,
                )
                self.assertEqual(resp.status_code, 200)
                _ = b''.join(resp.streaming_content)
                self.assertEqual(mock_mem.call_count, 0)
        self.assertEqual(LiveConversationMessage.objects.filter(session_id=tsid).count(), 0)

        # Delete session
        deleted = c1.delete(f'/api/interviews/live/sessions/{sid}/', HTTP_X_CSRFTOKEN=csrf1)
        self.assertEqual(deleted.status_code, 204)
        self.assertFalse(LiveConversationSession.objects.filter(id=sid).exists())

    def test_admin_interviews_and_live_rbac(self):
        from apps.analytics.models import AdminAuditLog
        from apps.interviews.models import InterviewQuestion, InterviewSession

        admin_user = User.objects.create_user(
            username='admin_iv@example.com',
            email='admin_iv@example.com',
            password='AdminPassword123!',
            is_active=True,
            is_staff=True,
        )
        UserProfile.objects.create(user=admin_user, role='admin', account_status='active')

        iv = InterviewSession.objects.create(
            user=self.u1,
            interview_type='python',
            target_role='Backend Engineer',
            difficulty='intermediate',
            status='completed',
            overall_score=84.5,
        )
        InterviewQuestion.objects.create(session=iv, sequence=1, question='Explain GIL in Python.', category='python')
        saved_live = LiveConversationSession.objects.create(user=self.u1, title='Saved Live Chat', is_temporary=False)
        LiveConversationMessage.objects.create(session=saved_live, role='user', content='Hello Nexus')
        LiveConversationSession.objects.create(user=self.u1, title='Secret Temp', is_temporary=True)

        # Regular user denied
        reg_client, _ = self._login('live1@example.com')
        self.assertEqual(reg_client.get('/api/v1/admin/interviews/').status_code, 403)
        self.assertEqual(reg_client.get('/api/v1/admin/live-sessions/').status_code, 403)

        # Verified admin allowed
        ac = APIClient(enforce_csrf_checks=True, HTTP_HOST='localhost')
        csrf = ac.get('/api/v1/auth/bootstrap/').json()['csrf']
        r_login = ac.post('/api/v1/auth/login/', {'email': 'admin_iv@example.com', 'password': 'AdminPassword123!'}, format='json', HTTP_X_CSRFTOKEN=csrf)
        self.assertEqual(r_login.status_code, 200)
        csrf = r_login.json()['csrf']
        r_adm = ac.post('/api/v1/admin/auth/login/', {'email': 'admin_iv@example.com', 'password': 'AdminPassword123!'}, format='json', HTTP_X_CSRFTOKEN=csrf)
        self.assertEqual(r_adm.status_code, 200)

        iv_list = ac.get('/api/v1/admin/interviews/')
        self.assertEqual(iv_list.status_code, 200)
        self.assertEqual(iv_list.json()['kpis']['total_interviews'], 1)
        self.assertEqual(iv_list.json()['kpis']['total_live_sessions'], 1)

        iv_det = ac.get(f'/api/v1/admin/interviews/{iv.id}/')
        self.assertEqual(iv_det.status_code, 200)
        self.assertEqual(len(iv_det.json()['questions']), 1)

        live_list = ac.get('/api/v1/admin/live-sessions/')
        self.assertEqual(live_list.status_code, 200)
        self.assertEqual(len(live_list.json()['results']), 1)
        self.assertEqual(live_list.json()['results'][0]['title'], 'Saved Live Chat')

        live_det = ac.get(f'/api/v1/admin/live-sessions/{saved_live.id}/')
        self.assertEqual(live_det.status_code, 200)
        self.assertEqual(len(live_det.json()['messages']), 1)

        self.assertTrue(AdminAuditLog.objects.filter(action='admin.view_interview').exists())
        self.assertTrue(AdminAuditLog.objects.filter(action='admin.view_live_session').exists())
