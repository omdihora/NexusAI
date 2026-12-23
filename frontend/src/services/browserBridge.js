// NexusAI — External Browser Automation Bridge, Website Registry & Command Router
// Communicates strictly via allowlisted structured actions with the Manifest V3 extension.

import { correctTranscript } from './wisprCorrection.js';

export const WEBSITE_REGISTRY = {
  youtube: 'https://www.youtube.com/',
  google: 'https://www.google.com/',
  gmail: 'https://mail.google.com/',
  github: 'https://github.com/',
  linkedin: 'https://www.linkedin.com/',
  instagram: 'https://www.instagram.com/',
  'whatsapp web': 'https://web.whatsapp.com/',
  whatsapp: 'https://web.whatsapp.com/',
  'google maps': 'https://maps.google.com/',
  maps: 'https://maps.google.com/',
  'google drive': 'https://drive.google.com/',
  drive: 'https://drive.google.com/',
  'google calendar': 'https://calendar.google.com/',
  calendar: 'https://calendar.google.com/',
  spotify: 'https://open.spotify.com/',
  netflix: 'https://www.netflix.com/',
  amazon: 'https://www.amazon.in/',
  flipkart: 'https://www.flipkart.com/',
  chatgpt: 'https://chatgpt.com/',
  claude: 'https://claude.ai/',
  gemini: 'https://gemini.google.com/',
  'stack overflow': 'https://stackoverflow.com/',
  stackoverflow: 'https://stackoverflow.com/',
  kaggle: 'https://www.kaggle.com/',
  leetcode: 'https://leetcode.com/',
  hackerrank: 'https://www.hackerrank.com/',
  vercel: 'https://vercel.com/',
  render: 'https://dashboard.render.com/',
  supabase: 'https://supabase.com/dashboard/',
};

const EXT_ID_KEY = 'nexus.browser.extensionId';
const PREFS_KEY = 'nexus.browser.prefs';

export function getExtensionId() {
  try {
    return (localStorage.getItem(EXT_ID_KEY) || '').trim();
  } catch {
    return '';
  }
}

export function setExtensionId(id) {
  try {
    localStorage.setItem(EXT_ID_KEY, String(id || '').trim());
  } catch {}
}

export function getBrowserPrefs() {
  try {
    const raw = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}');
    return {
      externalEnabled: raw.externalEnabled !== false,
      mediaEnabled: raw.mediaEnabled !== false,
      backgroundListening: Boolean(raw.backgroundListening),
    };
  } catch {
    return { externalEnabled: true, mediaEnabled: true, backgroundListening: false };
  }
}

export function setBrowserPrefs(next) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(next));
  } catch {}
}

function shortcutsKey(userId) {
  return `nexus.browser.shortcuts.${userId || 'anon'}`;
}

