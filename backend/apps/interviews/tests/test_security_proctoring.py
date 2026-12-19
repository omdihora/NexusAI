import uuid
from unittest.mock import patch
from django.contrib.auth.models import User
from django.test import TestCase
from rest_framework.test import APIClient

from apps.accounts.models import UserProfile
from apps.interviews.models import InterviewSecurityIncident, InterviewSession


class SecurityProctoringAPITests(TestCase):
    def setUp(self):
        self.u1 = User.objects.create_user(username='sec1@example.com', email='sec1@example.com', password='StrongPassword123!', is_active=True)
        UserProfile.objects.create(user=self.u1, role='user', account_status='active')
        self.u2 = User.objects.create_user(username='sec2@example.com', email='sec2@example.com', password='StrongPassword123!', is_active=True)
        UserProfile.objects.create(user=self.u2, role='user', account_status='active')

    def _login(self, email):
        c = APIClient(enforce_csrf_checks=True, HTTP_HOST='localhost')
        csrf = c.get('/api/v1/auth/bootstrap/').json()['csrf']
        r = c.post('/api/v1/auth/login/', {'email': email, 'password': 'StrongPassword123!'}, format='json', HTTP_X_CSRFTOKEN=csrf)
        self.assertEqual(r.status_code, 200)
        return c, r.json()['csrf']

    def test_three_strike_termination_idempotency_and_guards(self):
        c1, csrf1 = self._login('sec1@example.com')
        c2, csrf2 = self._login('sec2@example.com')

        # 1. Create a guided practice session (strict incident should be rejected)
        prac = c1.post(
            '/api/interviews/create/',
            {
                'interview_type': 'python',
                'difficulty': 'intermediate',
                'practice_mode': 'guided',
                'security_mode': 'practice',
                'language': 'en-IN',
                'question_count': 3,
                'duration_minutes': 15,
            },
            format='json',
            HTTP_X_CSRFTOKEN=csrf1,
        )
        self.assertEqual(prac.status_code, 201)
        psid = prac.json()['session_id']
        rej = c1.post(
            f'/api/interviews/{psid}/security/incident/',
            {'id': str(uuid.uuid4()), 'type': 'TAB_SWITCH', 'description': 'Switched tab'},
            format='json',
            HTTP_X_CSRFTOKEN=csrf1,
        )
        self.assertEqual(rej.status_code, 400)

        # 2. Strict session requires consent on initialize
        strict = c1.post(
            '/api/interviews/create/',
            {
                'interview_type': 'python',
                'target_role': 'Backend Engineer',
                'difficulty': 'intermediate',
                'practice_mode': 'guided',
                'security_mode': 'strict',
                'language': 'en-IN',
                'question_count': 3,
                'duration_minutes': 15,
            },
            format='json',
            HTTP_X_CSRFTOKEN=csrf1,
        )
        self.assertEqual(strict.status_code, 201)
        sid = strict.json()['session_id']

        no_consent = c1.post(
            f'/api/interviews/{sid}/security/initialize/',
            {'security_mode': 'strict', 'consent_accepted': False},
            format='json',
            HTTP_X_CSRFTOKEN=csrf1,
        )
        self.assertEqual(no_consent.status_code, 400)

        init_ok = c1.post(
            f'/api/interviews/{sid}/security/initialize/',
            {'security_mode': 'strict', 'consent_accepted': True, 'accommodations': {'noFullscreen': True}},
            format='json',
            HTTP_X_CSRFTOKEN=csrf1,
        )
        self.assertEqual(init_ok.status_code, 200)
        self.assertEqual(init_ok.json()['security_mode'], 'strict')

        with patch('apps.interviews.services.provider_router.call_interview_json_llm', return_value=(None, '', 'mock')):
            st = c1.post(f'/api/interviews/{sid}/start/', {}, format='json', HTTP_X_CSRFTOKEN=csrf1)
        self.assertEqual(st.status_code, 200)
        q1_id = st.json()['current_question']['id']

        # 3. Cross-user isolation
        self.assertEqual(c2.get(f'/api/interviews/{sid}/security/status/').status_code, 404)
        self.assertEqual(c2.get(f'/api/interviews/{sid}/security/report/').status_code, 404)

        # 4. Technical failure must NOT increment warnings
        tech = c1.post(
            f'/api/interviews/{sid}/security/incident/',
            {'id': str(uuid.uuid4()), 'type': 'CAMERA_DISCONNECTED', 'description': 'Camera unplugged'},
            format='json',
            HTTP_X_CSRFTOKEN=csrf1,
        )
        self.assertEqual(tech.status_code, 200)
        self.assertEqual(tech.json()['warningCount'], 0)
        self.assertFalse(tech.json()['counted'])

        # 5. Low-confidence object detection must NOT count
        low_conf = c1.post(
            f'/api/interviews/{sid}/security/incident/',
            {'id': str(uuid.uuid4()), 'type': 'PHONE_DETECTED', 'description': 'Maybe phone', 'evidence': {'confidence': 0.42}},
            format='json',
            HTTP_X_CSRFTOKEN=csrf1,
        )
        self.assertEqual(low_conf.status_code, 200)
        self.assertEqual(low_conf.json()['warningCount'], 0)
        self.assertFalse(low_conf.json()['counted'])

        # 6. Warning 1 + idempotent duplicate retry
        inc1_id = str(uuid.uuid4())
        w1 = c1.post(
            f'/api/interviews/{sid}/security/incident/',
            {'id': inc1_id, 'type': 'TAB_SWITCH', 'description': 'Switched away from tab'},
            format='json',
            HTTP_X_CSRFTOKEN=csrf1,
        )
        self.assertEqual(w1.status_code, 200)
        self.assertEqual(w1.json()['warningCount'], 1)
        self.assertFalse(w1.json()['terminated'])

        w1_dup = c1.post(
            f'/api/interviews/{sid}/security/incident/',
            {'id': inc1_id, 'type': 'TAB_SWITCH', 'description': 'Switched away from tab'},
            format='json',
            HTTP_X_CSRFTOKEN=csrf1,
        )
        self.assertEqual(w1_dup.status_code, 200)
        self.assertEqual(w1_dup.json()['warningCount'], 1)
        self.assertTrue(w1_dup.json().get('duplicate'))

        # Acknowledge does not reset warning count
        ack = c1.post(
            f'/api/interviews/{sid}/security/acknowledge/',
            {'incident_id': inc1_id},
            format='json',
            HTTP_X_CSRFTOKEN=csrf1,
        )
        self.assertEqual(ack.status_code, 200)
        self.assertEqual(ack.json()['warning_count'], 1)

        # 7. Warning 2 (Final Warning)
        w2 = c1.post(
            f'/api/interviews/{sid}/security/incident/',
            {'id': str(uuid.uuid4()), 'type': 'PHONE_DETECTED', 'description': 'Mobile phone detected', 'evidence': {'confidence': 0.91}},
            format='json',
            HTTP_X_CSRFTOKEN=csrf1,
        )
        self.assertEqual(w2.status_code, 200)
        self.assertEqual(w2.json()['warningCount'], 2)
        self.assertFalse(w2.json()['terminated'])
        self.assertEqual(w2.json()['warningTitle'], 'FINAL SECURITY WARNING')

        # 8. Warning 3 -> Automatic termination
        w3 = c1.post(
            f'/api/interviews/{sid}/security/incident/',
            {'id': str(uuid.uuid4()), 'type': 'MULTIPLE_PEOPLE', 'description': 'Another person detected', 'evidence': {'people_count': 2}},
            format='json',
            HTTP_X_CSRFTOKEN=csrf1,
        )
        self.assertEqual(w3.status_code, 200)
        self.assertEqual(w3.json()['warningCount'], 3)
        self.assertTrue(w3.json()['terminated'])

        sess = InterviewSession.objects.get(id=sid)
        self.assertEqual(sess.status, 'terminated')
        self.assertEqual(InterviewSecurityIncident.objects.filter(session=sess).count(), 3)

        # 9. Terminated session rejects further answers, skips, starts, and next questions
        ans_rej = c1.post(
            f'/api/interviews/{sid}/submit-answer/',
            {'question_id': q1_id, 'transcript': 'Trying to submit after termination', 'duration_seconds': 5},
            format='json',
            HTTP_X_CSRFTOKEN=csrf1,
        )
        self.assertEqual(ans_rej.status_code, 403)
        self.assertEqual(c1.post(f'/api/interviews/{sid}/skip-question/', {}, format='json', HTTP_X_CSRFTOKEN=csrf1).status_code, 403)
        self.assertEqual(c1.post(f'/api/interviews/{sid}/start/', {}, format='json', HTTP_X_CSRFTOKEN=csrf1).status_code, 403)
        self.assertEqual(c1.post(f'/api/interviews/{sid}/next-question/', {}, format='json', HTTP_X_CSRFTOKEN=csrf1).status_code, 403)

        # 10. Incident report returns complete metadata
        rep = c1.get(f'/api/interviews/{sid}/security/report/')
        self.assertEqual(rep.status_code, 200)
        self.assertEqual(rep.json()['warning_count'], 3)
        self.assertEqual(len(rep.json()['incidents']), 3)
        self.assertIn('Terminated', rep.json()['status_label'])
