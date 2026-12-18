import datetime
import math
import threading
import time
from decimal import Decimal, ROUND_HALF_UP
from typing import Any

import httpx
from django.core.cache import cache
from django.utils import timezone

from apps.accounts.device_tracker import parse_device_metadata, resolve_or_create_device_id
from apps.accounts.models import LoginHistory, LoginLocation, UserDevice, UserProfile, UserSession
from apps.analytics.models import EmailDeliveryLog
from apps.analytics.telemetry import client_ip, hash_ip
from services.email_service import render_security_alert_email, send_nexus_email

OSM_USER_AGENT = 'NexusAIBot/2.0 (https://github.com/omdihora/NexusAI; omdihora62@gmail.com)'
_NOMINATIM_LOCK = threading.Lock()
_LAST_NOMINATIM_TS = 0.0


def _quantize_decimal(val: float, places: str) -> Decimal:
    return Decimal(str(val)).quantize(Decimal(places), rounding=ROUND_HALF_UP)


def validate_coordinates(raw_lat: Any, raw_lon: Any) -> tuple[bool, float | None, float | None]:
    try:
        lat = float(raw_lat)
        lon = float(raw_lon)
    except (TypeError, ValueError):
        return False, None, None
    if not (math.isfinite(lat) and math.isfinite(lon)):
        return False, None, None
    if not (-90.0 <= lat <= 90.0 and -180.0 <= lon <= 180.0):
        return False, None, None
    if lat == 0.0 and lon == 0.0:
        # Null-Island is almost always uninitialized sentinel data
        return False, None, None
    return True, lat, lon


def _haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2.0 * r * math.asin(min(1.0, math.sqrt(a)))


def _parse_nominatim_address(payload: dict[str, Any]) -> dict[str, str]:
    addr = payload.get('address') if isinstance(payload.get('address'), dict) else {}
    city = (
        addr.get('city')
        or addr.get('town')
        or addr.get('village')
        or addr.get('municipality')
        or addr.get('suburb')
        or ''
    )
    district = addr.get('state_district') or addr.get('county') or addr.get('district') or ''
    state = addr.get('state') or addr.get('region') or ''
    country = addr.get('country') or ''
    country_code = str(addr.get('country_code') or '').upper()[:8]
    postal = str(addr.get('postcode') or '')[:32]
    parts = [p for p in (city, district if district and district != city else '', state, country) if p]
    display_loc = ', '.join(parts)[:255] or str(payload.get('display_name') or '')[:255]
    return {
        'city': str(city)[:120],
        'district': str(district)[:120],
        'state': str(state)[:120],
        'country': str(country)[:120],
        'country_code': country_code,
        'postal_code': postal,
        'display_location': display_loc,
        'provider': 'nominatim_osm',
    }


