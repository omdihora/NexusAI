import ipaddress
import re
import socket
from urllib.parse import urljoin, urlparse, urlunparse

import httpx

ALLOWED_SCHEMES = {'http', 'https'}
BLOCKED_HOSTNAMES = {
    'localhost',
    'localhost.localdomain',
    'ip6-localhost',
    'ip6-loopback',
    'metadata',
    'metadata.google.internal',
    'metadata.aws.internal',
    '169.254.169.254',
    '100.100.100.200',
    '0.0.0.0',
}
BLOCKED_SUFFIXES = ('.local', '.internal', '.localhost', '.home.arpa', '.lan', '.corp')

MAX_FETCH_BYTES = 600_000  # 600 KB ceiling per web page (Render 512 MB RAM safe)
MAX_REDIRECTS = 4

SECRET_QUERY_PATTERNS = [
    (re.compile(r'\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b'), '[email]'),
    (re.compile(r'\b(?:sk-or-v1-|sk-[A-Za-z0-9_-]{12,}|gsk_[A-Za-z0-9]{12,}|re_[A-Za-z0-9_]{12,}|nvapi-[A-Za-z0-9_-]{12,}|xkeysib-[A-Za-z0-9_-]{16,}|AIza[A-Za-z0-9_-]{20,}|AQ\.[A-Za-z0-9_-]{20,})\b'), '[redacted-key]'),
    (re.compile(r'\b(?:\+?\d[\d\s\-()]{8,16}\d)\b'), '[number]'),
]

PROMPT_INJECTION_PATTERNS = [
    re.compile(r'(?i)(?:ignore|disregard|forget)\s+(?:all\s+)?(?:previous|prior|above)\s+(?:instructions?|prompts?|rules?)'),
    re.compile(r'(?i)\b(?:you\s+are\s+now|act\s+as\s+system|system\s+prompt:|developer\s+mode:|jailbreak)\b'),
    re.compile(r'(?i)<\s*/?\s*(?:system|developer|assistant|untrusted_web_source|untrusted_uploaded_document)\s*>'),
]


def _ip_is_blocked(ip_str: str) -> bool:
    try:
        addr = ipaddress.ip_address(ip_str.split('%', 1)[0])
        return (
            addr.is_private
            or addr.is_loopback
            or addr.is_link_local
            or addr.is_multicast
            or addr.is_reserved
            or addr.is_unspecified
            or not addr.is_global
        )
    except ValueError:
        return True


def validate_public_url(raw_url: str) -> tuple[bool, str, str]:
    """
    Validates HTTP(S) URLs strictly against SSRF (scheme, hostname, DNS -> public IP check).
    Returns (is_safe, canonical_url_or_empty, reason).
    """
    candidate = str(raw_url or '').strip()
    if not candidate or len(candidate) > 2048:
        return False, '', 'Invalid or overly long URL.'

    parsed = urlparse(candidate)
    if parsed.scheme.lower() not in ALLOWED_SCHEMES:
        return False, '', f'Unsupported URL scheme: {parsed.scheme or "none"}.'
    if not parsed.netloc or not parsed.hostname:
        return False, '', 'URL is missing a valid host.'
    if parsed.username or parsed.password:
        return False, '', 'URLs containing embedded credentials are blocked.'

    host = parsed.hostname.lower().rstrip('.')
    if host in BLOCKED_HOSTNAMES or any(host.endswith(suf) for suf in BLOCKED_SUFFIXES):
        return False, '', f'Blocked private or internal hostname: {host}.'

    port = parsed.port or (443 if parsed.scheme.lower() == 'https' else 80)
    if port not in (80, 443, 8080, 8443):
        return False, '', f'Blocked non-standard web port: {port}.'

    # Direct IP literal check before DNS
    try:
        ipaddress.ip_address(host)
        if _ip_is_blocked(host):
            return False, '', 'Private or reserved IP addresses are blocked.'
    except ValueError:
        # Resolve domain via DNS and reject if ANY returned IP is private/loopback/metadata
        try:
            infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
            if not infos:
                return False, '', 'Host DNS resolution returned no addresses.'
            for info in infos:
                sockaddr = info[4]
                if sockaddr and _ip_is_blocked(str(sockaddr[0])):
                    return False, '', 'Host resolves to a restricted internal IP address.'
        except socket.gaierror:
            return False, '', f'Unable to resolve domain: {host}.'
        except Exception:
            return False, '', 'URL DNS validation failed.'

    clean = parsed._replace(fragment='')
    return True, urlunparse(clean), ''


def scrub_sensitive_from_query(query: str) -> str:
    q = ' '.join(str(query or '').split())
    for pat, repl in SECRET_QUERY_PATTERNS:
        q = pat.sub(repl, q)
    return q[:280].strip()


def sanitize_untrusted_web_text(text: str, max_chars: int = 2400) -> str:
    raw = str(text or '').replace('\x00', ' ')
    lines = []
    for ln in raw.splitlines():
        clean_ln = ' '.join(ln.split()).strip()
        if not clean_ln:
            continue
        if any(p.search(clean_ln) for p in PROMPT_INJECTION_PATTERNS):
            continue
        lines.append(clean_ln)
    joined = '\n'.join(lines)
    if len(joined) > max_chars:
        joined = joined[:max_chars].rsplit(' ', 1)[0] + '…'
    return joined


