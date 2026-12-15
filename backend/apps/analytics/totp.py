import base64
import hashlib
import hmac
import secrets
import struct
import time
from urllib.parse import quote
from cryptography.fernet import Fernet
from django.conf import settings


def _fernet() -> Fernet:
    digest = hashlib.sha256(settings.SECRET_KEY.encode('utf-8')).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def generate_totp_secret() -> str:
    return base64.b32encode(secrets.token_bytes(20)).decode('ascii').rstrip('=')


def encrypt_totp_secret(secret_b32: str) -> bytes:
    return _fernet().encrypt(secret_b32.encode('utf-8'))


def decrypt_totp_secret(token: bytes) -> str:
    return _fernet().decrypt(bytes(token)).decode('utf-8')


def build_otpauth_uri(email: str, secret_b32: str, issuer: str = 'NexusAI Admin') -> str:
    label = quote(f'{issuer}:{email}')
    iss = quote(issuer)
    return f'otpauth://totp/{label}?secret={secret_b32}&issuer={iss}&algorithm=SHA1&digits=6&period=30'


def _hotp(secret_b32: str, counter: int) -> str:
    padded = secret_b32.strip().upper().replace(' ', '')
    pad_len = (-len(padded)) % 8
    key = base64.b32decode(padded + ('=' * pad_len))
    msg = struct.pack('>Q', counter)
    digest = hmac.new(key, msg, hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    code_int = (struct.unpack('>I', digest[offset:offset + 4])[0] & 0x7FFFFFFF) % 1_000_000
    return f'{code_int:06d}'


def verify_totp_code(secret_b32: str, code: str, window: int = 1) -> bool:
    clean = ''.join(ch for ch in str(code or '') if ch.isdigit())
    if len(clean) != 6 or not secret_b32:
        return False
    now_step = int(time.time() // 30)
    for offset in range(-window, window + 1):
        expected = _hotp(secret_b32, now_step + offset)
        if hmac.compare_digest(expected, clean):
            return True
    return False
