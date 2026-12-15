import datetime
import json
import os
import secrets
from django.conf import settings
from django.contrib.auth import authenticate, login, logout
from django.contrib.auth.models import User
from django.contrib.auth.password_validation import validate_password
from django.contrib.sessions.models import Session
from django.core.exceptions import ValidationError
from django.core.mail import send_mail
from django.core.serializers.json import DjangoJSONEncoder
from django.core.validators import validate_email
from django.db import transaction
from django.db.models import Q
from django.http import StreamingHttpResponse
from django.middleware.csrf import get_token
from django.utils import timezone
from django.utils.crypto import constant_time_compare, salted_hmac
from django.views.decorators.csrf import csrf_protect
from drf_spectacular.utils import OpenApiTypes, extend_schema
from rest_framework.decorators import api_view, permission_classes, throttle_classes
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import SimpleRateThrottle
from webauthn import (
    generate_authentication_options,
    generate_registration_options,
    options_to_json,
    verify_authentication_response,
    verify_registration_response,
)
from webauthn.helpers import base64url_to_bytes, bytes_to_base64url
from webauthn.helpers.structs import (
    AuthenticatorAttachment,
    AuthenticatorSelectionCriteria,
    PublicKeyCredentialDescriptor,
    ResidentKeyRequirement,
    UserVerificationRequirement,
)

from apps.accounts.models import AuditLog, FaceTemplate, PasskeyCredential, PasswordResetToken, UserProfile, UserSessionMeta
from apps.notifications.models import Notification
from services.ai_providers.providers import catalog, reply, stream_reply
from services.face_engine.face import (
    compare_face_with_embedding,
    decode_image,
    decrypt_embedding,
    detect_single_face,
    encrypt_embedding,
    extract_embedding,
)
from services.model_router.router import select_best_model, select_candidate_models
from .models import Conversation, Message, Verification


class AuthRateThrottle(SimpleRateThrottle):
    scope = 'auth'

    def get_cache_key(self, request, view):
        if request.user and request.user.is_authenticated:
            ident = request.user.pk
        else:
            ident = self.get_ident(request)
        return self.cache_format % {'scope': self.scope, 'ident': ident}


def error(msg, status=400):
    return Response({'error': msg}, status=status)


def _client_ip(r):
    xff = r.META.get('HTTP_X_FORWARDED_FOR', '')
    return xff.split(',')[0].strip() if xff else r.META.get('REMOTE_ADDR', '')


def _audit(r, action, target='', metadata=None, user=None):
    try:
        u = user or (r.user if r.user.is_authenticated else None)
        AuditLog.objects.create(
            user=u,
            action=action,
            target=str(target)[:120],
            metadata=metadata or {},
            ip_address=_client_ip(r)[:64],
        )
    except Exception:
        pass


def _ensure_profile(u: User) -> UserProfile:
    prof, _ = UserProfile.objects.get_or_create(user=u)
    if not prof.webauthn_user_handle:
        prof.webauthn_user_handle = secrets.token_bytes(32)
        prof.save(update_fields=['webauthn_user_handle'])
    return prof


def _has_recent_auth(r) -> bool:
    if not r.user.is_authenticated:
        return False
    ts = float(r.session.get('recent_auth_at', 0) or 0)
    return (timezone.now().timestamp() - ts) <= 600


def _mark_recent_auth(r):
    r.session['recent_auth_at'] = timezone.now().timestamp()


def _require_recent_auth(r) -> bool:
    if _has_recent_auth(r):
        return True
    pw = r.data.get('password') if isinstance(r.data, dict) else None
    if pw and r.user.has_usable_password() and r.user.check_password(str(pw)):
        _mark_recent_auth(r)
        return True
    return False


def _track_session(r, u: User):
    if not r.session.session_key:
        r.session.save()
    sk = r.session.session_key
    if sk:
        UserSessionMeta.objects.update_or_create(
            session_key=sk,
            defaults={
                'user': u,
                'user_agent': str(r.META.get('HTTP_USER_AGENT', ''))[:255],
                'ip_address': _client_ip(r)[:64],
            },
        )


def profile_dict(u: User) -> dict:
    p = _ensure_profile(u)
    return {
        'id': u.id,
        'email': u.email,
        'name': u.first_name,
        'is_staff': u.is_staff,
        'auth_provider': p.auth_provider,
        'passkey_count': u.passkeys.filter(is_active=True).count(),
        'face_enrolled': FaceTemplate.objects.filter(user=u, is_active=True, consent_given=True).exists(),
        'preferences': {
            'avatar_url': p.avatar_url,
            'language': p.language,
            'timezone': p.timezone,
            'theme': p.theme,
            'font_size': p.font_size,
            'reduced_motion': p.reduced_motion,
            'default_provider': p.default_provider,
            'default_model': p.default_model,
            'default_agent': p.default_agent,
            'response_length': p.response_length,
            'creativity': p.creativity,
            'custom_instructions': p.custom_instructions,
        },
    }


def digest(purpose: str, uid: int, code: str) -> str:
    return salted_hmac(purpose, f'{uid}:{code}').hexdigest()


def rp_id() -> str:
    return os.getenv('WEBAUTHN_RP_ID', getattr(settings, 'WEBAUTHN_RP_ID', 'localhost'))


def rp_origin() -> str:
    return os.getenv('WEBAUTHN_ORIGIN', getattr(settings, 'WEBAUTHN_ORIGIN', settings.FRONTEND_URL))


