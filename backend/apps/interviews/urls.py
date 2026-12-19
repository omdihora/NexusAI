from django.urls import path
from . import views as iv

urlpatterns = [
    path('categories/', iv.interview_categories),
    path('create/', iv.create_interview),
    path('parse-resume/', iv.parse_resume_upload),
    path('history/', iv.interview_history),
    path('progress/', iv.interview_progress),
    path('<uuid:session_id>/', iv.interview_detail),
    path('<uuid:session_id>/start/', iv.start_interview),
    path('<uuid:session_id>/next-question/', iv.next_question),
    path('<uuid:session_id>/submit-answer/', iv.submit_answer),
    path('<uuid:session_id>/skip-question/', iv.skip_question),
    path('<uuid:session_id>/pause/', iv.pause_interview),
    path('<uuid:session_id>/resume/', iv.resume_interview),
    path('<uuid:session_id>/metrics/', iv.sync_metrics),
    path('<uuid:session_id>/coaching-events/', iv.log_coaching_events),
    path('<uuid:session_id>/complete/', iv.complete_interview),
    path('<uuid:session_id>/report/', iv.interview_report),
    path('<uuid:session_id>/recording/', iv.delete_interview_recording),
    # Strict Interview Security & Three-Strike Proctoring
    path('<uuid:session_id>/security/initialize/', iv.security_initialize),
    path('<uuid:session_id>/security/incident/', iv.security_incident),
    path('<uuid:session_id>/security/acknowledge/', iv.security_acknowledge),
    path('<uuid:session_id>/security/status/', iv.security_status),
    path('<uuid:session_id>/security/report/', iv.security_report),
    # Nexus Live Conversation
    path('live/sessions/', iv.live_sessions_view),
    path('live/sessions/<uuid:session_id>/', iv.live_session_detail),
    path('live/sessions/<uuid:session_id>/stream/', iv.live_session_stream),
]