export function isSafeHttpUrl(raw) {
  try {
    const u = new URL(String(raw || '').trim());
    if (u.protocol === 'https:') return true;
    if (u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1')) return true;
    return false;
  } catch {
    return false;
  }
}

export function getCustomShortcuts(userId) {
  try {
    const data = JSON.parse(localStorage.getItem(shortcutsKey(userId)) || '{}');
    return data && typeof data === 'object' ? data : {};
  } catch {
    return {};
  }
}

export function saveCustomShortcut(userId, trigger, url) {
  const cleanName = String(trigger || '').trim().toLowerCase();
  const cleanUrl = String(url || '').trim();
  if (!cleanName || !isSafeHttpUrl(cleanUrl)) {
    throw new Error('Provide a shortcut name and a valid https:// URL (or localhost).');
  }
  const all = { ...getCustomShortcuts(userId), [cleanName]: cleanUrl };
  localStorage.setItem(shortcutsKey(userId), JSON.stringify(all));
  return all;
}

export function deleteCustomShortcut(userId, trigger) {
  const all = { ...getCustomShortcuts(userId) };
  delete all[String(trigger || '').trim().toLowerCase()];
  localStorage.setItem(shortcutsKey(userId), JSON.stringify(all));
  return all;
}

function resolveSiteUrl(name, userId) {
  const clean = String(name || '').trim().toLowerCase().replace(/^(?:my|the)\s+/, '');
  const custom = getCustomShortcuts(userId);
  if (custom[clean]) return { name: clean, url: custom[clean] };
  if (WEBSITE_REGISTRY[clean]) return { name: clean, url: WEBSITE_REGISTRY[clean] };
  for (const [key, url] of Object.entries(custom)) {
    if (clean.includes(key)) return { name: key, url };
  }
  for (const [key, url] of Object.entries(WEBSITE_REGISTRY)) {
    if (clean.includes(key)) return { name: key, url };
  }
  return null;
}

function buildSearchResult(engine, query) {
  const clean = String(query || '')
    .trim()
    .replace(/^(?:for|about)\s+/i, '')
    .replace(/\s+(?:please|for me|right now|now)$/i, '')
    .replace(/[.?!]+$/, '')
    .trim();
  if (!clean) return null;
  const enc = encodeURIComponent(clean);
  if (engine === 'youtube') {
    return {
      category: 'WEB_SEARCH',
      action: { type: 'SEARCH_YOUTUBE', query: clean, newTab: true },
      label: `Searching YouTube for ${clean}.`,
      fallbackUrl: `https://www.youtube.com/results?search_query=${enc}`,
    };
  }
  if (engine === 'github') {
    return {
      category: 'WEB_SEARCH',
      action: { type: 'SEARCH_GITHUB', query: clean, newTab: true },
      label: `Searching GitHub for ${clean}.`,
      fallbackUrl: `https://github.com/search?q=${enc}`,
    };
  }
  if (engine === 'maps') {
    return {
      category: 'WEB_SEARCH',
      action: { type: 'SEARCH_MAPS', query: clean, newTab: true },
      label: `Searching Google Maps for ${clean}.`,
      fallbackUrl: `https://www.google.com/maps/search/${enc}`,
    };
  }
  return {
    category: 'WEB_SEARCH',
    action: { type: 'SEARCH_GOOGLE', query: clean, newTab: true },
    label: `Searching Google for ${clean}.`,
    fallbackUrl: `https://www.google.com/search?q=${enc}`,
  };
}

function stripPolitePrefix(text) {
  return String(text || '')
    .trim()
    .replace(/^(?:hey\s+nexus|hi\s+nexus|nexus|ok\s+nexus|okay\s+nexus)[,\s]+/i, '')
    .replace(/^(?:can\s+you|could\s+you|would\s+you|please|kindly|go\s+ahead\s+and)\s+(?:please\s+)?/i, '')
    .replace(/^(?:please|kindly)\s+/i, '')
    .replace(/[.?!]+$/, '')
    .trim();
}

function parseSearchCommand(raw) {
  const text = stripPolitePrefix(raw);
  if (!text) return null;

  // Multi-step combos: "open YouTube and search (for) X", "open Google and search X", etc.
  const combo = text.match(/^(?:open|go\s+to|launch|visit)\s+(?:a\s+new\s+tab\s+(?:and\s+)?open\s+)?(youtube|google\s+maps|maps|github|google)\s+(?:and\s+)?(?:search|find|look\s+up|play)\s+(?:for\s+)?(.+)$/i);
  if (combo) {
    const site = combo[1].toLowerCase().includes('youtube') ? 'youtube'
      : combo[1].toLowerCase().includes('github') ? 'github'
      : combo[1].toLowerCase().includes('maps') ? 'maps'
      : 'google';
    return buildSearchResult(site, combo[2]);
  }

  // YouTube: "search youtube (for) X", "search on/in youtube (for) X", "search X on/in youtube",
  // "youtube search (for) X", "find X on youtube", "play X on youtube", "look up X on youtube"
  const ytPrefix = text.match(/^(?:search|find|look\s+up|lookup|play|watch)\s+(?:on\s+|in\s+)?youtube\s+(?:for\s+)?(.+)$/i)
    || text.match(/^youtube\s+(?:search|find|play)\s+(?:for\s+)?(.+)$/i)
    || text.match(/^youtube\s*[:\-]\s*(.+)$/i);
  if (ytPrefix) return buildSearchResult('youtube', ytPrefix[1]);

  const ytSuffix = text.match(/^(?:search|find|look\s+up|lookup|play|watch)\s+(?:for\s+)?(.+?)\s+(?:on|in)\s+youtube$/i);
  if (ytSuffix) return buildSearchResult('youtube', ytSuffix[1]);

  // GitHub
  const ghPrefix = text.match(/^(?:search|find|look\s+up|lookup)\s+(?:on\s+|in\s+)?github\s+(?:for\s+)?(.+)$/i)
    || text.match(/^github\s+search\s+(?:for\s+)?(.+)$/i);
  if (ghPrefix) return buildSearchResult('github', ghPrefix[1]);

  const ghSuffix = text.match(/^(?:search|find|look\s+up|lookup)\s+(?:for\s+)?(.+?)\s+(?:on|in)\s+github$/i);
  if (ghSuffix) return buildSearchResult('github', ghSuffix[1]);

  // Google Maps
  const mapsPrefix = text.match(/^(?:search|find|look\s+up|lookup|locate)\s+(?:on\s+|in\s+)?(?:google\s+)?maps\s+(?:for\s+)?(.+)$/i)
    || text.match(/^(?:google\s+)?maps\s+search\s+(?:for\s+)?(.+)$/i);
  if (mapsPrefix) return buildSearchResult('maps', mapsPrefix[1]);

  const mapsSuffix = text.match(/^(?:search|find|look\s+up|lookup|locate)\s+(?:for\s+)?(.+?)\s+(?:on|in)\s+(?:google\s+)?maps$/i);
  if (mapsSuffix) return buildSearchResult('maps', mapsSuffix[1]);

  // Google: "google X", "search google (for) X", "search on/in google (for) X", "search X on/in google", "search web for X"
  const gPrefix = text.match(/^google\s+(?:for\s+)?(.+)$/i)
    || text.match(/^(?:search|find|look\s+up|lookup)\s+(?:on\s+|in\s+)?(?:google|the\s+web|web|internet)\s+(?:for\s+)?(.+)$/i);
  if (gPrefix) return buildSearchResult('google', gPrefix[1]);

  const gSuffix = text.match(/^(?:search|find|look\s+up|lookup)\s+(?:for\s+)?(.+?)\s+(?:on|in)\s+(?:google|the\s+web|web|internet)$/i);
  if (gSuffix) return buildSearchResult('google', gSuffix[1]);

  // Generic explicit search intent: "search for X" (defaults to Google)
  const genericSearch = text.match(/^search\s+(?:for\s+)(.+)$/i);
  if (genericSearch) return buildSearchResult('google', genericSearch[1]);

  return null;
}

function parseSingleClause(clause, userId) {
  const raw = stripPolitePrefix(clause);
  const low = raw.toLowerCase();
  if (!low) return null;

  // Return to NexusAI
  if (/\b(?:switch\s+back|return|go\s+back)\s+to\s+nexus(?:ai)?\b/.test(low)) {
    return { category: 'BROWSER_CONTROL', action: { type: 'RETURN_TO_NEXUS' }, label: 'Returning to NexusAI.' };
  }

  // Search commands first (before generic "open X" so "search youtube for X" never falls through)
  const searchMatch = parseSearchCommand(raw);
  if (searchMatch) return searchMatch;

  // Browser navigation / scroll / zoom / tabs
  if (/\bopen\s+(?:a\s+)?new\s+(?:browser\s+)?window\b/.test(low)) {
    return { category: 'BROWSER_CONTROL', action: { type: 'OPEN_WINDOW' }, label: 'Opening a new browser window.' };
  }
  if (/\b(?:open\s+(?:a\s+)?new\s+tab|open\s+another\s+tab)\b/.test(low) && !/\byoutube|gmail|github|google|maps\b/.test(low)) {
    return { category: 'BROWSER_CONTROL', action: { type: 'OPEN_NEW_TAB' }, label: 'Opening a new tab.' };
  }
  if (/\breopen\s+(?:the\s+)?(?:last|recently)?\s*closed\s+tab\b/.test(low)) {
    return { category: 'BROWSER_CONTROL', action: { type: 'REOPEN_CLOSED_TAB' }, label: 'Reopening closed tab.' };
  }
  if (/\b(?:refresh|reload)\s+(?:this\s+)?(?:page|tab)\b/.test(low)) {
    return { category: 'BROWSER_CONTROL', action: { type: 'REFRESH' }, label: 'Refreshing page.' };
  }
  if (/\b(?:navigate|go)\s+back\b/.test(low)) {
    return { category: 'BROWSER_CONTROL', action: { type: 'GO_BACK' }, label: 'Going back.' };
  }
  if (/\b(?:navigate|go)\s+forward\b/.test(low)) {
    return { category: 'BROWSER_CONTROL', action: { type: 'GO_FORWARD' }, label: 'Going forward.' };
  }
  if (/\bscroll\s+(?:to\s+(?:the\s+)?)?(top|bottom|up|down)\b/.test(low)) {
    const dir = low.match(/\b(top|bottom|up|down)\b/)[1];
    return { category: 'BROWSER_CONTROL', action: { type: 'SCROLL', direction: dir }, label: `Scrolling ${dir}.` };
  }
  if (/\bzoom\s+(in|out)\b/.test(low)) {
    const dir = low.match(/\b(in|out)\b/)[1];
    return { category: 'BROWSER_CONTROL', action: { type: 'ZOOM', direction: dir }, label: `Zooming ${dir}.` };
  }

  // Media control
  if (/\b(?:play\s+the\s+first\s+video|open\s+first\s+video)\b/.test(low)) {
    return { category: 'MEDIA_CONTROL', action: { type: 'MEDIA_CONTROL', command: 'play_first_video' }, label: 'Playing the first video.' };
  }
  if (/\b(?:pause\s+(?:the\s+)?video|pause\s+playback)\b/.test(low)) {
    return { category: 'MEDIA_CONTROL', action: { type: 'MEDIA_CONTROL', command: 'pause' }, label: 'Pausing video.' };
  }
  if (/\b(?:resume|play)\s+(?:the\s+)?video\b/.test(low)) {
    return { category: 'MEDIA_CONTROL', action: { type: 'MEDIA_CONTROL', command: 'play' }, label: 'Playing video.' };
  }
  if (/\bunmute\b/.test(low)) {
    return { category: 'MEDIA_CONTROL', action: { type: 'MEDIA_CONTROL', command: 'unmute' }, label: 'Unmuting video.' };
  }
  if (/\bmute\b/.test(low)) {
    return { category: 'MEDIA_CONTROL', action: { type: 'MEDIA_CONTROL', command: 'mute' }, label: 'Muting video.' };
  }
  if (/\b(?:increase|raise|turn\s+up)\s+(?:the\s+)?volume\b/.test(low)) {
    return { category: 'MEDIA_CONTROL', action: { type: 'MEDIA_CONTROL', command: 'volume_up' }, label: 'Increasing volume.' };
  }
  if (/\b(?:decrease|lower|turn\s+down)\s+(?:the\s+)?volume\b/.test(low)) {
    return { category: 'MEDIA_CONTROL', action: { type: 'MEDIA_CONTROL', command: 'volume_down' }, label: 'Decreasing volume.' };
  }
  if (/\b(?:forward|skip)\s+(?:10\s*seconds?|ahead)\b/.test(low)) {
    return { category: 'MEDIA_CONTROL', action: { type: 'MEDIA_CONTROL', command: 'forward_10' }, label: 'Skipping forward 10 seconds.' };
  }
  if (/\b(?:backward|rewind|back)\s+10\s*seconds?\b/.test(low)) {
    return { category: 'MEDIA_CONTROL', action: { type: 'MEDIA_CONTROL', command: 'backward_10' }, label: 'Rewinding 10 seconds.' };
  }

  // Open website (from registry or custom shortcuts)
  const mOpen = raw.match(/(?:open|go\s+to|take\s+me\s+to|launch|visit)\s+(?:a\s+new\s+tab\s+(?:and\s+open|with)\s+)?(.+?)(?:\s+in\s+(?:a\s+)?(?:new|another)\s+tab)?$/i);
  if (mOpen) {
    const site = resolveSiteUrl(mOpen[1], userId);
    if (site) {
      return {
        category: 'EXTERNAL_WEBSITE',
        action: { type: 'OPEN_WEBSITE', url: site.url, newTab: true },
        label: `Opening ${site.name}.`,
        fallbackUrl: site.url,
      };
    }
  }

  // Switch to open tab
  const mSw = raw.match(/switch\s+(?:to|tab\s+to)\s+(.+)$/i);
  if (mSw) {
    return { category: 'BROWSER_CONTROL', action: { type: 'SWITCH_TAB', query: mSw[1].trim() }, label: `Switching to ${mSw[1].trim()}.` };
  }

  return null;
}

export function parseBrowserCommand(transcript, userId) {
  const fixed = correctTranscript(transcript, userId).corrected;
  const raw = stripPolitePrefix(fixed);
  if (!raw) return null;

  // Match whole search commands first so "search youtube for tom and jerry" doesn't split on "and"
  const wholeSearch = parseSearchCommand(raw);
  if (wholeSearch) {
    return {
      category: wholeSearch.category,
      actions: [wholeSearch.action],
      label: wholeSearch.label,
      fallbackUrl: wholeSearch.fallbackUrl || null,
    };
  }

  const parts = raw.split(/\s+(?:and\s+then|then|and)\s+/i).filter(Boolean);
  const parsed = parts.map((p) => parseSingleClause(p, userId)).filter(Boolean);
  if (!parsed.length) return null;

  return {
    category: parsed.length > 1 ? 'MULTI_STEP_ACTION' : parsed[0].category,
    actions: parsed.map((p) => p.action),
    label: parsed.map((p) => p.label).join(' '),
    fallbackUrl: parsed.find((p) => p.fallbackUrl)?.fallbackUrl || null,
  };
}

export function sendToExtension(payload, timeoutMs = 2500) {
  const extId = getExtensionId();
  if (!extId || typeof window === 'undefined' || !window.chrome?.runtime?.sendMessage) {
    return Promise.resolve({ ok: false, missingExtension: true, error: 'Extension not connected.' });
  }
  const commandId = payload.commandId || `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve({ ok: false, error: 'Extension did not respond in time.' });
      }
    }, timeoutMs);
    try {
      window.chrome.runtime.sendMessage(extId, { ...payload, commandId }, (response) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (window.chrome.runtime.lastError) {
          resolve({ ok: false, missingExtension: true, error: window.chrome.runtime.lastError.message });
        } else {
          resolve(response || { ok: false, error: 'Empty extension response.' });
        }
      });
    } catch (err) {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve({ ok: false, missingExtension: true, error: err?.message || 'Unable to contact extension.' });
      }
    }
  });
}

export async function pingBrowserExtension() {
  return sendToExtension({ type: 'PING' }, 1800);
}