@extend_schema(responses=OpenApiTypes.OBJECT)
@api_view(['GET'])
@permission_classes([AllowAny])
def bootstrap(r):
    return Response({
        'csrf': get_token(r),
        'authenticated': r.user.is_authenticated,
        'recent_auth': _has_recent_auth(r),
        'user': profile_dict(r.user) if r.user.is_authenticated else None,
    })


@extend_schema(responses=OpenApiTypes.OBJECT)
@api_view(['GET'])
@permission_classes([AllowAny])
def me_view(r):
    return Response({
        'authenticated': r.user.is_authenticated,
        'recent_auth': _has_recent_auth(r),
        'user': profile_dict(r.user) if r.user.is_authenticated else None,
        'csrf': get_token(r),
    })


@extend_schema(request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@api_view(['POST'])
def reauth_view(r):
    pw = str(r.data.get('password', ''))
    if not r.user.has_usable_password() or not r.user.check_password(pw):
        return error('Incorrect password.', 403)
    _mark_recent_auth(r)
    return Response({'recent_auth': True, 'message': 'Identity re-authenticated.'})


@extend_schema(request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@csrf_protect
@api_view(['POST'])
@permission_classes([AllowAny])
@throttle_classes([AuthRateThrottle])
def register(r):
    email = str(r.data.get('email', '')).strip().lower()
    password = str(r.data.get('password', ''))
    confirm_password = r.data.get('confirm_password')
    name = str(r.data.get('name', '')).strip()[:150]
    accept_terms = r.data.get('accept_terms', True)

    if confirm_password is not None and password != str(confirm_password):
        return error('Passwords do not match.')
    if not accept_terms:
        return error('You must accept the Terms of Service and Privacy Policy.')
    try:
        validate_email(email)
        validate_password(password)
    except ValidationError as e:
        return error(' '.join(e.messages))
    if len(email) > 150 or not name:
        return error('Enter a name and email of at most 150 characters.')

    existing = User.objects.filter(username=email).first()
    if existing:
        return error('Account already exists. Please sign in.')

    with transaction.atomic():
        u = User.objects.create_user(
            username=email,
            email=email,
            password=password,
            first_name=name,
            is_active=True,
        )
        UserProfile.objects.create(
            user=u,
            auth_provider='email',
            webauthn_user_handle=secrets.token_bytes(32),
            terms_accepted_at=timezone.now(),
        )
        Notification.objects.create(
            user=u,
            title='Welcome to Nexus AI',
            message='Your account is active. You can register Face / Biometric Passkey login in Settings -> Security.',
            kind='success',
        )
        _audit(r, 'auth.register', target=email, user=u)

    login(r, u, backend='django.contrib.auth.backends.ModelBackend')
    _mark_recent_auth(r)
    _track_session(r, u)
    return Response(
        {
            'message': 'Account created and signed in.',
            'user': profile_dict(u),
            'csrf': get_token(r),
        },
        status=201,
    )


@extend_schema(request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@csrf_protect
@api_view(['POST'])
@permission_classes([AllowAny])
def resend_otp(r):
    email = str(r.data.get('email', '')).strip().lower()
    if not email:
        return error('Enter your email address.')
    with transaction.atomic():
        u = User.objects.filter(username=email, is_active=False).first()
        if not u:
            return Response({'message': 'If an unverified account exists, a new code has been sent.', 'cooldown_seconds': 60})
        v = Verification.objects.select_for_update().filter(user=u).first()
        now = timezone.now()
        if v and (now - v.last_sent_at).total_seconds() < 60:
            remaining = int(60 - (now - v.last_sent_at).total_seconds())
            return error(f'Please wait {max(1, remaining)} seconds before requesting another code.', 429)
        otp = f'{secrets.randbelow(1000000):06d}'
        if v:
            v.digest = digest('nexus-otp', u.pk, otp)
            v.expires = now + datetime.timedelta(minutes=5)
            v.attempts = 0
            v.last_sent_at = now
            v.save(update_fields=['digest', 'expires', 'attempts', 'last_sent_at'])
        else:
            Verification.objects.create(
                user=u,
                digest=digest('nexus-otp', u.pk, otp),
                expires=now + datetime.timedelta(minutes=5),
                last_sent_at=now,
            )
        try:
            send_mail(
                'Nexus AI verification code',
                f'Your new Nexus AI verification code is {otp}. It expires in 5 minutes.',
                None,
                [email],
            )
        except Exception:
            return error('Email delivery failed. Check SMTP configuration.', 503)
    return Response({'message': 'New verification code sent.', 'cooldown_seconds': 60})


@extend_schema(request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@csrf_protect
@api_view(['POST'])
@permission_classes([AllowAny])
@throttle_classes([AuthRateThrottle])
def verify(r):
    email = str(r.data.get('email', '')).lower().strip()
    otp = str(r.data.get('otp', '')).strip()
    with transaction.atomic():
        v = Verification.objects.select_for_update().filter(user__username=email).first()
        if not v or v.expires < timezone.now() or v.attempts >= 5:
            return error('Invalid or expired code.')
        v.attempts += 1
        v.save(update_fields=['attempts'])
        if not constant_time_compare(v.digest, digest('nexus-otp', v.user.pk, otp)):
            return error('Invalid or expired code.')
        u = v.user
        u.is_active = True
        u.save(update_fields=['is_active'])
        v.delete()
        Notification.objects.create(
            user=u,
            title='Welcome to Nexus AI',
            message='Your email is verified. Explore Chat, Agents, Model Arena, and Knowledge Base.',
            kind='success',
        )
        _audit(r, 'auth.verify', target=email, user=u)
    return Response({'message': 'Email verified. Please sign in.'})


@extend_schema(request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@csrf_protect
@api_view(['POST'])
@permission_classes([AllowAny])
@throttle_classes([AuthRateThrottle])
def signin(r):
    email = str(r.data.get('email', '')).strip().lower()
    password = r.data.get('password', '')
    remember_me = bool(r.data.get('remember_me', True))
    u = authenticate(r, username=email, password=password)
    if not u:
        return error('Invalid email or password.', 401)
    login(r, u)
    _mark_recent_auth(r)
    if not remember_me:
        r.session.set_expiry(0)
    else:
        r.session.set_expiry(settings.SESSION_COOKIE_AGE)
    _track_session(r, u)
    _audit(r, 'auth.login', target=email, user=u)
    return Response({'user': profile_dict(u), 'csrf': get_token(r)})


@extend_schema(request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@csrf_protect
@api_view(['POST'])
@permission_classes([AllowAny])
def password_reset_request(r):
    email = str(r.data.get('email', '')).strip().lower()
    u = User.objects.filter(username=email, is_active=True).first()
    if u:
        code = f'{secrets.randbelow(1000000):06d}'
        PasswordResetToken.objects.create(
            user=u,
            digest=digest('nexus-reset', u.pk, code),
            expires=timezone.now() + datetime.timedelta(minutes=10),
        )
        try:
            send_mail(
                'Nexus AI password reset',
                f'Your password reset code is {code}. It expires in 10 minutes.',
                None,
                [email],
            )
            _audit(r, 'auth.password_reset_request', target=email, user=u)
        except Exception:
            return error('Could not send password reset email.', 503)
    return Response({'message': 'If that verified email exists, a reset code was sent (check console in dev mode).'})


@extend_schema(request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@csrf_protect
@api_view(['POST'])
@permission_classes([AllowAny])
def password_reset_confirm(r):
    email = str(r.data.get('email', '')).strip().lower()
    code = str(r.data.get('code', '')).strip()
    new_password = str(r.data.get('new_password', ''))
    try:
        validate_password(new_password)
    except ValidationError as e:
        return error(' '.join(e.messages))

    with transaction.atomic():
        tok = (
            PasswordResetToken.objects.select_for_update()
            .filter(user__username=email, used=False)
            .order_by('-created_at')
            .first()
        )
        if not tok or tok.expires < timezone.now() or tok.attempts >= 5:
            return error('Invalid or expired reset code.')
        tok.attempts += 1
        tok.save(update_fields=['attempts'])
        if not constant_time_compare(tok.digest, digest('nexus-reset', tok.user.pk, code)):
            return error('Invalid or expired reset code.')
        tok.used = True
        tok.save(update_fields=['used'])
        u = tok.user
        u.set_password(new_password)
        u.save(update_fields=['password'])
        _audit(r, 'auth.password_reset_confirm', target=email, user=u)
    return Response({'message': 'Password updated. Sign in with your new password.'})


@extend_schema(request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@api_view(['POST'])
@permission_classes([IsAuthenticated])
def signout(r):
    sk = r.session.session_key
    if sk:
        UserSessionMeta.objects.filter(session_key=sk).delete()
    _audit(r, 'auth.logout')
    logout(r)
    return Response({'success': True, 'message': 'Logged out successfully', 'csrf': get_token(r)})


@extend_schema(methods=['GET'], responses=OpenApiTypes.OBJECT)
@extend_schema(methods=['PATCH'], request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@api_view(['GET', 'PATCH'])
def profile_view(r):
    p = _ensure_profile(r.user)
    if r.method == 'GET':
        return Response(profile_dict(r.user))
    name = r.data.get('name')
    if name is not None:
        clean_name = str(name).strip()[:150]
        if clean_name:
            r.user.first_name = clean_name
            r.user.save(update_fields=['first_name'])
    prefs = r.data.get('preferences') if isinstance(r.data.get('preferences'), dict) else r.data
    updatable = [
        'avatar_url', 'language', 'timezone', 'theme', 'font_size',
        'reduced_motion', 'default_provider', 'default_model', 'default_agent',
        'response_length', 'creativity', 'custom_instructions',
    ]
    for field in updatable:
        if field in prefs:
            val = prefs[field]
            if field == 'creativity':
                try:
                    val = max(0.0, min(1.5, float(val)))
                except (TypeError, ValueError):
                    continue
            elif field == 'reduced_motion':
                val = bool(val)
            else:
                val = str(val)[:500 if field in ('avatar_url', 'custom_instructions') else 120]
            setattr(p, field, val)
    p.save()
    _audit(r, 'account.profile_update')
    return Response(profile_dict(r.user))


@extend_schema(request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@api_view(['POST'])
def change_password(r):
    current_pw = str(r.data.get('current_password', ''))
    new_pw = str(r.data.get('new_password', ''))
    if not r.user.check_password(current_pw):
        return error('Current password is incorrect.', 403)
    try:
        validate_password(new_pw, user=r.user)
    except ValidationError as e:
        return error(' '.join(e.messages))
    r.user.set_password(new_pw)
    r.user.save(update_fields=['password'])
    login(r, r.user, backend='django.contrib.auth.backends.ModelBackend')
    _audit(r, 'account.password_change')
    return Response({'message': 'Password updated successfully.', 'csrf': get_token(r)})


@extend_schema(responses=OpenApiTypes.OBJECT)
@api_view(['GET'])
def sessions_list(r):
    current_sk = r.session.session_key
    metas = UserSessionMeta.objects.filter(user=r.user).order_by('-last_seen_at')
    valid = []
    active_keys = set(Session.objects.filter(session_key__in=[m.session_key for m in metas], expire_date__gt=timezone.now()).values_list('session_key', flat=True))
    for m in metas:
        if m.session_key in active_keys:
            valid.append({
                'id': m.id,
                'is_current': m.session_key == current_sk,
                'user_agent': m.user_agent,
                'ip_address': m.ip_address,
                'created_at': m.created_at,
                'last_seen_at': m.last_seen_at,
            })
        else:
            m.delete()
    return Response(valid)


@extend_schema(request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@api_view(['POST'])
def logout_other_sessions(r):
    current_sk = r.session.session_key
    others = list(UserSessionMeta.objects.filter(user=r.user).exclude(session_key=current_sk))
    keys = [o.session_key for o in others]
    Session.objects.filter(session_key__in=keys).delete()
    UserSessionMeta.objects.filter(user=r.user).exclude(session_key=current_sk).delete()
    _audit(r, 'account.logout_other_sessions', metadata={'revoked': len(keys)})
    return Response({'revoked_count': len(keys), 'message': 'Other active sessions signed out.'})


@extend_schema(request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@api_view(['POST'])
def delete_account(r):
    password = str(r.data.get('password', ''))
    if r.user.has_usable_password() and not r.user.check_password(password):
        return error('Confirm your password to delete your account.', 403)
    email = r.user.email
    logout(r)
    User.objects.filter(email=email).delete()
    return Response({'message': 'Account and all associated data deleted.'})


@extend_schema(responses=OpenApiTypes.OBJECT)
@api_view(['GET'])
def models_view(r):
    return Response(catalog())


@extend_schema(request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@api_view(['POST'])
def route_model(r):
    prompt = str(r.data.get('prompt', '')).strip()
    has_docs = bool(r.data.get('has_documents', False))
    try:
        return Response(select_best_model(prompt, has_documents=has_docs))
    except ValueError as e:
        return error(str(e), 503)


def _serialize_conv(c: Conversation) -> dict:
    return {
        'id': c.id,
        'uuid': str(c.uuid),
        'title': c.title,
        'is_pinned': c.is_pinned,
        'is_archived': c.is_archived,
        'agent_slug': c.agent_slug,
        'provider': c.provider,
        'model_id': c.model_id,
        'created': c.created,
        'updated_at': c.updated_at,
    }


@extend_schema(methods=['GET'], operation_id='conversations_list', responses=OpenApiTypes.OBJECT)
@extend_schema(methods=['POST'], operation_id='conversations_create', request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@extend_schema(methods=['DELETE'], operation_id='conversations_clear', responses=OpenApiTypes.OBJECT)
@api_view(['GET', 'POST', 'DELETE'])
def conversations(r):
    if r.method == 'DELETE':
        Conversation.objects.filter(user=r.user).delete()
        _audit(r, 'conversations.clear_all')
        return Response(status=204)
    if r.method == 'POST':
        c = Conversation.objects.create(
            user=r.user,
            title=str(r.data.get('title', 'New conversation'))[:120] or 'New conversation',
            provider=str(r.data.get('provider', 'auto'))[:32],
            model_id=str(r.data.get('model_id', ''))[:120],
            agent_slug=str(r.data.get('agent_slug', ''))[:64],
        )
        return Response(_serialize_conv(c), status=201)

    qs = Conversation.objects.filter(user=r.user)
    q = str(r.query_params.get('q', '')).strip()
    archived = r.query_params.get('archived', 'false').lower() == 'true'
    qs = qs.filter(is_archived=archived)
    if q:
        qs = qs.filter(Q(title__icontains=q) | Q(messages__content__icontains=q)).distinct()
    qs = qs.order_by('-is_pinned', '-updated_at', '-id')
    return Response([_serialize_conv(c) for c in qs])


def _serialize_msg(m: Message) -> dict:
    return {
        'id': m.id,
        'role': m.role,
        'content': m.content,
        'model': m.model,
        'feedback': m.feedback,
        'duration_ms': m.duration_ms,
        'token_count': m.token_count,
        'citations': m.citations,
        'routing_info': m.routing_info,
        'created': m.created.isoformat() if m.created else None,
    }


def _resolve_provider_and_messages(r, c: Conversation, text: str, provider: str, model_id: str, extra_system: str = ''):
    candidates = []
    chosen_provider = provider or c.provider or 'auto'
    chosen_model = model_id or c.model_id or ''
    if chosen_provider == 'auto':
        candidates = select_candidate_models(text)
        routing_info = candidates[0]
        chosen_provider = routing_info['provider']
        chosen_model = routing_info['model_id']
    else:
        routing_info = {}
        candidates = [{'provider': chosen_provider, 'model_id': chosen_model}]

    prof = _ensure_profile(r.user)
    sys_parts = []
    if prof.custom_instructions:
        sys_parts.append(f'User custom instructions: {prof.custom_instructions}')
    if prof.response_length == 'concise':
        sys_parts.append('Keep responses concise and direct.')
    elif prof.response_length == 'detailed':
        sys_parts.append('Provide thorough, well-structured explanations.')
    if extra_system:
        sys_parts.append(extra_system)

    history = list(c.messages.order_by('-id').values('role', 'content')[:16])[::-1]
    msgs = []
    if sys_parts:
        msgs.append({'role': 'system', 'content': '\n'.join(sys_parts)})
    msgs.extend(history)
    msgs.append({'role': 'user', 'content': text})
    return chosen_provider, chosen_model, prof.creativity, msgs, routing_info, candidates


def _reply_with_candidates(candidates, msgs, temp, user, endpoint, chosen_provider, routing_info):
    last_err = None
    for cand in candidates:
        try:
            res = reply(cand['provider'], msgs, model_id=cand['model_id'] or None, temperature=temp, user=user, endpoint=endpoint)
            active_routing = cand if cand.get('reason') else routing_info
            return res, cand['provider'], active_routing
        except Exception as exc:
            last_err = exc
    raise last_err or ValueError('AI provider request failed.')


@extend_schema(methods=['GET'], operation_id='conversation_messages_list', responses=OpenApiTypes.OBJECT)
@extend_schema(methods=['PATCH'], operation_id='conversation_update', request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@extend_schema(methods=['DELETE'], operation_id='conversation_delete', responses=OpenApiTypes.OBJECT)
@extend_schema(methods=['POST'], operation_id='conversation_chat', request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@api_view(['GET', 'PATCH', 'DELETE', 'POST'])
def chat(r, pk):
    c = Conversation.objects.filter(pk=pk, user=r.user).first()
    if not c:
        return error('Not found', 404)
    if r.method == 'DELETE':
        c.delete()
        return Response(status=204)
    if r.method == 'PATCH':
        if 'title' in r.data:
            c.title = str(r.data['title']).strip()[:120] or c.title
        if 'is_pinned' in r.data:
            c.is_pinned = bool(r.data['is_pinned'])
        if 'is_archived' in r.data:
            c.is_archived = bool(r.data['is_archived'])
        c.save()
        return Response(_serialize_conv(c))
    if r.method == 'GET':
        return Response([_serialize_msg(m) for m in c.messages.order_by('id')])

    text = str(r.data.get('message', '')).strip()
    provider = str(r.data.get('provider', 'auto')).strip()
    model_id = str(r.data.get('model_id', '')).strip()
    if not text or len(text) > 12000:
        return error('Enter a message up to 12,000 characters.')

    try:
        chosen_provider, chosen_model, temp, msgs, routing_info, candidates = _resolve_provider_and_messages(r, c, text, provider, model_id)
        res, chosen_provider, routing_info = _reply_with_candidates(candidates, msgs, temp, r.user, 'chat', chosen_provider, routing_info)
    except Exception as e:
        return error(str(e) if isinstance(e, ValueError) else 'AI provider request failed.', 503)

    with transaction.atomic():
        user_msg = Message.objects.create(conversation=c, role='user', content=text)
        asst_msg = Message.objects.create(
            conversation=c,
            role='assistant',
            content=res['content'],
            model=f"{res['provider']} · {res['model']}",
            duration_ms=res['duration_ms'],
            token_count=res['token_count'],
            routing_info=routing_info,
        )
        if c.title == 'New conversation':
            c.title = text[:60]
        c.provider = chosen_provider
        c.model_id = res['model']
        c.save()

    return Response({
        'user_message': _serialize_msg(user_msg),
        'assistant_message': _serialize_msg(asst_msg),
        'role': 'assistant',
        'content': asst_msg.content,
        'model': asst_msg.model,
        'routing_info': routing_info,
    })


@extend_schema(request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@api_view(['POST'])
def chat_stream(r, pk):
    c = Conversation.objects.filter(pk=pk, user=r.user).first()
    if not c:
        return error('Not found', 404)
    text = str(r.data.get('message', '')).strip()
    provider = str(r.data.get('provider', 'auto')).strip()
    model_id = str(r.data.get('model_id', '')).strip()
    if not text or len(text) > 12000:
        return error('Enter a message up to 12,000 characters.')

    try:
        chosen_provider, chosen_model, temp, msgs, routing_info, candidates = _resolve_provider_and_messages(r, c, text, provider, model_id)
    except ValueError as e:
        return error(str(e), 503)

    def event_stream():
        full_chunks = []
        active_provider = chosen_provider
        active_model = chosen_model
        active_routing = routing_info
        last_exc = None
        try:
            for cand in candidates:
                cand_chunks = []
                cand_provider = cand['provider']
                cand_model = cand['model_id']
                cand_routing = cand if cand.get('reason') else active_routing
                try:
                    sent_meta = False
                    for chunk in stream_reply(cand_provider, msgs, model_id=cand_model or None, temperature=temp, user=r.user):
                        if not sent_meta:
                            sent_meta = True
                            active_provider = cand_provider
                            active_model = cand_model
                            active_routing = cand_routing
                            yield f"data: {json.dumps({'type': 'meta', 'provider': active_provider, 'model': active_model, 'routing_info': active_routing})}\n\n"
                        cand_chunks.append(chunk)
                        yield f"data: {json.dumps({'type': 'delta', 'delta': chunk})}\n\n"
                    if ''.join(cand_chunks).strip():
                        full_chunks = cand_chunks
                        break
                    last_exc = ValueError('AI provider returned an empty response.')
                except Exception as exc:
                    last_exc = exc
                    if cand_chunks:
                        full_chunks = cand_chunks
                        break
                    continue

            final_text = ''.join(full_chunks)
            if not final_text.strip():
                raise last_exc or ValueError('AI provider returned an empty response. Please retry.')
            with transaction.atomic():
                u_msg = Message.objects.create(conversation=c, role='user', content=text)
                a_msg = Message.objects.create(
                    conversation=c,
                    role='assistant',
                    content=final_text,
                    model=f'{active_provider} · {active_model}',
                    routing_info=active_routing,
                )
                if c.title == 'New conversation':
                    c.title = text[:60]
                c.provider = active_provider
                c.model_id = active_model
                c.save()
            yield f"data: {json.dumps({'type': 'done', 'user_message': _serialize_msg(u_msg), 'assistant_message': _serialize_msg(a_msg)}, cls=DjangoJSONEncoder)}\n\n"
        except Exception as exc:
            yield f"data: {json.dumps({'type': 'error', 'error': str(exc)}, cls=DjangoJSONEncoder)}\n\n"

    resp = StreamingHttpResponse(event_stream(), content_type='text/event-stream')
    resp['Cache-Control'] = 'no-cache'
    resp['X-Accel-Buffering'] = 'no'
    return resp


@extend_schema(methods=['PATCH'], request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@extend_schema(methods=['POST'], request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@api_view(['POST', 'PATCH'])
def message_action(r, pk, msg_id):
    c = Conversation.objects.filter(pk=pk, user=r.user).first()
    if not c:
        return error('Not found', 404)
    msg = Message.objects.filter(pk=msg_id, conversation=c).first()
    if not msg:
        return error('Message not found', 404)

    if r.method == 'PATCH':
        if 'feedback' in r.data:
            fb = int(r.data['feedback'])
            msg.feedback = fb if fb in (-1, 0, 1) else 0
            msg.save(update_fields=['feedback', 'updated_at'])
            return Response(_serialize_msg(msg))
        if 'content' in r.data and msg.role == 'user':
            new_content = str(r.data['content']).strip()
            if not new_content or len(new_content) > 12000:
                return error('Enter a message up to 12,000 characters.')
            msg.content = new_content
            msg.save(update_fields=['content', 'updated_at'])
            c.messages.filter(id__gt=msg.id).delete()
            return Response(_serialize_msg(msg))
        return error('Unsupported update.')

    # POST = regenerate assistant response
    target_user_msg = msg if msg.role == 'user' else c.messages.filter(id__lt=msg.id, role='user').order_by('-id').first()
    if not target_user_msg:
        return error('No user prompt found to regenerate.')
    c.messages.filter(id__gt=target_user_msg.id).delete()
    provider = str(r.data.get('provider', c.provider or 'auto'))
    model_id = str(r.data.get('model_id', c.model_id or ''))
    try:
        chosen_provider, chosen_model, temp, msgs, routing_info, candidates = _resolve_provider_and_messages(r, c, target_user_msg.content, provider, model_id)
        # avoid duplicate user prompt since target_user_msg is already in history
        if len(msgs) >= 2 and msgs[-1]['content'] == msgs[-2]['content']:
            msgs.pop()
        res, chosen_provider, routing_info = _reply_with_candidates(candidates, msgs, temp, r.user, 'regenerate', chosen_provider, routing_info)
    except Exception as e:
        return error(str(e) if isinstance(e, ValueError) else 'Regeneration failed.', 503)

    a_msg = Message.objects.create(
        conversation=c,
        role='assistant',
        content=res['content'],
        model=f"{res['provider']} · {res['model']}",
        duration_ms=res['duration_ms'],
        token_count=res['token_count'],
        routing_info=routing_info,
    )
    return Response(_serialize_msg(a_msg))


@extend_schema(responses=OpenApiTypes.OBJECT)
@api_view(['GET'])
def export_conversations(r):
    convs = Conversation.objects.filter(user=r.user).prefetch_related('messages').order_by('-id')
    payload = [
        {
            **_serialize_conv(c),
            'messages': [_serialize_msg(m) for m in c.messages.order_by('id')],
        }
        for c in convs
    ]
    return Response({'exported_at': timezone.now(), 'conversations': payload})


# --- WebAuthn Passkeys ---

@extend_schema(responses=OpenApiTypes.OBJECT)
@api_view(['GET'])
def passkey_list(r):
    keys = PasskeyCredential.objects.filter(user=r.user, is_active=True).order_by('-created_at')
    return Response([
        {
            'id': k.id,
            'device_name': k.device_name,
            'device_type': k.device_type,
            'backed_up': k.backed_up,
            'created_at': k.created_at,
            'last_used_at': k.last_used_at,
            'is_active': k.is_active,
        }
        for k in keys
    ])


@extend_schema(methods=['PATCH'], request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@extend_schema(methods=['DELETE'], request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@api_view(['PATCH', 'DELETE'])
def passkey_device_detail(r, pk):
    if not _require_recent_auth(r):
        return error('Recent authentication required. Confirm your password first.', 403)
    k = PasskeyCredential.objects.filter(pk=pk, user=r.user, is_active=True).first()
    if not k:
        return error('Passkey not found.', 404)
    if r.method == 'PATCH':
        new_name = str(r.data.get('device_name', '')).strip()[:150]
        if not new_name:
            return error('Enter a device name.')
        k.device_name = new_name
        k.save(update_fields=['device_name'])
        _audit(r, 'auth.passkey_rename', target=str(pk), metadata={'device_name': new_name})
        return Response({
            'id': k.id,
            'device_name': k.device_name,
            'device_type': k.device_type,
            'backed_up': k.backed_up,
            'created_at': k.created_at,
            'last_used_at': k.last_used_at,
            'is_active': k.is_active,
        })
    k.is_active = False
    k.save(update_fields=['is_active'])
    _audit(r, 'auth.passkey_revoke', target=str(pk))
    return Response(status=204)


@extend_schema(request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@api_view(['POST'])
def passkey_enroll(r):
    if not _require_recent_auth(r):
        return error('Recent authentication required. Confirm your password first.', 403)
    prof = _ensure_profile(r.user)
    user_handle = bytes(prof.webauthn_user_handle)
    existing = list(PasskeyCredential.objects.filter(user=r.user, is_active=True))
    opts = generate_registration_options(
        rp_id=rp_id(),
        rp_name='Nexus AI',
        user_name=r.user.email,
        user_id=user_handle,
        user_display_name=r.user.first_name or r.user.email,
        exclude_credentials=[PublicKeyCredentialDescriptor(id=bytes(k.credential_id)) for k in existing],
        authenticator_selection=AuthenticatorSelectionCriteria(
            authenticator_attachment=AuthenticatorAttachment.PLATFORM,
            resident_key=ResidentKeyRequirement.REQUIRED,
            require_resident_key=True,
            user_verification=UserVerificationRequirement.REQUIRED,
        ),
    )
    device_name = str(r.data.get('device_name', 'My Device')).strip()[:150] or 'My Device'
    r.session['pk_register'] = {
        'op': 'register',
        'challenge': bytes_to_base64url(opts.challenge),
        'user': r.user.pk,
        'user_handle': bytes_to_base64url(user_handle),
        'device_name': device_name,
        'expires': timezone.now().timestamp() + 120,
    }
    return Response(json.loads(options_to_json(opts)))


@extend_schema(request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@api_view(['POST'])
def passkey_save(r):
    state = r.session.pop('pk_register', None)
    if (
        not state
        or state.get('op') != 'register'
        or state.get('user') != r.user.pk
        or state.get('expires', 0) < timezone.now().timestamp()
    ):
        return error('Challenge expired or invalid.')
    try:
        credential = r.data.get('credential', r.data)
        device_name = str(r.data.get('device_name', state.get('device_name', 'My Device'))).strip()[:150] or 'My Device'
        v = verify_registration_response(
            credential=credential,
            expected_challenge=base64url_to_bytes(state['challenge']),
            expected_rp_id=rp_id(),
            expected_origin=rp_origin(),
            require_user_verification=True,
        )
        if not v.user_verified:
            return error('User verification is required.')
        transports = credential.get('response', {}).get('transports') if isinstance(credential, dict) else []
        dev_type = getattr(v.credential_device_type, 'value', str(v.credential_device_type))
        PasskeyCredential.objects.create(
            user=r.user,
            credential_id=v.credential_id,
            public_key=v.credential_public_key,
            user_handle=base64url_to_bytes(state['user_handle']),
            sign_count=v.sign_count,
            device_name=device_name,
            aaguid=str(v.aaguid),
            device_type=str(dev_type)[:32],
            backed_up=bool(v.credential_backed_up),
            transports=transports if isinstance(transports, list) else [],
        )
        _audit(r, 'auth.passkey_register', target=device_name)
    except Exception:
        return error('Passkey registration failed.')
    return Response({'success': True, 'message': 'Biometric passkey registered.'})


@extend_schema(request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@csrf_protect
@api_view(['POST'])
@permission_classes([AllowAny])
@throttle_classes([AuthRateThrottle])
def passkey_options(r):
    email = str(r.data.get('email', '')).lower().strip()
    allow_creds = None
    if email:
        keys = list(PasskeyCredential.objects.filter(user__username=email, user__is_active=True, is_active=True))
        if keys:
            allow_creds = [PublicKeyCredentialDescriptor(id=bytes(k.credential_id)) for k in keys]
    opts = generate_authentication_options(
        rp_id=rp_id(),
        allow_credentials=allow_creds,
        user_verification=UserVerificationRequirement.REQUIRED,
    )
    r.session['pk_login'] = {
        'op': 'login',
        'challenge': bytes_to_base64url(opts.challenge),
        'email': email,
        'expires': timezone.now().timestamp() + 120,
    }
    return Response(json.loads(options_to_json(opts)))


@extend_schema(request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@csrf_protect
@api_view(['POST'])
@permission_classes([AllowAny])
@throttle_classes([AuthRateThrottle])
def passkey_login(r):
    state = r.session.pop('pk_login', None)
    if not state or state.get('op') != 'login' or state.get('expires', 0) < timezone.now().timestamp():
        return error('Challenge expired or already used.')
    try:
        cred_id_b64 = r.data.get('id', '')
        cred_bytes = base64url_to_bytes(cred_id_b64)
        with transaction.atomic():
            qs = PasskeyCredential.objects.select_for_update(of=('self',)).select_related('user', 'user__profile').filter(
                credential_id=cred_bytes,
                is_active=True,
                user__is_active=True,
            )
            if state.get('email'):
                qs = qs.filter(user__username=state['email'])
            k = qs.first()
            if not k:
                return error('Passkey credential not recognized or revoked.', 401)

            user_handle_b64 = (r.data.get('response') or {}).get('userHandle') if isinstance(r.data, dict) else None
            if user_handle_b64:
                uh_bytes = base64url_to_bytes(user_handle_b64)
                expected_uh = bytes(k.user_handle) if k.user_handle else bytes(_ensure_profile(k.user).webauthn_user_handle)
                if not constant_time_compare(uh_bytes, expected_uh):
                    return error('Passkey user handle mismatch.', 401)

            v = verify_authentication_response(
                credential=r.data,
                expected_challenge=base64url_to_bytes(state['challenge']),
                expected_rp_id=rp_id(),
                expected_origin=rp_origin(),
                credential_public_key=bytes(k.public_key),
                credential_current_sign_count=k.sign_count,
                require_user_verification=True,
            )
            if not v.user_verified:
                return error('User verification failed.', 401)

            k.sign_count = v.new_sign_count
            k.backed_up = bool(v.credential_backed_up)
            k.last_used_at = timezone.now()
            k.save(update_fields=['sign_count', 'backed_up', 'last_used_at'])
    except Exception:
        return error('Passkey verification failed.', 401)

    login(r, k.user, backend='django.contrib.auth.backends.ModelBackend')
    _mark_recent_auth(r)
    _track_session(r, k.user)
    _audit(r, 'auth.passkey_login', target=k.user.email, metadata={'device_name': k.device_name}, user=k.user)
    return Response({'success': True, 'user': profile_dict(k.user), 'csrf': get_token(r)})


# --- Experimental Webcam Face Detection & Encrypted Template Verification ---

FACE_MATCH_THRESHOLD = 0.78


@extend_schema(request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@csrf_protect
@api_view(['POST'])
@permission_classes([AllowAny])
@throttle_classes([])
def face_detect(r):
    try:
        img = decode_image(r.data.get('image', ''))
        box, _ = detect_single_face(img)
        return Response({'detected': True, 'box': box, 'message': 'Face detected'})
    except ValueError as e:
        return Response({'detected': False, 'box': None, 'message': str(e)})


@extend_schema(methods=['GET'], responses=OpenApiTypes.OBJECT)
@extend_schema(methods=['DELETE'], request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@api_view(['GET', 'DELETE'])
def face_status(r):
    tpl = FaceTemplate.objects.filter(user=r.user, is_active=True).first()
    if r.method == 'DELETE':
        if not _require_recent_auth(r):
            return error('Recent authentication required. Confirm your password first.', 403)
        if tpl:
            tpl.delete()
            _audit(r, 'auth.face_delete')
        return Response(status=204)
    if not tpl:
        return Response({'enrolled': False, 'allow_login': False})
    return Response({
        'enrolled': True,
        'allow_login': tpl.allow_login,
        'created_at': tpl.created_at,
        'last_verified_at': tpl.last_verified_at,
    })


@extend_schema(request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@api_view(['POST'])
def face_enroll(r):
    if not _require_recent_auth(r):
        return error('Recent authentication required. Confirm your password first.', 403)
    if not bool(r.data.get('consent', False)):
        return error('Explicit user consent is required before storing an encrypted facial template.')
    allow_login = bool(r.data.get('allow_login', True))
    try:
        img = decode_image(r.data.get('image', ''))
        box, face_128 = detect_single_face(img)
        vec = extract_embedding(face_128)
        enc = encrypt_embedding(vec)
    except ValueError as e:
        return error(str(e))

    FaceTemplate.objects.update_or_create(
        user=r.user,
        defaults={
            'encrypted_embedding': enc,
            'consent_given': True,
            'allow_login': allow_login,
            'is_active': True,
        },
    )
    _audit(r, 'auth.face_enroll', metadata={'allow_login': allow_login})
    return Response({
        'success': True,
        'box': box,
        'message': 'Face detected and encrypted template saved (raw image discarded).',
    })


@extend_schema(request=OpenApiTypes.OBJECT, responses=OpenApiTypes.OBJECT)
@csrf_protect
@api_view(['POST'])
@permission_classes([AllowAny])
@throttle_classes([AuthRateThrottle])
def face_login(r):
    email = str(r.data.get('email', '')).strip().lower()
    try:
        img = decode_image(r.data.get('image', ''))
        _, face_128 = detect_single_face(img)
    except ValueError as e:
        return error(str(e), 400)

    qs = FaceTemplate.objects.select_related('user').filter(
        is_active=True,
        consent_given=True,
        allow_login=True,
        user__is_active=True,
    )
    if email:
        qs = qs.filter(user__username=email)
    candidates = list(qs)
    if not candidates:
        return error('No enrolled face template found. Create an account and enroll your face first.', 401)

    scored = []
    for tpl in candidates:
        try:
            stored_vec = decrypt_embedding(tpl.encrypted_embedding)
            sim = compare_face_with_embedding(face_128, stored_vec)
            scored.append((sim, tpl))
        except Exception:
            continue

    scored.sort(key=lambda item: item[0], reverse=True)
    if not scored or scored[0][0] < FACE_MATCH_THRESHOLD:
        return error('Face did not match. Improve lighting or sign in with password.', 401)
    if not email and len(scored) > 1 and (scored[0][0] - scored[1][0]) < 0.03:
        return error('Multiple similar faces matched; enter your email address and try again.', 401)

    best_score, best_tpl = scored[0]
    best_tpl.last_verified_at = timezone.now()
    best_tpl.save(update_fields=['last_verified_at'])

    login(r, best_tpl.user, backend='django.contrib.auth.backends.ModelBackend')
    _mark_recent_auth(r)
    _track_session(r, best_tpl.user)
    _audit(r, 'auth.face_login', target=best_tpl.user.email, metadata={'similarity': round(best_score, 4)}, user=best_tpl.user)
    return Response({
        'success': True,
        'similarity': round(best_score, 4),
        'user': profile_dict(best_tpl.user),
        'csrf': get_token(r),
    })
