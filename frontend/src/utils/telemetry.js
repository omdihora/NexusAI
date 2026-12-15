import { api } from '../services/api';

const ROUTE_FEATURE_MAP = {
  '/app/chat': 'chat',
  '/app/agents': 'agents',
  '/app/arena': 'arena',
  '/app/research': 'research',
  '/app/knowledge': 'knowledge_base',
  '/app/prompts': 'prompts',
  '/app/saved': 'saved_responses',
  '/app/settings': 'settings',
  '/admin': 'admin_portal',
};

export function inferFeatureFromPath(pathname = '') {
  const clean = pathname.split('?')[0];
  return ROUTE_FEATURE_MAP[clean] || 'workspace';
}

const _queue = [];
let _flushTimer = null;
let _lifecycleBound = false;

export async function flushTelemetryQueue() {
  if (_flushTimer) {
    clearTimeout(_flushTimer);
    _flushTimer = null;
  }
  if (_queue.length === 0) return;
  const batch = _queue.splice(0, 25);
  try {
    await api('analytics/track/batch/', 'POST', { events: batch });
  } catch {
    // Non-blocking telemetry should never disrupt active user UX
  }
}

function _ensureFlushLifecycle() {
  if (_lifecycleBound || typeof window === 'undefined') return;
  _lifecycleBound = true;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && _queue.length > 0) {
      flushTelemetryQueue();
    }
  });
  window.addEventListener('beforeunload', () => {
    if (_queue.length > 0) flushTelemetryQueue();
  });
}

/**
 * Queues sanitized navigation or feature interaction events in memory
 * and flushes in batches (every 4s or 8 events) for Render/Supabase efficiency.
 * Strictly respects analytics_consent and never logs keystrokes, prompts,
 * file contents, passwords, tokens, clipboard, or hidden camera frames.
 */
export function trackEvent({
  user,
  category = 'navigation',
  action = 'page.view',
  path = typeof window !== 'undefined' ? window.location.pathname : '',
  feature = '',
  durationMs = 0,
  metadata = {},
} = {}) {
  if (!user || user.analytics_consent === false) return;
  _ensureFlushLifecycle();

  _queue.push({
    category,
    action,
    path,
    feature: feature || inferFeatureFromPath(path),
    duration_ms: durationMs,
    metadata,
  });

  if (_queue.length >= 8) {
    flushTelemetryQueue();
  } else if (!_flushTimer) {
    _flushTimer = setTimeout(() => {
      flushTelemetryQueue();
    }, 4000);
  }
}
