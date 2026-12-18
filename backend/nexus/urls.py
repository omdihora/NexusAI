from django.contrib import admin
from django.http import JsonResponse
from django.urls import path
from drf_spectacular.views import SpectacularAPIView, SpectacularSwaggerView

from apps.agents import views as av
from apps.analytics import admin_views as admv
from apps.analytics import views as anv
from apps.knowledge_base import views as kbv
from apps.notifications import views as nv
from apps.prompts import views as pv
from core import views as v

def health_check(_request):
    return JsonResponse({'status': 'ok', 'service': 'nexus-ai-backend'})


urlpatterns = [
    path('', health_check, name='root-health'),
    path('health/', health_check, name='health-check'),
    path('admin/', admin.site.urls),
    path('api/schema/', SpectacularAPIView.as_view(), name='schema'),
    path('api/docs/', SpectacularSwaggerView.as_view(url_name='schema'), name='swagger-ui'),
    # Auth & Account (v1 + /api/auth/ aliases)
    path('api/auth/me/', v.me_view),
    path('api/auth/reauth/', v.reauth_view),
    path('api/auth/logout/', v.signout),
    path('api/auth/passkey/register/options/', v.passkey_enroll),
    path('api/auth/passkey/register/verify/', v.passkey_save),
    path('api/auth/passkey/login/options/', v.passkey_options),
    path('api/auth/passkey/login/verify/', v.passkey_login),
    path('api/auth/passkey/devices/', v.passkey_list),
    path('api/auth/passkey/devices/<int:pk>/', v.passkey_device_detail),
    path('api/auth/face/challenge/', v.face_challenge),
    path('api/auth/face/detect/', v.face_detect),
    path('api/auth/face/enroll/', v.face_enroll),
    path('api/auth/face/status/', v.face_status),
    path('api/auth/face/photo/', v.face_photo_self),
    path('api/auth/face/login/', v.face_login),
    path('api/v1/auth/bootstrap/', v.bootstrap),
    path('api/v1/auth/me/', v.me_view),
    path('api/v1/auth/reauth/', v.reauth_view),
    path('api/v1/auth/register/', v.register),
    path('api/v1/auth/resend-otp/', v.resend_otp),
    path('api/v1/auth/verify/', v.verify),
    path('api/v1/auth/login/', v.signin),
    path('api/v1/auth/login-otp/request/', v.login_otp_request),
    path('api/v1/auth/login-otp/verify/', v.verify),
    path('api/v1/auth/google/', v.google_auth),
    path('api/auth/google/', v.google_auth),
    path('api/v1/webhooks/resend/', v.resend_webhook),
    path('api/v1/auth/password-reset/request/', v.password_reset_request),
    path('api/v1/auth/password-reset/confirm/', v.password_reset_confirm),
    path('api/v1/auth/logout/', v.signout),
    path('api/v1/auth/profile/', v.profile_view),
    path('api/v1/auth/change-password/', v.change_password),
    path('api/v1/auth/sessions/', v.sessions_list),
    path('api/v1/auth/sessions/<int:session_id>/revoke/', v.session_revoke_self),
    path('api/v1/auth/sessions/logout-others/', v.logout_other_sessions),
    path('api/v1/auth/devices/', v.devices_list_self),
    path('api/v1/auth/devices/<int:device_pk>/', v.device_remove_self),
    path('api/v1/auth/heartbeat/', v.heartbeat_view),
    path('api/v1/auth/location/', v.login_location_view),
    path('api/v1/auth/delete-account/', v.delete_account),
    # Passkeys (v1)
    path('api/v1/auth/passkey/list/', v.passkey_list),
    path('api/v1/auth/passkey/<int:pk>/', v.passkey_device_detail),
    path('api/v1/auth/passkey/enroll/', v.passkey_enroll),
    path('api/v1/auth/passkey/save/', v.passkey_save),
    path('api/v1/auth/passkey/options/', v.passkey_options),
    path('api/v1/auth/passkey/login/', v.passkey_login),
    # Models, Routing & Multilingual
    path('api/v1/models/', v.models_view),
    path('api/v1/models/route/', v.route_model),
    path('api/v1/news/live/', v.live_news_feed),
    path('api/v1/images/search/', v.image_search_view),
    path('api/v1/images/proxy/', v.image_proxy_view),
    path('api/v1/languages/', v.languages_catalog_view),
    path('api/v1/translate/', v.translate_text_view),
    # Conversations & Chat
    path('api/v1/conversations/', v.conversations),
    path('api/v1/conversations/export/', v.export_conversations),
    path('api/v1/conversations/<int:pk>/', v.chat),
    path('api/v1/conversations/<int:pk>/stream/', v.chat_stream),
    path('api/v1/conversations/<int:pk>/messages/<int:msg_id>/', v.message_action),
    path('api/v1/conversations/<int:pk>/attachments/', v.conversation_attachments),
    path('api/v1/conversations/<int:pk>/attachments/<int:att_id>/', v.conversation_attachment_detail),
    path('api/v1/attachments/<int:att_id>/preview/', v.attachment_preview),
    # Agents
    path('api/v1/agents/', av.agents_list_create),
    path('api/v1/agents/<int:pk>/', av.custom_agent_detail),
    path('api/v1/agents/executions/', av.agent_executions),
    path('api/v1/agents/executions/<int:pk>/confirm/', av.agent_execution_confirm),
    # Knowledge Base / RAG
    path('api/v1/knowledge/documents/', kbv.documents_list_upload),
    path('api/v1/knowledge/documents/<int:pk>/', kbv.document_detail),
    path('api/v1/knowledge/query/', kbv.rag_query),
    # Prompts, Saved Responses, Arena, Research
    path('api/v1/prompts/', pv.prompts_list_create),
    path('api/v1/prompts/<int:pk>/', pv.prompt_detail),
    path('api/v1/prompts/<int:pk>/favorite/', pv.prompt_favorite_toggle),
    path('api/v1/saved-responses/', pv.saved_responses_list_create),
    path('api/v1/saved-responses/<int:pk>/', pv.saved_response_detail),
    path('api/v1/arena/', pv.arena_list_run),
    path('api/v1/arena/<int:pk>/', pv.arena_detail),
    path('api/v1/research/', pv.research_run),
    # Notifications & Analytics
    path('api/v1/notifications/', nv.notifications_list),
    path('api/v1/notifications/read/', nv.notifications_mark_read),
    path('api/v1/analytics/me/', anv.my_usage),
    path('api/v1/analytics/track/', anv.track_client_event),
    path('api/v1/analytics/track/batch/', anv.track_client_events_batch),
    path('api/v1/privacy/activity/', anv.clear_my_activity),
    path('api/v1/analytics/admin/', anv.admin_stats),
    # Dedicated RBAC Admin Portal APIs (strictly server-verified)
    path('api/v1/admin/auth/status/', admv.admin_auth_status),
    path('api/v1/admin/auth/login/', admv.admin_auth_login),
    path('api/v1/admin/auth/logout/', admv.admin_auth_logout),
    path('api/v1/admin/auth/2fa/setup/', admv.admin_2fa_setup),
    path('api/v1/admin/auth/2fa/enable/', admv.admin_2fa_enable),
    path('api/v1/admin/auth/2fa/disable/', admv.admin_2fa_disable),
    path('api/v1/admin/overview/', admv.admin_overview),
    path('api/v1/admin/users/', admv.admin_users_list),
    path('api/v1/admin/users/<int:user_id>/', admv.admin_user_detail),
    path('api/v1/admin/users/<int:user_id>/face-photo/', admv.admin_user_face_photo),
    path('api/v1/admin/users/<int:user_id>/shared-chats/<int:conv_id>/', admv.admin_user_shared_conversation),
    path('api/v1/admin/activity/', admv.admin_activity_feed),
    path('api/v1/admin/security/', admv.admin_security_logs),
    path('api/v1/admin/ai-analytics/', admv.admin_ai_analytics),
    path('api/v1/admin/api-health/', admv.admin_api_health),
    path('api/v1/admin/api-health/test/', admv.admin_api_health_test),
    path('api/v1/admin/files-analytics/', admv.admin_files_analytics),
    path('api/v1/admin/sessions/', admv.admin_sessions_list),
    path('api/v1/admin/sessions/<int:meta_id>/revoke/', admv.admin_session_revoke),
    path('api/v1/admin/devices-activity/', admv.admin_devices_activity),
    path('api/v1/admin/device-sessions/<int:session_id>/revoke/', admv.admin_user_session_revoke),
    path('api/v1/admin/users/<int:user_id>/force-logout/', admv.admin_user_force_logout),
    path('api/v1/admin/login-locations/', admv.admin_login_locations),
    path('api/v1/admin/audit-trail/', admv.admin_audit_trail),
    path('api/v1/admin/audit-trail/verify/', admv.admin_audit_verify),
    path('api/v1/admin/settings/', admv.admin_settings_view),
    path('api/v1/admin/retention/purge/', admv.admin_retention_purge),
    path('api/v1/admin/export/', admv.admin_export_report),
]