def reverse_geocode_coordinates(lat: float, lon: float) -> dict[str, str]:
    """
    Converts coordinates into city/district/state/country/postal_code using free
    OpenStreetMap Nominatim (respecting >=1 req/s rate limit, identifying User-Agent,
    and 12-hour grid caching on ~1.1km rounded cells). Never fabricates missing fields.
    """
    global _LAST_NOMINATIM_TS
    grid_lat = round(lat, 2)
    grid_lon = round(lon, 2)
    cache_key = f'nexus:revgeo:v1:{grid_lat:.2f}:{grid_lon:.2f}'
    cached = cache.get(cache_key)
    if isinstance(cached, dict):
        return cached

    empty = {
        'city': '',
        'district': '',
        'state': '',
        'country': '',
        'country_code': '',
        'postal_code': '',
        'display_location': '',
        'provider': 'none',
    }

    # Respect OpenStreetMap Nominatim 1 request/second policy strictly across threads
    with _NOMINATIM_LOCK:
        cached_again = cache.get(cache_key)
        if isinstance(cached_again, dict):
            return cached_again
        elapsed = time.monotonic() - _LAST_NOMINATIM_TS
        if elapsed < 1.05:
            time.sleep(1.05 - elapsed)
        try:
            with httpx.Client(
                timeout=5.0,
                follow_redirects=False,
                headers={'User-Agent': OSM_USER_AGENT, 'Accept': 'application/json', 'Accept-Language': 'en'},
            ) as client:
                r = client.get(
                    'https://nominatim.openstreetmap.org/reverse',
                    params={
                        'format': 'jsonv2',
                        'lat': f'{grid_lat:.2f}',
                        'lon': f'{grid_lon:.2f}',
                        'zoom': 12,
                        'addressdetails': 1,
                    },
                )
            _LAST_NOMINATIM_TS = time.monotonic()
            if r.status_code == 200:
                parsed = _parse_nominatim_address(r.json() or {})
                if parsed.get('display_location') or parsed.get('country'):
                    cache.set(cache_key, parsed, timeout=43200)
                    return parsed
        except Exception:
            _LAST_NOMINATIM_TS = time.monotonic()

    # Best-effort keyless fallback using BigDataCloud OSM-derived endpoint (never IP-based: explicit coords only)
    try:
        with httpx.Client(
            timeout=4.0,
            follow_redirects=False,
            headers={'User-Agent': OSM_USER_AGENT, 'Accept': 'application/json'},
        ) as client:
            r2 = client.get(
                'https://api.bigdatacloud.net/data/reverse-geocode-client',
                params={'latitude': f'{grid_lat:.2f}', 'longitude': f'{grid_lon:.2f}', 'localityLanguage': 'en'},
            )
            if r2.status_code == 200:
                d = r2.json() or {}
                city = str(d.get('city') or d.get('locality') or '')[:120]
                state = str(d.get('principalSubdivision') or '')[:120]
                country = str(d.get('countryName') or '')[:120]
                cc = str(d.get('countryCode') or '').upper()[:8]
                postal = str(d.get('postcode') or '')[:32]
                parts = [p for p in (city, state, country) if p]
                res = {
                    'city': city,
                    'district': str(d.get('locality') or '')[:120] if d.get('locality') != city else '',
                    'state': state,
                    'country': country,
                    'country_code': cc,
                    'postal_code': postal,
                    'display_location': ', '.join(parts)[:255],
                    'provider': 'bigdatacloud_free',
                }
                if res['display_location'] or res['country']:
                    cache.set(cache_key, res, timeout=43200)
                    return res
    except Exception:
        pass

    return empty


def _send_unusual_location_alert_throttled(request, user, loc_rec: LoginLocation):
    if not user or not user.email:
        return
    place_sig = (loc_rec.country or loc_rec.city or 'unusual').lower()[:40]
    cache_key = f'nexus_unusual_loc:{user.pk}:{place_sig}'
    if cache.get(cache_key):
        return
    cache.set(cache_key, 1, timeout=1800)  # Max once per 30 min per user/region

    rows = [
        ('Account', user.email),
        ('Reported Location', loc_rec.display_location or 'City-level coordinates recorded'),
        ('Auth Method', loc_rec.auth_method.replace('_', ' ').title()),
        ('Device', f'{loc_rec.browser_name} on {loc_rec.os_name} ({loc_rec.device_category})'),
        ('Advisory Note', 'Browser geolocation is client-reported and treated as an advisory signal only (never sole proof of identity).'),
        ('Time (UTC)', timezone.now().strftime('%Y-%m-%d %H:%M UTC')),
    ]
    subject, html_body, text_body = render_security_alert_email(
        user.first_name or 'there',
        'Unusual Sign-In Location Shared',
        f'Your account recorded a sign-in from a new geographic area: {loc_rec.display_location or "Unrecognized region"}. If this was not you, revoke active sessions immediately.',
        rows,
    )
    try:
        res = send_nexus_email(
            to_email=user.email,
            subject=subject,
            html_body=html_body,
            text_body=text_body,
            category='security_alert',
        )
        EmailDeliveryLog.objects.create(
            user=user,
            recipient_email=user.email[:150],
            category='security_alert',
            resend_email_id=str(res.get('resend_email_id', ''))[:120],
            provider=res.get('provider', 'resend'),
            mode=res.get('mode', 'testing'),
            delivery_status='sent',
            credits_used=res.get('credits_used', 0),
            ip_hash=hash_ip(client_ip(request)),
        )
    except Exception:
        pass


