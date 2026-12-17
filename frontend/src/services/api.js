import axios from 'axios';
import { getDeviceHeadersSync, syncDeviceIdFromServer } from '../utils/deviceMeta';

const API_ORIGIN = (import.meta.env.VITE_API_URL || '').trim().replace(/\/+$/, '');
const apiUrl = (path) => `${API_ORIGIN}${path}`;

export function resolveApiUrl(path) {
  if (!path) return '';
  if (/^https?:\/\//i.test(path) || path.startsWith('blob:') || path.startsWith('data:')) return path;
  return apiUrl(path.startsWith('/') ? path : `/${path}`);
}

function formatErrorValue(val) {
  if (!val) return '';
  if (typeof val === 'string') return val.trim();
  if (Array.isArray(val)) return val.map(formatErrorValue).filter(Boolean).join(' ');
  if (typeof val === 'object') {
    if (typeof val.message === 'string' && val.message.trim()) return val.message.trim();
    if (typeof val.detail === 'string' && val.detail.trim()) return val.detail.trim();
    if (typeof val.error === 'string' && val.error.trim()) return val.error.trim();
    const parts = Object.entries(val)
      .map(([k, v]) => {
        const s = formatErrorValue(v);
        return s ? `${k}: ${s}` : '';
      })
      .filter(Boolean);
    if (parts.length) return parts.join('; ');
    try {
      return JSON.stringify(val);
    } catch {
      return '';
    }
  }
  return String(val);
}

function extractApiError(error) {
  const status = error?.response?.status;
  const data = error?.response?.data;

  if (typeof data === 'string') {
    const trimmed = data.trim();
    if (trimmed.startsWith('<')) {
      if (import.meta.env.PROD && !API_ORIGIN) {
        return 'Backend API is unreachable from this Vercel frontend. Set VITE_API_URL in Vercel Environment Variables to your Render backend URL and redeploy.';
      }
      return `Backend returned an HTML error page (HTTP ${status || 'error'}). Check your backend server logs.`;
    }
    if (trimmed) return trimmed.slice(0, 300);
  }

  if (data && typeof data === 'object') {
    const inner = formatErrorValue(data.error) || formatErrorValue(data.detail) || formatErrorValue(data.message);
    if (inner) {
      if (import.meta.env.PROD && !API_ORIGIN && (status === 404 || status === 405 || data?.error?.code)) {
        return `${inner} — Also verify VITE_API_URL is set in Vercel to your Render backend URL and redeploy.`;
      }
      return inner;
    }
    const flattened = formatErrorValue(data);
    if (flattened) return flattened;
  }

  if (error?.message === 'Network Error') {
    const target = API_ORIGIN || (typeof window !== 'undefined' ? window.location.origin : 'backend');
    return `Cannot reach backend server (${target}). If on Render free tier, wait 30–50s for wake-up and Retry; otherwise verify VITE_API_URL and FRONTEND_URL.`;
  }
  return typeof error?.message === 'string' && error.message ? error.message : 'Request failed';
}

let csrfToken = '';

function readCookie(name) {
  if (typeof document === 'undefined') return '';
  const match = document.cookie.match(new RegExp('(?:^|; )' + name + '=([^;]*)'));
  return match ? decodeURIComponent(match[1]) : '';
}

export function setCsrfToken(token) {
  if (token) csrfToken = token;
}

export function getCsrfToken() {
  return csrfToken || readCookie('csrftoken');
}

async function fetchFreshCsrf() {
  const res = await axios.get(apiUrl('/api/v1/auth/bootstrap/'), { withCredentials: true });
  if (res?.data?.csrf) {
    csrfToken = res.data.csrf;
  }
  return getCsrfToken();
}

function attachInterceptors(instance) {
  instance.interceptors.request.use(async (config) => {
    if (typeof FormData !== 'undefined' && config.data instanceof FormData) {
      if (config.headers?.delete) {
        config.headers.delete('Content-Type');
      } else if (config.headers) {
        delete config.headers['Content-Type'];
      }
    }
    const method = (config.method || 'get').toLowerCase();
    const devHeaders = getDeviceHeadersSync();
    Object.entries(devHeaders).forEach(([k, v]) => {
      if (v) config.headers[k] = v;
    });
    if (['post', 'put', 'patch', 'delete'].includes(method)) {
      let tok = getCsrfToken();
      if (!tok && !String(config.url || '').includes('auth/bootstrap')) {
        try {
          tok = await fetchFreshCsrf();
        } catch {
          // proceed and let server respond
        }
      }
      if (tok) {
        config.headers['X-CSRFToken'] = tok;
      }
    }
    return config;
  });

  instance.interceptors.response.use(
    (response) => {
      if (response?.data?.csrf) {
        csrfToken = response.data.csrf;
      }
      if (response?.data?.device_id) {
        syncDeviceIdFromServer(response.data.device_id);
      }
      return response;
    },
    async (error) => {
      const cfg = error?.config;
      const status = error?.response?.status;
      const method = (cfg?.method || 'get').toLowerCase();
      if (!error?.response && error?.message === 'Network Error' && method === 'get' && cfg && !cfg._netRetried) {
        cfg._netRetried = true;
        await new Promise((r) => setTimeout(r, 2500));
        return instance.request(cfg);
      }
      const detail = String(error?.response?.data?.detail || error?.response?.data?.error || '');
      if (status === 403 && detail.toLowerCase().includes('csrf') && cfg && !cfg._csrfRetried) {
        cfg._csrfRetried = true;
        try {
          const fresh = await fetchFreshCsrf();
          if (fresh) {
            cfg.headers['X-CSRFToken'] = fresh;
            return instance.request(cfg);
          }
        } catch {
          // fall through to formatted error
        }
      }
      return Promise.reject(new Error(extractApiError(error)));
    }
  );
}

export const rootHttp = axios.create({
  baseURL: API_ORIGIN || '/',
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
});

export const http = axios.create({
  baseURL: apiUrl('/api/v1/'),
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
});

attachInterceptors(rootHttp);
attachInterceptors(http);

export async function api(path, method = 'GET', data = undefined) {
  const res = await http.request({
    url: path,
    method,
    data,
  });
  return res.data;
}

export async function uploadFile(path, formData, onProgress = null) {
  const tok = getCsrfToken() || (await fetchFreshCsrf());
  const res = await http.post(path, formData, {
    timeout: 90000,
    headers: {
      ...(tok ? { 'X-CSRFToken': tok } : {}),
    },
    onUploadProgress: (evt) => {
      if (onProgress && evt.total) {
        onProgress(Math.min(99, Math.round((evt.loaded / evt.total) * 100)));
      }
    },
  });
  if (onProgress) onProgress(100);
  return res.data;
}

export async function streamConversationMessage(conversationId, payload, handlers, signal) {
  const sendStream = async (tok) => {
    try {
      return await fetch(apiUrl(`/api/v1/conversations/${conversationId}/stream/`), {
        method: 'POST',
        credentials: 'include',
        signal,
        headers: {
          'Content-Type': 'application/json',
          ...(tok ? { 'X-CSRFToken': tok } : {}),
        },
        body: JSON.stringify(payload),
      });
    } catch (err) {
      if (err?.name === 'AbortError') throw err;
      return null;
    }
  };

  let tok = getCsrfToken() || (await fetchFreshCsrf());
  let res = await sendStream(tok);
  if (!res) {
    // Retry once after waking /health/, then fall back gracefully to non-streaming chat POST
    await new Promise((r) => setTimeout(r, 1500));
    await fetch(apiUrl('/health/'), { credentials: 'include', signal }).catch(() => null);
    tok = getCsrfToken() || (await fetchFreshCsrf().catch(() => tok));
    res = await sendStream(tok);
  }
  if (!res) {
    try {
      const data = await api(`conversations/${conversationId}/`, 'POST', payload);
      if (handlers.onMeta && data?.routing_info) {
        handlers.onMeta({
          provider: data.routing_info.provider || 'auto',
          model: data.routing_info.model_id || data.model || '',
          routing_info: data.routing_info,
        });
      }
      if (handlers.onDone && data?.user_message && data?.assistant_message) {
        handlers.onDone({
          type: 'done',
          user_message: data.user_message,
          assistant_message: data.assistant_message,
        });
      }
      return;
    } catch (fallbackErr) {
      const target = API_ORIGIN || (typeof window !== 'undefined' ? window.location.origin : 'backend');
      throw new Error(
        fallbackErr?.message || `Cannot reach backend stream (${target}). Wait briefly for Render wake-up and Retry.`
      );
    }
  }
  if (res.status === 403) {
    const bodyText = await res.clone().text().catch(() => '');
    if (bodyText.toLowerCase().includes('csrf')) {
      tok = await fetchFreshCsrf();
      res = await sendStream(tok);
    }
  }

  if (!res.ok) {
    let errText = `Streaming request failed (HTTP ${res.status})`;
    try {
      const txt = await res.text();
      try {
        const j = JSON.parse(txt);
        errText = extractApiError({ response: { status: res.status, data: j } });
      } catch {
        errText = extractApiError({ response: { status: res.status, data: txt } });
      }
    } catch {
      // keep fallback error
    }
    throw new Error(errText);
  }

  const processBlocks = (blocks) => {
    for (const block of blocks) {
      const dataLine = block.split('\n').find((l) => l.startsWith('data: '));
      if (!dataLine) continue;
      try {
        const evt = JSON.parse(dataLine.slice(6));
        if (evt.type === 'status' && handlers.onStatus) handlers.onStatus(evt);
        if (evt.type === 'meta' && handlers.onMeta) handlers.onMeta(evt);
        if (evt.type === 'delta' && handlers.onDelta) handlers.onDelta(evt.delta);
        if (evt.type === 'done' && handlers.onDone) handlers.onDone(evt);
        if (evt.type === 'error') throw new Error(evt.error || 'Stream error');
      } catch (e) {
        if (e.message && !e.message.includes('JSON')) throw e;
      }
    }
  };

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      buffer += decoder.decode();
      if (buffer.trim()) {
        processBlocks(buffer.split('\n\n'));
      }
      break;
    }
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n\n');
    buffer = lines.pop() || '';
    processBlocks(lines);
  }
}
