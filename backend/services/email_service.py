import base64
import hashlib
import hmac
import html
import logging
import os
import time
from datetime import timedelta
import requests
import resend
from django.conf import settings
from django.core.mail import EmailMultiAlternatives, get_connection
from django.utils import timezone

logger = logging.getLogger(__name__)


class EmailConfigurationError(Exception):
    """Raised when Resend API key is not configured in production."""


class EmailQuotaExceededError(Exception):
    """Raised when Resend free-tier daily or monthly limit is reached (never upgrades to paid)."""


class EmailDeliveryError(Exception):
    """Raised when Resend rejects or fails to deliver an email."""


def otp_expiry_minutes() -> int:
    try:
        return max(1, min(30, int(os.getenv('OTP_EXPIRY_MINUTES', '5'))))
    except ValueError:
        return 5


def otp_resend_seconds() -> int:
    try:
        return max(15, min(300, int(os.getenv('OTP_RESEND_SECONDS', '60'))))
    except ValueError:
        return 60


def otp_max_attempts() -> int:
    try:
        return max(3, min(10, int(os.getenv('OTP_MAX_ATTEMPTS', '5'))))
    except ValueError:
        return 5


def resend_daily_free_limit() -> int:
    try:
        return max(1, int(os.getenv('RESEND_FREE_DAILY_LIMIT', '100')))
    except ValueError:
        return 100


def resend_monthly_free_limit() -> int:
    try:
        return max(1, int(os.getenv('RESEND_FREE_MONTHLY_LIMIT', '3000')))
    except ValueError:
        return 3000


def resend_api_key() -> str:
    return os.getenv('RESEND_API_KEY', '').strip()


def resend_from_email() -> str:
    return os.getenv('RESEND_FROM_EMAIL', 'onboarding@resend.dev').strip() or 'onboarding@resend.dev'


def resend_from_name() -> str:
    return os.getenv('RESEND_FROM_NAME', 'NexusAI').strip() or 'NexusAI'


def email_delivery_mode() -> str:
    key = resend_api_key()
    sender = resend_from_email().lower()
    if not key:
        return 'testing'
    # onboarding@resend.dev or any resend.dev sender runs in Resend restricted testing mode
    if sender.endswith('@resend.dev') or sender.endswith('.resend.dev'):
        return 'testing'
    return 'production'


def resend_configured() -> bool:
    return bool(resend_api_key())


def mask_email(email: str) -> str:
    parts = str(email or '').split('@', 1)
    if len(parts) != 2:
        return email
    local, domain = parts
    if len(local) <= 2:
        masked_local = local[0] + '••' if local else '••'
    else:
        masked_local = local[:2] + '••••' + local[-1]
    return f'{masked_local}@{domain}'


def get_free_quota_usage() -> dict:
    from apps.analytics.models import EmailDeliveryLog

    now = timezone.now()
    day_start = now.replace(hour=0, minute=0, second=0, microsecond=0)
    month_start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    sent_qs = EmailDeliveryLog.objects.filter(provider='resend', credits_used__gt=0)
    daily_used = sent_qs.filter(created_at__gte=day_start).count()
    monthly_used = sent_qs.filter(created_at__gte=month_start).count()
    d_lim = resend_daily_free_limit()
    m_lim = resend_monthly_free_limit()
    return {
        'daily_used': daily_used,
        'daily_limit': d_lim,
        'monthly_used': monthly_used,
        'monthly_limit': m_lim,
        'daily_remaining': max(0, d_lim - daily_used),
        'monthly_remaining': max(0, m_lim - monthly_used),
    }


