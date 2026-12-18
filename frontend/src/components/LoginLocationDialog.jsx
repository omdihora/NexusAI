import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Loader2, MapPin, ShieldCheck, X } from 'lucide-react';
import { api } from '../services/api';

export function markFreshLoginLocationPending(authMethod, userId = null) {
  try {
    if (authMethod) sessionStorage.setItem('nexus_fresh_login_method', authMethod);
    if (userId) sessionStorage.removeItem(`nexus_loc_handled_${userId}`);
  } catch {
    // ignore storage restriction
  }
}

export function clearLoginLocationSessionState() {
  try {
    sessionStorage.removeItem('nexus_fresh_login_method');
    for (let i = sessionStorage.length - 1; i >= 0; i -= 1) {
      const k = sessionStorage.key(i);
      if (k && k.startsWith('nexus_loc_handled_')) {
        sessionStorage.removeItem(k);
      }
    }
  } catch {
    // ignore
  }
}

export async function queryGeolocationPermission() {
  if (typeof navigator === 'undefined' || !navigator.geolocation) return 'unsupported';
  try {
    if (navigator.permissions && typeof navigator.permissions.query === 'function') {
      const status = await navigator.permissions.query({ name: 'geolocation' });
      return status?.state || 'prompt';
    }
  } catch {
    // Safari / older browsers fall back cleanly to prompt/unknown
  }
  return 'prompt';
}

export function getBrowserPositionOnce() {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject({ code: 0, kind: 'unavailable', message: 'Browser geolocation is not supported on this device.' });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracy_meters: pos.coords.accuracy,
          captured_at: pos.timestamp || Date.now(),
        });
      },
      (err) => {
        let kind = 'unavailable';
        if (err?.code === 1) kind = 'denied';
        else if (err?.code === 3) kind = 'timeout';
        reject({ code: err?.code, kind, message: err?.message || 'Unable to retrieve browser location.' });
      },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 120000 }
    );
  });
}

const LOCATION_QUERY_RE = /\b(weather|temperature|forecast|rain(?:ing|fall)?|humidity|aqi|air\s+quality|near\s+me|nearby|around\s+me|close\s+to\s+me|local\s+news|now\s+tell\s+me|tell\s+me\s+now|what\s+about\s+now|umbrella)\b/i;

export async function ensureOnDemandLocation(promptText, user, setUser) {
  const perm = await queryGeolocationPermission();
  if (!LOCATION_QUERY_RE.test(String(promptText || ''))) {
    return perm;
  }
  const consent = user?.location_consent_status || 'unset';
  if (perm === 'denied' && consent === 'granted') {
    await api('auth/location/', 'POST', {
      consent_status: 'denied',
      permission_state: 'denied',
    }).catch(() => {});
    if (typeof setUser === 'function') {
      setUser((prev) => (prev ? { ...prev, location_consent_status: 'denied', retain_precise_coordinates: false } : prev));
    }
    return 'denied';
  }
  if (perm === 'granted' && consent === 'granted') {
    try {
      const lastTs = Number(sessionStorage.getItem('nexus_loc_last_refresh') || '0');
      const staleMs = 15 * 60 * 1000;
      if (!lastTs || Date.now() - lastTs > staleMs) {
        const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
        const coords = await getBrowserPositionOnce();
        const res = await api('auth/location/', 'POST', {
          consent_status: 'granted',
          permission_state: 'granted',
          latitude: coords.latitude,
          longitude: coords.longitude,
          accuracy_meters: coords.accuracy_meters,
          captured_at: coords.captured_at,
          timezone: tz,
          refresh: true,
        });
        sessionStorage.setItem('nexus_loc_last_refresh', String(Date.now()));
        if (res?.location_consent_status && typeof setUser === 'function') {
          setUser((prev) => (prev ? { ...prev, location_consent_status: res.location_consent_status } : prev));
        }
      }
    } catch (err) {
      if (err?.kind === 'denied') {
        await api('auth/location/', 'POST', {
          consent_status: 'denied',
          permission_state: 'denied',
        }).catch(() => {});
        if (typeof setUser === 'function') {
          setUser((prev) => (prev ? { ...prev, location_consent_status: 'denied' } : prev));
        }
        return 'denied';
      }
    }
  }
  return perm;
}

