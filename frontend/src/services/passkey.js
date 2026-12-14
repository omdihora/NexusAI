import {
  browserSupportsWebAuthn,
  browserSupportsWebAuthnAutofill,
  startAuthentication,
  startRegistration,
  WebAuthnAbortService,
} from '@simplewebauthn/browser';
import { rootHttp, setCsrfToken } from './api';

export function supportsWebAuthn() {
  return browserSupportsWebAuthn();
}

export async function supportsConditionalAutofill() {
  try {
    return await browserSupportsWebAuthnAutofill();
  } catch {
    return false;
  }
}

export function cancelPasskeyCeremony() {
  try {
    WebAuthnAbortService.cancelCeremony();
  } catch {
    // ignore
  }
}

export function formatPasskeyError(err) {
  const name = err?.name || '';
  const msg = err?.message || 'Biometric authentication failed.';
  if (name === 'NotAllowedError') {
    return 'Biometric prompt was cancelled or timed out. You can try again or sign in with password.';
  }
  if (name === 'InvalidStateError') {
    return 'This device already has a passkey registered for your account.';
  }
  if (name === 'NotSupportedError' || name === 'SecurityError') {
    return 'WebAuthn passkeys are unavailable on this browser or origin.';
  }
  return msg;
}

export async function registerPasskey({ deviceName = 'My Device', password = '' } = {}) {
  const { data: options } = await rootHttp.post('/api/auth/passkey/register/options/', {
    device_name: deviceName,
    ...(password ? { password } : {}),
  });

  const credential = await startRegistration({ optionsJSON: options });

  const { data } = await rootHttp.post('/api/auth/passkey/register/verify/', {
    credential,
    device_name: deviceName,
  });

  return data;
}

export async function loginWithPasskey({ email = '', useBrowserAutofill = false } = {}) {
  const { data: options } = await rootHttp.post('/api/auth/passkey/login/options/', {
    ...(email ? { email } : {}),
  });

  const credential = await startAuthentication({
    optionsJSON: options,
    useBrowserAutofill,
  });

  const { data } = await rootHttp.post('/api/auth/passkey/login/verify/', credential);
  if (data?.csrf) setCsrfToken(data.csrf);
  return data;
}

export async function listPasskeys() {
  const { data } = await rootHttp.get('/api/auth/passkey/devices/');
  return data;
}

export async function renamePasskey(id, deviceName, password = '') {
  const { data } = await rootHttp.patch(`/api/auth/passkey/devices/${id}/`, {
    device_name: deviceName,
    ...(password ? { password } : {}),
  });
  return data;
}

export async function deletePasskey(id, password = '') {
  await rootHttp.delete(`/api/auth/passkey/devices/${id}/`, {
    data: password ? { password } : {},
  });
}