def record_user_login_location(
    request,
    user,
    *,
    consent_status: str,
    permission_state: str = 'unknown',
    latitude: Any = None,
    longitude: Any = None,
    accuracy_meters: Any = None,
    captured_at_raw: Any = None,
    retain_precise: bool | None = None,
    auth_method: str = '',
    timezone_str: str = '',
    allow_refresh_same_session: bool = False,
) -> LoginLocation:
    """
    Records either a consented browser geolocation event (with approximate city storage by
    default and reverse-geocoded labels) OR a non-invasive permission-status record
    (`denied`, `unavailable`, `timeout`, `skipped`) with ZERO coordinates and ZERO IP fallback.
    """
    prof, _ = UserProfile.objects.get_or_create(user=user)
    sk = (request.session.session_key or '')[:64] if (hasattr(request, 'session') and request.session.session_key) else ''
    device_id, _ = resolve_or_create_device_id(request)
    meta = parse_device_metadata(request)

    user_session = UserSession.objects.filter(user=user, session_key=sk).first() if sk else None
    device_obj = (
        (user_session.device if user_session and user_session.device_id else None)
        or UserDevice.objects.filter(user=user, device_id=device_id).first()
    )
    login_ev = (
        LoginHistory.objects.filter(user=user, session_key=sk, outcome='success').order_by('-login_at').first()
        if sk
        else LoginHistory.objects.filter(user=user, outcome='success').order_by('-login_at').first()
    )
    eff_auth = (auth_method or (login_ev.auth_method if login_ev else '') or (user_session.auth_method if user_session else '') or 'password')[:32]

    eff_status = consent_status if consent_status in ('granted', 'denied', 'unavailable', 'timeout', 'skipped') else 'skipped'
    eff_perm = permission_state if permission_state in ('granted', 'denied', 'prompt', 'unsupported', 'unknown') else 'unknown'

    # Respect & persist explicit user consent choice on UserProfile
    now = timezone.now()
    if eff_status == 'granted':
        prof.location_consent_status = 'granted'
        prof.location_consent_updated_at = now
        if retain_precise is not None:
            prof.retain_precise_coordinates = bool(retain_precise)
        prof.save(update_fields=['location_consent_status', 'retain_precise_coordinates', 'location_consent_updated_at'])
    elif eff_status in ('denied', 'skipped'):
        if eff_status == 'denied' or eff_perm == 'denied':
            prof.location_consent_status = 'denied'
            prof.retain_precise_coordinates = False
            prof.location_consent_updated_at = now
            prof.save(update_fields=['location_consent_status', 'retain_precise_coordinates', 'location_consent_updated_at'])
            LoginLocation.objects.filter(user=user).update(
                precise_latitude=None,
                precise_longitude=None,
                precision_level='city_approx',
            )

    # If user did NOT grant permission, store status metadata ONLY — NEVER coordinates or IP fallback
    if eff_status != 'granted':
        if sk and eff_status == 'denied':
            existing_sk = LoginLocation.objects.filter(user=user, session_key=sk, consent_status='denied').first()
            if existing_sk:
                return existing_sk
        return LoginLocation.objects.create(
            user=user,
            login_event=login_ev,
            user_session=user_session,
            device=device_obj,
            session_key=sk,
            auth_method=eff_auth,
            device_category=meta['device_category'][:24],
            browser_name=meta['browser_name'][:64],
            os_name=meta['os_name'][:64],
            consent_status=eff_status,
            permission_state=eff_perm,
            precision_level='none',
        )

    ok_coords, lat, lon = validate_coordinates(latitude, longitude)
    if not ok_coords or lat is None or lon is None:
        return LoginLocation.objects.create(
            user=user,
            login_event=login_ev,
            user_session=user_session,
            device=device_obj,
            session_key=sk,
            auth_method=eff_auth,
            device_category=meta['device_category'][:24],
            browser_name=meta['browser_name'][:64],
            os_name=meta['os_name'][:64],
            consent_status='unavailable',
            permission_state=eff_perm,
            precision_level='none',
        )

    # Deduplicate same-session granted records cleanly on page reload unless an explicit on-demand refresh is requested
    if sk and not allow_refresh_same_session:
        same_sess = LoginLocation.objects.filter(user=user, session_key=sk, consent_status='granted').first()
        if same_sess:
            return same_sess

    # Reverse geocode via free OSM Nominatim (or fallback) using rounded city-level coords
    geo = reverse_geocode_coordinates(lat, lon)
    store_precise = bool(prof.retain_precise_coordinates)
    eff_tz = str(timezone_str or (user_session.timezone if user_session else '') or prof.timezone or '')[:64]
    if eff_tz and eff_tz != 'UTC' and prof.timezone != eff_tz:
        prof.timezone = eff_tz
        prof.save(update_fields=['timezone'])

    approx_lat = _quantize_decimal(lat, '0.01')
    approx_lon = _quantize_decimal(lon, '0.01')
    prec_lat = _quantize_decimal(lat, '0.000001') if store_precise else None
    prec_lon = _quantize_decimal(lon, '0.000001') if store_precise else None

    acc_val = None
    try:
        if accuracy_meters is not None:
            f_acc = float(accuracy_meters)
            if math.isfinite(f_acc) and 0.0 <= f_acc <= 500000.0:
                acc_val = round(f_acc, 1)
    except (TypeError, ValueError):
        acc_val = None

    cap_dt = now
    if captured_at_raw:
        try:
            if isinstance(captured_at_raw, (int, float)) or str(captured_at_raw).isdigit():
                ms = float(captured_at_raw)
                sec = ms / 1000.0 if ms > 1e11 else ms
                cap_dt = datetime.datetime.fromtimestamp(sec, tz=datetime.timezone.utc)
            else:
                parsed_dt = datetime.datetime.fromisoformat(str(captured_at_raw).replace('Z', '+00:00'))
                if parsed_dt.tzinfo is None:
                    parsed_dt = parsed_dt.replace(tzinfo=datetime.timezone.utc)
                cap_dt = parsed_dt
        except Exception:
            cap_dt = now

    # Unusual-location advisory comparison against previous granted location
    is_unusual = False
    unusual_reason = ''
    prev_granted = (
        LoginLocation.objects.filter(user=user, consent_status='granted')
        .exclude(approx_latitude__isnull=True)
        .order_by('-created_at')
        .first()
    )
    if prev_granted and prev_granted.approx_latitude is not None and prev_granted.approx_longitude is not None:
        dist_km = _haversine_km(
            float(prev_granted.approx_latitude),
            float(prev_granted.approx_longitude),
            float(approx_lat),
            float(approx_lon),
        )
        if prev_granted.country and geo['country'] and prev_granted.country.lower() != geo['country'].lower():
            is_unusual = True
            unusual_reason = f"New country shared: {geo['country']} (previously {prev_granted.country})"
        elif dist_km >= 300.0:
            is_unusual = True
            unusual_reason = f"Sign-in location ~{int(dist_km)} km from prior shared city ({prev_granted.city or prev_granted.country or 'previous region'})"

    rec = LoginLocation.objects.create(
        user=user,
        login_event=login_ev,
        user_session=user_session,
        device=device_obj,
        session_key=sk,
        auth_method=eff_auth,
        device_category=meta['device_category'][:24],
        browser_name=meta['browser_name'][:64],
        os_name=meta['os_name'][:64],
        consent_status='granted',
        permission_state='granted',
        precision_level='precise' if store_precise else 'city_approx',
        approx_latitude=approx_lat,
        approx_longitude=approx_lon,
        precise_latitude=prec_lat,
        precise_longitude=prec_lon,
        accuracy_meters=acc_val,
        city=geo['city'],
        district=geo['district'],
        state=geo['state'],
        country=geo['country'],
        country_code=geo['country_code'],
        postal_code=geo['postal_code'],
        display_location=geo['display_location'],
        timezone=eff_tz,
        geocode_provider=geo['provider'],
        is_unusual_location=is_unusual,
        unusual_reason=unusual_reason[:200],
        captured_at=cap_dt,
    )

    if is_unusual:
        _send_unusual_location_alert_throttled(request, user, rec)

    return rec