export default function LoginLocationDialog({ user, onConsentSynced }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [savedPlace, setSavedPlace] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [retainPrecise, setRetainPrecise] = useState(Boolean(user?.retain_precise_coordinates));
  const [rememberChoice, setRememberChoice] = useState(false);
  const [permState, setPermState] = useState('prompt');
  const onConsentSyncedRef = useRef(onConsentSynced);
  onConsentSyncedRef.current = onConsentSynced;

  const userId = user?.id;
  const userConsent = user?.location_consent_status || 'unset';

  useEffect(() => {
    if (!userId) return undefined;
    let cancelled = false;

    const handledKey = `nexus_loc_handled_${userId}`;
    try {
      if (sessionStorage.getItem(handledKey) === '1') return undefined;
    } catch {
      return undefined;
    }

    const runCheck = async () => {
      const authMethod = (() => {
        try {
          return sessionStorage.getItem('nexus_fresh_login_method') || '';
        } catch {
          return '';
        }
      })();

      // Only run automatically right after an interactive login OR when consent has never been decided yet
      const hasFreshLogin = Boolean(authMethod);
      if (!hasFreshLogin && userConsent !== 'unset') {
        try {
          sessionStorage.setItem(handledKey, '1');
        } catch {
          // ignore
        }
        return;
      }

      if (userConsent === 'withdrawn') {
        try {
          sessionStorage.setItem(handledKey, '1');
        } catch {
          // ignore
        }
        return;
      }

      const detectedPerm = await queryGeolocationPermission();
      if (cancelled) return;
      setPermState(detectedPerm);

      if (detectedPerm === 'denied' || userConsent === 'denied') {
        try {
          sessionStorage.setItem(handledKey, '1');
          await api('auth/location/', 'POST', {
            consent_status: 'denied',
            permission_state: detectedPerm,
            auth_method: authMethod,
          });
        } catch {
          // non-blocking
        }
        return;
      }

      if (detectedPerm === 'unsupported') {
        try {
          sessionStorage.setItem(handledKey, '1');
          await api('auth/location/', 'POST', {
            consent_status: 'unavailable',
            permission_state: 'unsupported',
            auth_method: authMethod,
          });
        } catch {
          // non-blocking
        }
        return;
      }

      // If browser & user preference are BOTH already granted, capture once cleanly without interrupting
      if (detectedPerm === 'granted' && userConsent === 'granted') {
        try {
          const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
          const coords = await getBrowserPositionOnce();
          const res = await api('auth/location/', 'POST', {
            consent_status: 'granted',
            permission_state: 'granted',
            latitude: coords.latitude,
            longitude: coords.longitude,
            accuracy_meters: coords.accuracy_meters,
            captured_at: coords.captured_at,
            timezone: tz,
            auth_method: authMethod,
          });
          sessionStorage.setItem('nexus_loc_last_refresh', String(Date.now()));
          if (!cancelled && res?.location_consent_status) {
            onConsentSyncedRef.current?.(res);
          }
        } catch (err) {
          await api('auth/location/', 'POST', {
            consent_status: err?.kind || 'unavailable',
            permission_state: err?.kind === 'denied' ? 'denied' : 'granted',
            auth_method: authMethod,
          }).catch(() => {});
        } finally {
          try {
            sessionStorage.setItem(handledKey, '1');
          } catch {
            // ignore
          }
        }
        return;
      }

      // Otherwise show crisp white-theme permission dialog so user can allow device location
      setSavedPlace('');
      setErrorMsg('');
      setRetainPrecise(Boolean(user?.retain_precise_coordinates));
      setOpen(true);
    };

    runCheck();
    return () => {
      cancelled = true;
    };
  }, [userId, userConsent, user?.retain_precise_coordinates]);

  const finishSessionMark = () => {
    try {
      if (userId) sessionStorage.setItem(`nexus_loc_handled_${userId}`, '1');
      sessionStorage.removeItem('nexus_fresh_login_method');
    } catch {
      // ignore
    }
    setOpen(false);
  };

  const handleAllow = async () => {
    setBusy(true);
    setErrorMsg('');
    const authMethod = (() => {
      try {
        return sessionStorage.getItem('nexus_fresh_login_method') || '';
      } catch {
        return '';
      }
    })();

    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
      const coords = await getBrowserPositionOnce();
      const res = await api('auth/location/', 'POST', {
        consent_status: 'granted',
        permission_state: 'granted',
        latitude: coords.latitude,
        longitude: coords.longitude,
        accuracy_meters: coords.accuracy_meters,
        captured_at: coords.captured_at,
        retain_precise_coordinates: retainPrecise,
        timezone: tz,
        auth_method: authMethod,
      });
      sessionStorage.setItem('nexus_loc_last_refresh', String(Date.now()));
      onConsentSyncedRef.current?.(res);
      const place = res?.location?.display_location;
      if (place) {
        setSavedPlace(place);
        setTimeout(() => finishSessionMark(), 1100);
      } else {
        finishSessionMark();
      }
    } catch (err) {
      const kind = err?.kind || 'unavailable';
      const nextPerm = kind === 'denied' ? 'denied' : permState;
      await api('auth/location/', 'POST', {
        consent_status: kind,
        permission_state: nextPerm,
        auth_method: authMethod,
      }).catch(() => {});
      if (kind === 'denied') {
        onConsentSyncedRef.current?.({ location_consent_status: 'denied', retain_precise_coordinates: false });
        finishSessionMark();
      } else {
        setErrorMsg('Location could not be retrieved right now. You can continue normally without location.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleContinueWithout = async (forceSkipOnly = false) => {
    setBusy(true);
    const authMethod = (() => {
      try {
        return sessionStorage.getItem('nexus_fresh_login_method') || '';
      } catch {
        return '';
      }
    })();
    try {
      const statusToSend = !forceSkipOnly && rememberChoice ? 'denied' : 'skipped';
      const res = await api('auth/location/', 'POST', {
        consent_status: statusToSend,
        permission_state: permState,
        auth_method: authMethod,
      });
      onConsentSyncedRef.current?.(res);
    } catch {
      // allow login flow smoothly regardless
    } finally {
      setBusy(false);
      finishSessionMark();
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/30 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="nexus-loc-dialog-title"
    >
      <div className="w-full max-w-md rounded-2xl bg-white border border-[#E5E7EB] shadow-nexus-lg overflow-hidden text-[#111827]">
        <div className="px-5 py-4 border-b border-[#E5E7EB] bg-[#F8F9FC] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#F5F3FF] border border-[#DDD6FE] text-[#7C3AED] flex items-center justify-center shrink-0">
              <MapPin className="w-4.5 h-4.5" />
            </div>
            <div>
              <h2 id="nexus-loc-dialog-title" className="text-sm font-bold text-[#111827]">
                Sign-In Location Permission
              </h2>
              <p className="text-[11px] text-[#6B7280]">Optional security protection · You stay in control</p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => handleContinueWithout(true)}
            aria-label="Close and continue without location"
            className="p-1.5 rounded-lg text-[#6B7280] hover:text-[#111827] hover:bg-[#E5E7EB]/60 transition"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          <p className="text-[#374151] leading-relaxed">
            Allow location access on this device to record your approximate sign-in city (such as Ahmedabad or Surat) for account security and admin audit protection.
          </p>

          <div className="p-3 rounded-xl bg-[#F8F9FC] border border-[#E5E7EB] space-y-1.5 text-[11px] text-[#4B5563]">
            <div className="flex items-start gap-2">
              <ShieldCheck className="w-4 h-4 text-[#7C3AED] shrink-0 mt-0.5" />
              <span>By default, only <strong>approximate city-level coordinates</strong> are saved — never background GPS or location tracking after logout.</span>
            </div>
            <div className="flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <span>Reverse geocoding uses OpenStreetMap data. You can withdraw consent or delete location history anytime in Settings → Privacy.</span>
            </div>
          </div>

          <label className="flex items-start gap-2 text-[11px] text-[#4B5563] cursor-pointer">
            <input
              type="checkbox"
              checked={retainPrecise}
              onChange={(e) => setRetainPrecise(e.target.checked)}
              className="mt-0.5 accent-[#7C3AED]"
            />
            <span>Also allow retaining exact coordinates (optional — leave unchecked for city-level approximation only)</span>
          </label>

          <label className="flex items-start gap-2 text-[11px] text-[#6B7280] cursor-pointer">
            <input
              type="checkbox"
              checked={rememberChoice}
              onChange={(e) => setRememberChoice(e.target.checked)}
              className="mt-0.5 accent-[#7C3AED]"
            />
            <span>Remember "Continue Without Location" for future sign-ins if declined</span>
          </label>

          {savedPlace && (
            <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-medium flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>Sign-in location recorded: {savedPlace}</span>
            </div>
          )}

          {errorMsg && (
            <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-[11px]">
              {errorMsg}
            </div>
          )}

          <div className="flex flex-col-reverse sm:flex-row gap-2 pt-1">
            <button
              type="button"
              disabled={busy}
              onClick={() => handleContinueWithout(false)}
              className="flex-1 px-4 py-2.5 rounded-xl border border-[#E5E7EB] hover:border-[#D1D5DB] bg-white text-[#374151] font-semibold transition disabled:opacity-50"
            >
              Continue Without Location
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleAllow}
              className="flex-1 px-4 py-2.5 rounded-xl bg-[#7C3AED] hover:bg-[#6D28D9] text-white font-semibold inline-flex items-center justify-center gap-1.5 shadow-nexus-xs transition disabled:opacity-60"
            >
              {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <MapPin className="w-3.5 h-3.5" />}
              {busy ? 'Allow in device popup…' : 'Allow Location Access'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
