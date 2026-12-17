import { UAParser } from 'ua-parser-js';

const STORAGE_KEY = 'nexus_device_id_v1';
let cachedHints = null;
let hintsPrimed = false;

function randomUrlSafeToken(byteLen = 24) {
  try {
    const buf = new Uint8Array(byteLen);
    crypto.getRandomValues(buf);
    let bin = '';
    for (let i = 0; i < buf.length; i += 1) {
      bin += String.fromCharCode(buf[i]);
    }
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  } catch {
    return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 18)}`;
  }
}

export function getOrCreateDeviceId() {
  try {
    const existing = localStorage.getItem(STORAGE_KEY);
    if (existing && /^[A-Za-z0-9_-]{16,64}$/.test(existing)) {
      return existing;
    }
    const created = randomUrlSafeToken(24);
    localStorage.setItem(STORAGE_KEY, created);
    return created;
  } catch {
    return '';
  }
}

export function syncDeviceIdFromServer(serverId) {
  if (!serverId || !/^[A-Za-z0-9_-]{16,64}$/.test(String(serverId))) return;
  try {
    const existing = localStorage.getItem(STORAGE_KEY);
    if (!existing) {
      localStorage.setItem(STORAGE_KEY, String(serverId));
    }
  } catch {
    // ignore storage restriction
  }
}

export async function primeHighEntropyHints() {
  if (hintsPrimed) return cachedHints;
  hintsPrimed = true;
  try {
    const uad = navigator?.userAgentData;
    if (uad && typeof uad.getHighEntropyValues === 'function') {
      const vals = await uad.getHighEntropyValues([
        'model',
        'platform',
        'platformVersion',
        'uaFullVersion',
        'architecture',
      ]);
      cachedHints = {
        mobile: Boolean(uad.mobile),
        platform: vals.platform || uad.platform || '',
        platformVersion: vals.platformVersion || '',
        model: vals.model || '',
        uaFullVersion: vals.uaFullVersion || '',
        architecture: vals.architecture || '',
      };
    }
  } catch {
    // browser denied high-entropy hints; fall back cleanly to standard UA / server CH
  }
  return cachedHints;
}

export function collectDeviceMetadata() {
  const parser = new UAParser(typeof navigator !== 'undefined' ? navigator.userAgent : '');
  const res = parser.getResult();

  const devTypeRaw = (res.device?.type || '').toLowerCase();
  let device_category = 'Desktop';
  if (devTypeRaw === 'mobile') device_category = 'Mobile';
  else if (devTypeRaw === 'tablet') device_category = 'Tablet';
  else if (cachedHints?.mobile) device_category = 'Mobile';

  const screen_resolution =
    typeof window !== 'undefined' && window.screen?.width && window.screen?.height
      ? `${window.screen.width}x${window.screen.height}`
      : 'Not Available';

  let timezone = 'UTC';
  try {
    timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    timezone = 'UTC';
  }

  return {
    device_id: getOrCreateDeviceId(),
    device_category,
    device_brand: res.device?.vendor || 'Not Available',
    device_model: cachedHints?.model || res.device?.model || 'Not Available',
    os_name: cachedHints?.platform || res.os?.name || 'Unknown',
    os_version: cachedHints?.platformVersion || res.os?.version || 'Not Available',
    browser_name: res.browser?.name || 'Unknown',
    browser_version: cachedHints?.uaFullVersion || res.browser?.version || 'Not Available',
    screen_resolution,
    browser_language: typeof navigator !== 'undefined' ? navigator.language || 'Unknown' : 'Unknown',
    timezone,
    client_hints: cachedHints || {},
  };
}

export function getDeviceHeadersSync() {
  const did = getOrCreateDeviceId();
  const headers = {};
  if (did) headers['X-Nexus-Device-Id'] = did;
  try {
    const meta = collectDeviceMetadata();
    const serialized = JSON.stringify(meta);
    if (serialized.length <= 1900) {
      headers['X-Nexus-Device-Meta'] = serialized;
    }
  } catch {
    // non-fatal
  }
  return headers;
}
