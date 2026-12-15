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

/**
 * Records sanitized behavioral navigation or feature usage events
 * ONLY when user has analytics_consent enabled.
 * Never logs keystrokes, prompts, file text, passwords, tokens, or webcam data.
 */
export async function trackEvent({
  user,
  category = 'navigation',
  action = 'page.view',
  path = window.location.pathname,
  feature = '',
  durationMs = 0,
  metadata = {},
} = {}) {
  if (!user || user.analytics_consent === false) return;
  try {
    await api('analytics/track/', 'POST', {
      category,
      action,
      path,
      feature: feature || inferFeatureFromPath(path),
      duration_ms: durationMs,
      metadata,
    });
  } catch {
    // Non-blocking telemetry should never interrupt user workflow
  }
}