def _wrap_nexus_html(title: str, preheader: str, body_html: str) -> str:
    safe_title = html.escape(title)
    safe_pre = html.escape(preheader)
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>{safe_title}</title>
</head>
<body style="margin:0;padding:0;background-color:#08090D;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Inter,Arial,sans-serif;color:#F8FAFC;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">{safe_pre}</div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#08090D;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:540px;background-color:#111218;border:1px solid #252833;border-radius:20px;overflow:hidden;">
          <tr>
            <td style="padding:24px 28px 18px;background:linear-gradient(135deg,#191632 0%,#111218 65%,#0d1a26 100%);border-bottom:1px solid #252833;">
              <span style="display:inline-block;padding:5px 12px;border-radius:999px;background:rgba(139,92,246,0.16);border:1px solid rgba(139,92,246,0.45);color:#C4B5FD;font-size:11px;font-weight:700;letter-spacing:1.4px;text-transform:uppercase;">
                Nexus AI
              </span>
              <h1 style="margin:14px 0 0;font-size:21px;line-height:1.3;font-weight:700;color:#F8FAFC;">
                {safe_title}
              </h1>
            </td>
          </tr>
          <tr>
            <td style="padding:26px 28px;font-size:14px;line-height:1.65;color:#CBD5E1;">
              {body_html}
            </td>
          </tr>
          <tr>
            <td style="padding:16px 28px;background-color:#0c0d13;border-top:1px solid #252833;font-size:11px;line-height:1.5;color:#64748B;">
              Sent automatically by <strong style="color:#94A3B8;">{html.escape(resend_from_name())}</strong>. Never share verification codes with anyone. If you did not request this email, you can safely ignore it or check Settings &rarr; Security.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>"""


def render_otp_email(purpose: str, recipient_name: str, otp: str, expiry_mins: int) -> tuple[str, str, str]:
    safe_name = html.escape(recipient_name or 'there')
    if purpose == 'login':
        subject = f'{otp} is your Nexus AI sign-in code'
        heading = 'Sign in with Email OTP'
        intro = f'Hi {safe_name}, use the one-time verification code below to sign in to your Nexus AI workspace.'
    elif purpose == 'password_reset':
        subject = f'{otp} is your Nexus AI password reset code'
        heading = 'Reset your password'
        intro = f'Hi {safe_name}, enter the single-use verification code below to reset your Nexus AI password.'
    else:
        subject = f'{otp} is your Nexus AI verification code'
        heading = 'Verify your Nexus AI account'
        intro = f'Hi {safe_name}, enter the six-digit verification code below to activate your Nexus AI account.'

    body_html = f"""
      <p style="margin:0 0 18px;">{intro}</p>
      <div style="margin:20px 0;padding:20px;border-radius:16px;background-color:#171922;border:1px solid #2D3245;text-align:center;">
        <div style="font-size:11px;text-transform:uppercase;letter-spacing:1.6px;color:#94A3B8;margin-bottom:8px;">
          One-Time Verification Code
        </div>
        <div style="font-family:'SFMono-Regular',Consolas,monospace;font-size:34px;font-weight:800;letter-spacing:9px;color:#22D3EE;padding:4px 0;">
          {html.escape(otp)}
        </div>
        <div style="margin-top:10px;font-size:12px;color:#94A3B8;">
          Expires in <strong style="color:#F8FAFC;">{expiry_mins} minutes</strong> &middot; Single-use &middot; Max {otp_max_attempts()} attempts
        </div>
      </div>
      <div style="padding:12px 14px;border-radius:12px;background-color:rgba(139,92,246,0.08);border:1px solid rgba(139,92,246,0.25);font-size:12px;color:#CBD5E1;">
        <strong style="color:#E2E8F0;">Security notice:</strong> Never forward or read this code aloud. Nexus AI support will never ask you for an OTP.
      </div>
    """
    html_out = _wrap_nexus_html(heading, f'Your Nexus AI code is {otp} (expires in {expiry_mins} minutes).', body_html)
    text_out = (
        f'{heading}\n\n'
        f'Your Nexus AI verification code is: {otp}\n'
        f'This code is single-use and expires in {expiry_mins} minutes.\n\n'
        f'If you did not request this, ignore this message or secure your account.'
    )
    return subject, html_out, text_out


def render_welcome_email(recipient_name: str) -> tuple[str, str, str]:
    safe_name = html.escape(recipient_name or 'there')
    subject = 'Welcome to Nexus AI — Your account is verified'
    body_html = f"""
      <p style="margin:0 0 14px;">Hi {safe_name}, your email address is verified and your Nexus AI account is now active.</p>
      <p style="margin:0 0 16px;">Inside your workspace you can access multi-model AI Chat, custom AI Agents, Model Arena comparisons, Research, RAG Knowledge Base, and optional Face ID / Passkey login.</p>
      <div style="padding:14px 16px;border-radius:14px;background-color:#171922;border:1px solid #252833;font-size:13px;color:#CBD5E1;">
        <strong style="color:#22D3EE;">Tip:</strong> Visit <strong>Settings &rarr; Security</strong> anytime to enroll Camera Face ID or device passkeys, or manage privacy &amp; session controls.
      </div>
    """
    html_out = _wrap_nexus_html('Welcome to Nexus AI', 'Your Nexus AI account is verified and ready.', body_html)
    text_out = (
        f'Welcome to Nexus AI, {recipient_name or "there"}!\n\n'
        'Your email address has been verified and your account is active.\n'
        'You can sign in with your password, Email OTP, Google, Face ID, or Passkeys.'
    )
    return subject, html_out, text_out


def render_security_alert_email(recipient_name: str, alert_title: str, summary: str, metadata_rows: list[tuple[str, str]]) -> tuple[str, str, str]:
    safe_name = html.escape(recipient_name or 'there')
    rows_html = ''.join(
        f'<tr><td style="padding:6px 0;color:#94A3B8;font-size:12px;">{html.escape(k)}</td>'
        f'<td style="padding:6px 0;color:#F8FAFC;font-size:12px;text-align:right;font-family:monospace;">{html.escape(v)}</td></tr>'
        for k, v in metadata_rows
    )
    body_html = f"""
      <p style="margin:0 0 14px;">Hi {safe_name}, we detected suspicious authentication activity on your Nexus AI account.</p>
      <div style="margin:16px 0;padding:16px;border-radius:14px;background-color:rgba(244,63,94,0.10);border:1px solid rgba(244,63,94,0.35);">
        <div style="font-weight:700;color:#FDA4AF;font-size:14px;margin-bottom:6px;">{html.escape(alert_title)}</div>
        <div style="font-size:13px;color:#E2E8F0;margin-bottom:12px;">{html.escape(summary)}</div>
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0">{rows_html}</table>
      </div>
      <p style="margin:0;font-size:13px;color:#CBD5E1;">If this wasn&rsquo;t you, sign in and reset your password or revoke unknown sessions in <strong>Settings &rarr; Security</strong>.</p>
    """
    subject = f'Security Alert: {alert_title} — Nexus AI'
    html_out = _wrap_nexus_html('Security Alert', summary, body_html)
    text_out = f'{alert_title}\n\n{summary}\n\n' + '\n'.join(f'{k}: {v}' for k, v in metadata_rows)
    return subject, html_out, text_out


def send_nexus_email(
    *,
    to_email: str,
    subject: str,
    html_body: str,
    text_body: str,
    category: str,
    redact_console_secret: bool = False,
) -> dict:
    """
    Send a transactional email through Resend Python SDK (never exposing API keys
    and enforcing Resend free-tier daily/monthly limits without paid auto-upgrade).
    Falls back to Django console output ONLY when RESEND_API_KEY is unset and DEBUG=True.
    """
    key = resend_api_key()
    from_email = resend_from_email()
    from_name = resend_from_name()
    mode = email_delivery_mode()

    if not key:
        if getattr(settings, 'DEBUG', False):
            note = '(OTP omitted from logs)' if redact_console_secret else text_body[:240]
            logger.warning('[NEXUS DEV EMAIL CONSOLE] To=%s Category=%s Subject=%s | %s', to_email, category, subject, note)
            return {
                'delivered': True,
                'provider': 'console',
                'mode': 'testing',
                'resend_email_id': '',
                'from_email': 'console@localhost',
                'credits_used': 0,
            }
        raise EmailConfigurationError(
            'RESEND_API_KEY is not configured in backend environment variables.'
        )

    quota = get_free_quota_usage()
    if quota['daily_used'] >= quota['daily_limit'] or quota['monthly_used'] >= quota['monthly_limit']:
        raise EmailQuotaExceededError(
            f"Resend free-tier cap reached ({quota['daily_used']}/{quota['daily_limit']} daily, "
            f"{quota['monthly_used']}/{quota['monthly_limit']} monthly). Paid upgrade is disabled."
        )

    resend.api_key = key
    try:
        resp = resend.Emails.send({
            'from': f'{from_name} <{from_email}>',
            'to': [to_email],
            'subject': subject,
            'html': html_body,
            'text': text_body,
            'tags': [{'name': 'category', 'value': category}],
        })
    except Exception as exc:
        msg = str(exc)
        low = msg.lower()
        if 'testing emails' in low or 'verify a domain' in low or 'own email address' in low:
            # 1. Free HTTPS fallback via Brevo HTTP API (port 443 works on Render Free Tier; allows single verified Gmail sender)
            brevo_key = os.getenv('BREVO_API_KEY', '').strip()
            brevo_sender = (os.getenv('BREVO_SENDER_EMAIL', '') or os.getenv('EMAIL_HOST_USER', '')).strip()
            brevo_err = ''
            if brevo_key and brevo_sender:
                try:
                    b_resp = requests.post(
                        'https://api.brevo.com/v3/smtp/email',
                        headers={'api-key': brevo_key, 'Content-Type': 'application/json', 'Accept': 'application/json'},
                        json={
                            'sender': {'name': from_name, 'email': brevo_sender},
                            'to': [{'email': to_email}],
                            'subject': subject,
                            'htmlContent': html_body,
                            'textContent': text_body,
                        },
                        timeout=15,
                    )
                    if b_resp.status_code < 400:
                        b_id = ''
                        try:
                            b_id = str(b_resp.json().get('messageId', '') or '')
                        except Exception:
                            pass
                        return {
                            'delivered': True,
                            'provider': 'brevo_fallback',
                            'mode': 'production',
                            'resend_email_id': b_id,
                            'from_email': brevo_sender,
                            'credits_used': 0,
                        }
                    brevo_err = f'Brevo HTTP {b_resp.status_code}: {b_resp.text[:140]}'
                except Exception as exc_b:
                    brevo_err = f'Brevo error: {str(exc_b)[:140]}'

            # 2. Free HTTPS Email Webhook fallback (port 443; e.g., Google Apps Script Gmail relay)
            webhook_url = os.getenv('EMAIL_WEBHOOK_URL', '').strip()
            if webhook_url:
                try:
                    w_headers = {'Content-Type': 'application/json'}
                    w_tok = os.getenv('EMAIL_WEBHOOK_TOKEN', '').strip()
                    if w_tok:
                        w_headers['Authorization'] = f'Bearer {w_tok}'
                    w_resp = requests.post(
                        webhook_url,
                        headers=w_headers,
                        json={'to': to_email, 'subject': subject, 'html': html_body, 'text': text_body, 'from_name': from_name},
                        timeout=15,
                    )
                    if w_resp.status_code < 400:
                        return {
                            'delivered': True,
                            'provider': 'webhook_fallback',
                            'mode': 'production',
                            'resend_email_id': '',
                            'from_email': os.getenv('EMAIL_HOST_USER', '') or 'webhook',
                            'credits_used': 0,
                        }
                except Exception:
                    pass

            if brevo_err:
                raise EmailDeliveryError(
                    f'Resend testing mode rejected recipient and {brevo_err}. Check Brevo Senders / Authorized IPs.'
                )

            # 3. Traditional SMTP fallback (works locally or on paid Render plans; Render Free Tier blocks ports 25/465/587)
            smtp_user = (os.getenv('EMAIL_HOST_USER', '') or getattr(settings, 'EMAIL_HOST_USER', '')).strip()
            smtp_pass = (os.getenv('EMAIL_HOST_PASSWORD', '') or getattr(settings, 'EMAIL_HOST_PASSWORD', '')).strip()
            smtp_host = (os.getenv('EMAIL_HOST', '') or getattr(settings, 'EMAIL_HOST', 'smtp.gmail.com')).strip()
            smtp_port = int(os.getenv('EMAIL_PORT', str(getattr(settings, 'EMAIL_PORT', 587))))
            smtp_tls = (os.getenv('EMAIL_USE_TLS', str(getattr(settings, 'EMAIL_USE_TLS', True)))).lower() == 'true'
            if smtp_user and smtp_pass:
                try:
                    conn = get_connection(
                        backend='django.core.mail.backends.smtp.EmailBackend',
                        host=smtp_host,
                        port=smtp_port,
                        username=smtp_user,
                        password=smtp_pass,
                        use_tls=smtp_tls,
                        timeout=15,
                    )
                    msg_obj = EmailMultiAlternatives(
                        subject=subject,
                        body=text_body,
                        from_email=f'{from_name} <{smtp_user}>',
                        to=[to_email],
                        connection=conn,
                    )
                    msg_obj.attach_alternative(html_body, 'text/html')
                    msg_obj.send(fail_silently=False)
                    return {
                        'delivered': True,
                        'provider': 'smtp_fallback',
                        'mode': 'production',
                        'resend_email_id': '',
                        'from_email': smtp_user,
                        'credits_used': 0,
                    }
                except Exception as smtp_exc:
                    err_txt = str(smtp_exc)
                    if '101' in err_txt or 'unreachable' in err_txt.lower():
                        raise EmailDeliveryError(
                            'Resend testing mode (onboarding@resend.dev) can only email your own Resend account address, '
                            'and Render Free Tier blocks outbound SMTP ports (465/587). Either register using your own Resend '
                            'account email, verify a custom domain in Resend, OR set free BREVO_API_KEY / EMAIL_WEBHOOK_URL '
                            '(HTTPS port 443) in Render environment variables.'
                        ) from smtp_exc
                    raise EmailDeliveryError(
                        'Resend testing mode (onboarding@resend.dev) only emails your own Resend address, and Gmail SMTP '
                        f'fallback failed ({err_txt[:120]}).'
                    ) from smtp_exc
            raise EmailDeliveryError(
                'Resend restricted testing mode (onboarding@resend.dev) can only email your own verified Resend account address. '
                'Register using your Resend account email, verify a custom domain in Resend, or add BREVO_API_KEY (HTTPS port 443) on Render.'
            ) from exc
        if 'quota' in low or 'limit' in low or 'rate' in low or 'exceeded' in low:
            raise EmailQuotaExceededError(f'Resend free-tier rate/quota limit reached: {msg[:180]}') from exc
        raise EmailDeliveryError(f'Resend delivery error: {msg[:200]}') from exc

    email_id = ''
    if isinstance(resp, dict):
        email_id = str(resp.get('id', '') or '')
    else:
        email_id = str(getattr(resp, 'id', '') or '')

    return {
        'delivered': True,
        'provider': 'resend',
        'mode': mode,
        'resend_email_id': email_id,
        'from_email': from_email,
        'credits_used': 1,
    }


def verify_resend_webhook_signature(raw_body: bytes, headers: dict, secret: str) -> bool:
    """Verify Svix / Resend webhook HMAC-SHA256 signature and 5-minute replay window."""
    if not secret:
        return False
    norm = {str(k).lower(): str(v) for k, v in headers.items()}
    svix_id = norm.get('svix-id', '').strip()
    svix_ts = norm.get('svix-timestamp', '').strip()
    svix_sig = norm.get('svix-signature', '').strip()
    if not svix_id or not svix_ts or not svix_sig:
        return False
    try:
        ts_int = int(svix_ts)
    except ValueError:
        return False
    if abs(int(time.time()) - ts_int) > 300:
        return False

    secret_part = secret[6:] if secret.startswith('whsec_') else secret
    try:
        key_bytes = base64.b64decode(secret_part)
    except Exception:
        return False

    signed_content = f'{svix_id}.{svix_ts}.{raw_body.decode("utf-8", errors="replace")}'.encode('utf-8')
    expected_b64 = base64.b64encode(hmac.new(key_bytes, signed_content, hashlib.sha256).digest()).decode('ascii')

    for entry in svix_sig.split():
        if ',' in entry:
            ver, sig = entry.split(',', 1)
            if ver == 'v1' and hmac.compare_digest(expected_b64, sig.strip()):
                return True
    return False
