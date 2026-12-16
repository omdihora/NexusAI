import logging
import os
import re
import requests
from django.conf import settings

logger = logging.getLogger(__name__)

_E164_RE = re.compile(r'^\+[1-9]\d{7,14}$')


class SMSConfigurationError(Exception):
    """Raised when no SMS gateway is configured in a non-debug environment."""


class SMSDeliveryError(Exception):
    """Raised when the configured SMS gateway rejects or fails delivery."""


def normalize_phone_number(raw: str, default_country_code: str = '+91') -> str:
    """Normalize user-entered phone number to strict E.164 format (+[country][number])."""
    cleaned = re.sub(r'[\s\-\(\)\.]+', '', str(raw or '').strip())
    if not cleaned:
        raise ValueError('Phone number is required.')
    if cleaned.startswith('00'):
        cleaned = '+' + cleaned[2:]
    if not cleaned.startswith('+'):
        # Strip a single leading 0 on local numbers before prepending default country code
        digits = cleaned.lstrip('0') if len(cleaned) > 10 else cleaned
        if not digits.isdigit():
            raise ValueError('Enter a valid mobile number with country code (e.g., +919876543210).')
        prefix = default_country_code if default_country_code.startswith('+') else f'+{default_country_code}'
        cleaned = f'{prefix}{digits}'
    if not _E164_RE.match(cleaned):
        raise ValueError('Enter a valid phone number in international format (e.g., +919876543210).')
    return cleaned


def mask_phone_number(e164: str) -> str:
    if len(e164) <= 6:
        return e164
    return f'{e164[:3]}••••{e164[-4:]}'


def active_sms_provider() -> str:
    explicit = os.getenv('SMS_PROVIDER', '').strip().lower()
    if explicit and explicit != 'auto':
        return explicit
    if (
        os.getenv('TWILIO_ACCOUNT_SID', '').strip()
        and os.getenv('TWILIO_AUTH_TOKEN', '').strip()
        and (os.getenv('TWILIO_FROM_NUMBER', '').strip() or os.getenv('TWILIO_MESSAGING_SERVICE_SID', '').strip())
    ):
        return 'twilio'
    if os.getenv('FAST2SMS_API_KEY', '').strip():
        return 'fast2sms'
    if os.getenv('SMS_WEBHOOK_URL', '').strip():
        return 'webhook'
    if getattr(settings, 'DEBUG', False):
        return 'console'
    return ''


def sms_provider_configured() -> bool:
    return bool(active_sms_provider())


def send_sms_otp(phone_number: str, otp: str, expires_minutes: int = 5) -> dict:
    """
    Send a 6-digit OTP SMS to phone_number using the configured SMS provider.
    Falls back to development console output ONLY when settings.DEBUG is True.
    """
    provider = active_sms_provider()
    message_text = f'Your Nexus AI verification code is {otp}. It expires in {expires_minutes} minutes.'

    if provider == 'twilio':
        sid = os.getenv('TWILIO_ACCOUNT_SID', '').strip()
        token = os.getenv('TWILIO_AUTH_TOKEN', '').strip()
        from_num = os.getenv('TWILIO_FROM_NUMBER', '').strip()
        ms_sid = os.getenv('TWILIO_MESSAGING_SERVICE_SID', '').strip()
        if not sid or not token or (not from_num and not ms_sid):
            raise SMSConfigurationError(
                'Twilio credentials are incomplete. Set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_FROM_NUMBER.'
            )
        payload = {'To': phone_number, 'Body': message_text}
        if ms_sid:
            payload['MessagingServiceSid'] = ms_sid
        else:
            payload['From'] = from_num
        try:
            resp = requests.post(
                f'https://api.twilio.com/2010-04-01/Accounts/{sid}/Messages.json',
                data=payload,
                auth=(sid, token),
                timeout=15,
            )
        except requests.RequestException as exc:
            raise SMSDeliveryError(f'Twilio network error: {exc}') from exc
        if resp.status_code >= 400:
            detail = ''
            try:
                detail = resp.json().get('message', '')
            except Exception:
                detail = resp.text[:160]
            raise SMSDeliveryError(f'Twilio rejected SMS delivery: {detail or resp.status_code}')
        return {'delivered': True, 'channel': 'sms', 'provider': 'twilio'}

    if provider == 'fast2sms':
        api_key = os.getenv('FAST2SMS_API_KEY', '').strip()
        if not api_key:
            raise SMSConfigurationError('FAST2SMS_API_KEY is not configured.')
        local_number = phone_number[3:] if phone_number.startswith('+91') else phone_number.lstrip('+')
        route = os.getenv('FAST2SMS_ROUTE', 'q').strip().lower() or 'q'
        payload = {
            'route': route,
            'numbers': local_number,
        }
        if route == 'otp':
            payload['variables_values'] = otp
        else:
            payload['message'] = message_text
            payload['language'] = 'english'
        try:
            resp = requests.post(
                'https://www.fast2sms.com/dev/bulkV2',
                headers={
                    'authorization': api_key,
                    'Content-Type': 'application/json',
                },
                json=payload,
                timeout=15,
            )
        except requests.RequestException as exc:
            raise SMSDeliveryError(f'Fast2SMS network error: {exc}') from exc
        data = {}
        try:
            data = resp.json()
        except Exception:
            pass
        if resp.status_code >= 400 or data.get('return') is False:
            raise SMSDeliveryError(f"Fast2SMS rejected SMS: {data.get('message') or resp.text[:160]}")
        return {'delivered': True, 'channel': 'sms', 'provider': 'fast2sms'}

    if provider == 'webhook':
        url = os.getenv('SMS_WEBHOOK_URL', '').strip()
        if not url:
            raise SMSConfigurationError('SMS_WEBHOOK_URL is not configured.')
        headers = {'Content-Type': 'application/json'}
        hook_token = os.getenv('SMS_WEBHOOK_TOKEN', '').strip()
        if hook_token:
            headers['Authorization'] = f'Bearer {hook_token}'
        try:
            resp = requests.post(
                url,
                headers=headers,
                json={'to': phone_number, 'otp': otp, 'message': message_text, 'expires_minutes': expires_minutes},
                timeout=15,
            )
        except requests.RequestException as exc:
            raise SMSDeliveryError(f'SMS webhook network error: {exc}') from exc
        if resp.status_code >= 400:
            raise SMSDeliveryError(f'SMS webhook returned HTTP {resp.status_code}.')
        return {'delivered': True, 'channel': 'sms', 'provider': 'webhook'}

    if provider == 'console' and getattr(settings, 'DEBUG', False):
        line = f'[NEXUS DEV SMS OTP] To: {phone_number} | Code: {otp} (expires in {expires_minutes} min)'
        logger.warning(line)
        print(line, flush=True)
        return {'delivered': True, 'channel': 'console', 'provider': 'console'}

    raise SMSConfigurationError(
        'SMS OTP gateway is not configured on this server. Add TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN & '
        'TWILIO_FROM_NUMBER (or FAST2SMS_API_KEY) to your environment variables, or register with Google.'
    )