def resolve_user_location_context(
    user,
    *,
    session_key: str = '',
    browser_permission: str = '',
    max_age_hours: int = 24,
) -> dict[str, Any]:
    """
    Centralized User Location Context Service accessible to all NexusAI models and tools.
    Strictly verifies:
      1. Authenticated user & active UserProfile location_consent_status == 'granted'
      2. Current browser permission status is not 'denied'
      3. Session-preferring lookup with freshness check (`max_age_hours`) so old login
         records are never assumed to be the user's current physical location.
    Returns `internal_lat`/`internal_lon` for backend weather/OSM tools only, alongside
    minimal public city/state/country/timezone labels safe for AI model context.
    """
    if not user or not getattr(user, 'is_authenticated', False):
        return {
            'authorized': False,
            'reason': 'unauthenticated',
            'consent_status': 'unset',
            'can_prompt_browser': False,
        }

    prof, _ = UserProfile.objects.get_or_create(user=user)
    consent = (prof.location_consent_status or 'unset').strip().lower()
    perm_norm = (browser_permission or '').strip().lower()

    if perm_norm == 'denied':
        return {
            'authorized': False,
            'reason': 'browser_denied',
            'consent_status': 'denied',
            'can_prompt_browser': False,
        }

    if consent != 'granted':
        return {
            'authorized': False,
            'reason': f'consent_{consent}',
            'consent_status': consent,
            'can_prompt_browser': perm_norm != 'denied',
        }

    base_qs = LoginLocation.objects.filter(
        user=user,
        consent_status='granted',
        approx_latitude__isnull=False,
        approx_longitude__isnull=False,
    )
    loc = None
    same_session = False
    if session_key:
        loc = base_qs.filter(session_key=session_key).order_by('-captured_at', '-created_at').first()
        same_session = bool(loc)
    if not loc:
        loc = base_qs.order_by('-captured_at', '-created_at').first()

    if not loc:
        return {
            'authorized': False,
            'reason': 'no_coordinates_recorded',
            'consent_status': consent,
            'can_prompt_browser': perm_norm != 'denied',
        }

    ref_ts = loc.captured_at or loc.created_at
    age_hours = (timezone.now() - ref_ts).total_seconds() / 3600.0 if ref_ts else 9999.0
    if age_hours > float(max_age_hours):
        return {
            'authorized': False,
            'stale': True,
            'reason': 'stale',
            'consent_status': consent,
            'can_prompt_browser': perm_norm != 'denied',
            'stale_city': loc.city or loc.district or loc.state or '',
            'stale_captured_at': ref_ts.isoformat() if ref_ts else '',
        }

    lat_val = float(loc.precise_latitude if loc.precise_latitude is not None else loc.approx_latitude)
    lon_val = float(loc.precise_longitude if loc.precise_longitude is not None else loc.approx_longitude)
    place_lbl = loc.display_location or ', '.join(x for x in (loc.city or loc.district, loc.state, loc.country) if x)
    return {
        'authorized': True,
        'stale': False,
        'reason': 'authorized',
        'consent_status': consent,
        'same_session': same_session,
        'internal_lat': lat_val,
        'internal_lon': lon_val,
        'accuracy_meters': loc.accuracy_meters,
        'city': loc.city or loc.district or '',
        'district': loc.district or '',
        'state': loc.state or '',
        'country': loc.country or '',
        'country_code': loc.country_code or '',
        'timezone': loc.timezone or prof.timezone or 'UTC',
        'display_location': place_lbl,
        'captured_at': ref_ts.isoformat() if ref_ts else '',
        'can_prompt_browser': perm_norm != 'denied',
    }