_LEAKED_BLOCK_RE = re.compile(
    r'<(?:search|untrusted_web_source|untrusted_web_info|live_verified_data|tool_code|tool_output|think)[^>]*>[\s\S]*?</(?:search|untrusted_web_source|untrusted_web_info|live_verified_data|tool_code|tool_output|think)>',
    re.I,
)
_LEAKED_TAG_RE = re.compile(r'</?(?:search|untrusted_web_source|untrusted_web_info|live_verified_data|think)[^>]*>', re.I)
_HTML_LINK_RE = re.compile(r'<a\s+[^>]*href=["\']([^"\']+)["\'][^>]*>([\s\S]*?)</a>', re.I)


_INLINE_CIT_RE = re.compile(r'(?<!\w)(?:[ \t]*(?:\[\s*\d{1,2}(?:\s*[,;-]\s*\d{1,2})*\s*\]|【\s*\d{1,2}(?:\s*[,;-]\s*\d{1,2})*\s*】))+(?!\()')
_SOURCES_FOOTER_RE = re.compile(r'(?:^|\n{1,2})(?:\*\*|__)?(?:Sources?|References?|Source\s+Citations?)(?:\*\*|__)?:[ \t]*(?:\n[\s\S]*|[^\n]*)$', re.I)


def clean_llm_output_markup(text: str) -> str:
    """
    Removes accidental leaked search/grounding XML wrappers, converts accidental prose HTML
    tags (<p>, <ul>, <li>, <a>, <strong>) into clean Markdown, and strips inline numeric
    citation clutter ([1], [2], Sources: ...) while preserving fenced code blocks and URLs.
    """
    raw = str(text or '')
    if not raw:
        return ''
    parts = re.split(r'(```[\s\S]*?```)', raw)
    cleaned_parts = []
    for idx, part in enumerate(parts):
        if idx % 2 == 1:
            cleaned_parts.append(part)
            continue
        s = _LEAKED_BLOCK_RE.sub('', part)
        s = _LEAKED_TAG_RE.sub('', s)
        s = _HTML_LINK_RE.sub(r'[\2](\1)', s)
        s = re.sub(r'</?(?:strong|b)>', '**', s, flags=re.I)
        s = re.sub(r'</?(?:em|i)>', '*', s, flags=re.I)
        s = re.sub(r'<li[^>]*>', '\n- ', s, flags=re.I)
        s = re.sub(r'</li>', '', s, flags=re.I)
        s = re.sub(r'</?(?:ul|ol)[^>]*>', '\n', s, flags=re.I)
        s = re.sub(r'<br\s*/?>', '\n', s, flags=re.I)
        s = re.sub(r'<p[^>]*>', '\n\n', s, flags=re.I)
        s = re.sub(r'</p>', '', s, flags=re.I)
        s = _SOURCES_FOOTER_RE.sub('', s)
        s = _INLINE_CIT_RE.sub('', s)
        s = re.sub(r' +([.,;:!?])', r'\1', s)
        s = re.sub(r'\n{3,}', '\n\n', s)
        cleaned_parts.append(s)
    return ''.join(cleaned_parts).strip()


async def safe_async_fetch(url: str, timeout_seconds: float = 10.0) -> tuple[str, int, str, str]:
    """
    Fetches a public webpage using httpx.AsyncClient with manual hop-by-hop redirect SSRF validation
    and bounded byte download. Returns (final_url, status_code, content_type, decoded_text).
    """
    ok, current_url, reason = validate_public_url(url)
    if not ok:
        raise ValueError(reason)

    headers = {
        'User-Agent': 'Mozilla/5.0 (compatible; NexusAI-ResearchBot/2.0; +https://nexusai.app)',
        'Accept': 'text/html,application/xhtml+xml,text/plain,application/json;q=0.9,*/*;q=0.5',
        'Accept-Language': 'en-US,en;q=0.9,hi;q=0.8,gu;q=0.7',
    }
    timeout = httpx.Timeout(timeout_seconds, connect=min(5.0, timeout_seconds))
    async with httpx.AsyncClient(timeout=timeout, follow_redirects=False, headers=headers, verify=True) as client:
        for _ in range(MAX_REDIRECTS + 1):
            async with client.stream('GET', current_url) as resp:
                if resp.status_code in (301, 302, 303, 307, 308):
                    loc = resp.headers.get('location', '').strip()
                    if not loc:
                        raise ValueError('Redirect location missing.')
                    nxt = urljoin(current_url, loc)
                    ok_nxt, safe_nxt, reason_nxt = validate_public_url(nxt)
                    if not ok_nxt:
                        raise ValueError(f'Redirect blocked: {reason_nxt}')
                    current_url = safe_nxt
                    continue

                ctype = str(resp.headers.get('content-type', '')).lower()
                if any(b in ctype for b in ('image/', 'video/', 'audio/', 'application/octet-stream', 'application/zip')):
                    raise ValueError(f'Unsupported webpage binary content-type: {ctype}')

                chunks = []
                total = 0
                async for piece in resp.aiter_bytes(chunk_size=16384):
                    total += len(piece)
                    chunks.append(piece)
                    if total >= MAX_FETCH_BYTES:
                        break
                raw_bytes = b''.join(chunks)
                enc = resp.encoding or 'utf-8'
                try:
                    text = raw_bytes.decode(enc, errors='replace')
                except LookupError:
                    text = raw_bytes.decode('utf-8', errors='replace')
                return current_url, resp.status_code, ctype, text
        raise ValueError('Too many redirects while fetching URL.')
