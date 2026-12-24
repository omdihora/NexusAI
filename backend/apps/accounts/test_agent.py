from datetime import timedelta
from unittest.mock import patch
from django.contrib.auth.models import User
from django.utils import timezone
from rest_framework.test import APITestCase
from apps.interviews.models import InterviewSession
from .models import AgentWorkflow


class AgentTests(APITestCase):
    def setUp(self):
        self.user = User.objects.create_user('speaker')
        self.client.force_authenticate(self.user)
        self.fields = dict(interviewType='ai_ml', questionCount=5, difficulty='advanced', securityMode='standard')
        self.payload = dict(interview_type='ai_ml', question_count=5, difficulty='advanced',
                            security_mode='standard', language='en-IN', duration_minutes=15, reviewed=True,
                            consents=dict(camera=True, microphone=True, video_analysis=True, security_consent=True))

    def post(self, path, **data):
        return self.client.post('/api/v1/agent/'+path+'/', data, format='json')

    def test_checkpoint(self):
        self.assertEqual(self.post('resolve-field', values={'script':'bad'}).status_code, 400)
        draft = self.post('resolve-field', values={'interviewType':'ai_ml'}).data
        self.assertEqual(draft['pendingField'], 'questionCount')
        uid = draft['id']
        self.assertEqual(self.post('execute', workflow_id=uid, **self.payload).status_code, 409)
        self.client.force_authenticate(User.objects.create_user('other'))
        self.assertEqual(self.post('resolve-field', id=uid, values={}).status_code, 404)
        self.assertEqual(self.post('execute', workflow_id=uid, **self.payload).status_code, 404)
        self.client.force_authenticate(None)
        self.assertIn(self.post('plan', transcript='test').status_code, [401,403])

    def test_review_and_replay(self):
        uid = self.post('resolve-field', values=self.fields).data['id']
        self.payload['workflow_id'] = uid
        for changes in [{'consents':{}}, {'recording_enabled':True}, {'reviewed':False}, {'question_count':10}]:
            self.assertIn(self.post('execute', **{**self.payload, **changes}).status_code, [400,409])
        self.assertEqual(self.post('execute', **self.payload).status_code, 201)
        self.assertEqual(self.post('execute', **self.payload).status_code, 409)
        self.assertEqual(InterviewSession.objects.get(user=self.user).interview_type, 'ai_ml')

    def test_cancel_and_expire(self):
        uid = self.post('resolve-field', values=self.fields).data['id']
        self.assertEqual(self.post('workflows/'+uid+'/cancel').data['values'], {})
        self.assertEqual(self.post('execute', workflow_id=uid, **self.payload).status_code, 409)
        uid = self.post('resolve-field', values=self.fields).data['id']
        AgentWorkflow.objects.filter(pk=uid).update(expires=timezone.now()-timedelta(minutes=1))
        self.assertEqual(self.post('execute', workflow_id=uid, **self.payload).status_code, 409)

    @patch('apps.accounts.agent.propose')
    def test_tool_validation(self, propose):
        for proposal in [('navigate', {'action':'OPEN_ADMIN'}), ('shell', {}), ('prepare_interview', {'record':True})]:
            propose.return_value = proposal
            self.assertEqual(self.post('plan', transcript='test').status_code, 400)
        propose.return_value = ('prepare_form', {'page':'admin','value':'example'})
        self.assertEqual(self.post('plan', transcript='test').status_code, 400)
        propose.return_value = ('prepare_form', {'page':'arena','value':'example'})
        self.assertEqual(self.post('plan', transcript='test').data['field'], 'prompt')
        propose.side_effect = RuntimeError('quota')
        self.assertEqual(self.post('interpret', transcript='test').status_code, 503)

    @patch.dict('os.environ', {'GEMINI_API_KEY':'test', 'CONFIRM_GEMINI_FREE':'true', 'GROQ_API_KEY':'', 'OPENROUTER_API_KEY':'test'})
    @patch('apps.accounts.agent.httpx.post')
    @patch('google.genai.Client')
    def test_quota(self, client, post):
        from google.genai.errors import ClientError
        client.return_value.__enter__.return_value.models.generate_content.side_effect = ClientError(429, {'message':'Quota'})
        post.return_value.json.return_value = {'choices':[{'message':{'content':'Fallback'}}]}
        result = self.post('interpret', transcript='hello')
        self.assertEqual(result.data.get('response'), 'Fallback')
        self.assertEqual(post.call_args.kwargs['json']['model'], 'openrouter/free')

    def test_preferences(self):
        url = '/api/v1/agent/preferences/'
        self.assertEqual(self.client.put(url, {'values': self.fields}, format='json').status_code, 400)
        fields = {'interviewType': 'ai_ml', 'questionCount': 5}
        self.assertEqual(self.client.put(url, {'values': fields}, format='json').status_code, 200)
        self.assertEqual(self.client.get(url).data, fields)
        self.client.delete(url)
        self.assertEqual(self.client.get(url).data, {})

    def test_personal_operations(self):
        url = '/api/v1/assistant/habits/'
        habit = self.client.post(url, {'title':'Stretch'}, format='json').data['habit']
        self.client.post(url+str(habit['id'])+'/checkin/', {'completed':True}, format='json')
        self.assertTrue(self.client.get(url).data['habits'][0]['completed_today'])
