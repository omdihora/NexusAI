import axios from 'axios';

const API_ORIGIN = (import.meta.env.VITE_API_URL || '').trim().replace(/\/+$/, '');
const apiUrl = (path) => `${API_ORIGIN}${path}`;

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
    const method = (config.method || 'get').toLowerCase();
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
      return response;
    },
    async (error) => {
      const cfg = error?.config;
      const status = error?.response?.status;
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
      const msg =
        error?.response?.data?.error ||
        error?.response?.data?.detail ||
        error?.message ||
        'Request failed';
      return Promise.reject(new Error(msg));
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

export async function uploadFile(path, formData) {
  const tok = getCsrfToken() || (await fetchFreshCsrf());
  const res = await http.post(path, formData, {
    headers: {
      'Content-Type': 'multipart/form-data',
      ...(tok ? { 'X-CSRFToken': tok } : {}),
    },
  });
  return res.data;
}

export async function streamConversationMessage(conversationId, payload, handlers, signal) {
  const tok = getCsrfToken() || (await fetchFreshCsrf());
  const res = await fetch(apiUrl(`/api/v1/conversations/${conversationId}/stream/`), {
    method: 'POST',
    credentials: 'include',
    signal,
    headers: {
      'Content-Type': 'application/json',
      'X-CSRFToken': tok,
    },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    let errText = 'Streaming request failed';
    try {
      const j = await res.json();
      errText = j.error || j.detail || errText;
    } catch {
      // ignore non-JSON error
    }
    throw new Error(errText);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n\n');
    buffer = lines.pop() || '';
    for (const block of lines) {
      const dataLine = block.split('\n').find((l) => l.startsWith('data: '));
      if (!dataLine) continue;
      try {
        const evt = JSON.parse(dataLine.slice(6));
        if (evt.type === 'meta' && handlers.onMeta) handlers.onMeta(evt);
        if (evt.type === 'delta' && handlers.onDelta) handlers.onDelta(evt.delta);
        if (evt.type === 'done' && handlers.onDone) handlers.onDone(evt);
        if (evt.type === 'error') throw new Error(evt.error || 'Stream error');
      } catch (e) {
        if (e.message && !e.message.includes('JSON')) throw e;
      }
    }
  }
}
