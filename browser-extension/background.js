// NexusAI Browser Control — Manifest V3 Service Worker
// Strictly executes ONLY allowlisted structured browser actions.
// Never evaluates arbitrary JavaScript or accepts unsafe protocols.

const ALLOWED_PROTOCOLS = new Set(['https:', 'http:']);
const RECENT_COMMANDS = new Map(); // commandId -> timestamp for deduplication
const DEDUPE_TTL_MS = 8000;
const NEXUS_URL_HINTS = ['onrender.com', 'vercel.app', 'localhost:5173', '127.0.0.1:5173'];

function isSafeUrl(raw) {
  try {
    const parsed = new URL(String(raw || '').trim());
    if (!ALLOWED_PROTOCOLS.has(parsed.protocol)) return false;
    if (parsed.protocol === 'http:') {
      const host = parsed.hostname.toLowerCase();
      if (host !== 'localhost' && host !== '127.0.0.1') return false;
    }
    return true;
  } catch {
    return false;
  }
}

function pruneDedupe() {
  const now = Date.now();
  for (const [id, ts] of RECENT_COMMANDS.entries()) {
    if (now - ts > DEDUPE_TTL_MS) RECENT_COMMANDS.delete(id);
  }
}

async function getActiveTab() {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  return tabs[0] || null;
}

async function runMediaInTab(tabId, command) {
  const results = await chrome.scripting.executeScript({
    target: { tabId },
    func: (cmd) => {
      const video = document.querySelector('video');
      if (!video) return { ok: false, error: 'No video element found on this page.' };
      try {
        switch (cmd) {
          case 'play':
          case 'resume':
            video.play?.();
            return { ok: true, message: 'Playing video.' };
          case 'pause':
            video.pause?.();
            return { ok: true, message: 'Paused video.' };
          case 'mute':
            video.muted = true;
            return { ok: true, message: 'Muted video.' };
          case 'unmute':
            video.muted = false;
            return { ok: true, message: 'Unmuted video.' };
          case 'volume_up':
            video.volume = Math.min(1, Number((video.volume + 0.15).toFixed(2)));
            return { ok: true, message: `Volume ${Math.round(video.volume * 100)}%.` };
          case 'volume_down':
            video.volume = Math.max(0, Number((video.volume - 0.15).toFixed(2)));
            return { ok: true, message: `Volume ${Math.round(video.volume * 100)}%.` };
          case 'forward_10':
            video.currentTime = Math.min(video.duration || Infinity, video.currentTime + 10);
            return { ok: true, message: 'Skipped forward 10 seconds.' };
          case 'backward_10':
            video.currentTime = Math.max(0, video.currentTime - 10);
            return { ok: true, message: 'Rewound 10 seconds.' };
          case 'fullscreen_enter':
            video.requestFullscreen?.().catch(() => {});
            return { ok: true, message: 'Requested fullscreen.' };
          case 'fullscreen_exit':
            document.exitFullscreen?.().catch(() => {});
            return { ok: true, message: 'Exited fullscreen.' };
          case 'play_first_video': {
            const first = document.querySelector('ytd-video-renderer a#video-title, a#thumbnail[href*="/watch"]');
            if (first && first.href) {
              first.click();
              return { ok: true, message: 'Opening first video.' };
            }
            return { ok: false, error: 'Could not find a video result to play.' };
          }
          default:
            return { ok: false, error: `Unsupported media command: ${cmd}` };
        }
      } catch (err) {
        return { ok: false, error: err?.message || 'Media action blocked by browser.' };
      }
    },
    args: [command],
  });
  return results?.[0]?.result || { ok: false, error: 'No response from tab.' };
}

async function runScrollInTab(tabId, direction) {
  const results = await chrome.scripting.executeScript({
    target: { tabId },
    func: (dir) => {
      if (dir === 'top') window.scrollTo({ top: 0, behavior: 'smooth' });
      else if (dir === 'bottom') window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' });
      else if (dir === 'up') window.scrollBy({ top: -Math.round(window.innerHeight * 0.7), behavior: 'smooth' });
      else window.scrollBy({ top: Math.round(window.innerHeight * 0.7), behavior: 'smooth' });
      return { ok: true, message: `Scrolled ${dir}.` };
    },
    args: [direction],
  });
  return results?.[0]?.result || { ok: false, error: 'Scroll failed.' };
}

async function executeAction(action) {
  const type = String(action?.type || '').toUpperCase();
  switch (type) {
    case 'PING':
      return {
        ok: true,
        extension: 'NexusAI Browser Control',
        version: chrome.runtime.getManifest().version,
        browser: navigator.userAgent.includes('Edg/') ? 'Microsoft Edge' : 'Google Chrome',
      };

    case 'OPEN_NEW_TAB': {
      const targetUrl = action.url && isSafeUrl(action.url) ? action.url : undefined;
      const tab = await chrome.tabs.create({ url: targetUrl, active: action.active !== false });
      return { ok: true, tabId: tab.id, message: targetUrl ? `Opened ${targetUrl}` : 'Opened a new tab.' };
    }

    case 'OPEN_WINDOW': {
      const targetUrl = action.url && isSafeUrl(action.url) ? action.url : undefined;
      const win = await chrome.windows.create({ url: targetUrl, focused: true });
      return { ok: true, windowId: win.id, message: 'Opened a new browser window.' };
    }

    case 'OPEN_WEBSITE':
    case 'SEARCH_GOOGLE':
    case 'SEARCH_YOUTUBE':
    case 'SEARCH_GITHUB':
    case 'SEARCH_MAPS': {
      let url = action.url;
      const q = encodeURIComponent(String(action.query || '').trim());
      if (type === 'SEARCH_GOOGLE') url = `https://www.google.com/search?q=${q}`;
      else if (type === 'SEARCH_YOUTUBE') url = `https://www.youtube.com/results?search_query=${q}`;
      else if (type === 'SEARCH_GITHUB') url = `https://github.com/search?q=${q}`;
      else if (type === 'SEARCH_MAPS') url = `https://www.google.com/maps/search/${q}`;

      if (!isSafeUrl(url)) return { ok: false, error: 'Blocked unsafe or invalid URL.' };

      const newTab = action.newTab !== false;
      if (newTab) {
        const tab = await chrome.tabs.create({ url, active: true });
        return { ok: true, tabId: tab.id, url, message: `Opened ${url}` };
      }
      const active = await getActiveTab();
      if (active) {
        await chrome.tabs.update(active.id, { url });
        return { ok: true, tabId: active.id, url, message: `Navigated to ${url}` };
      }
      const tab = await chrome.tabs.create({ url, active: true });
      return { ok: true, tabId: tab.id, url, message: `Opened ${url}` };
    }

    case 'SWITCH_TAB':
    case 'FIND_TAB': {
      const query = String(action.query || '').trim().toLowerCase();
      const tabs = await chrome.tabs.query({});
      const found = tabs.find(
        (t) => (t.title || '').toLowerCase().includes(query) || (t.url || '').toLowerCase().includes(query)
      );
      if (!found) return { ok: false, error: `No open tab matches "${query}".` };
      await chrome.tabs.update(found.id, { active: true });
      await chrome.windows.update(found.windowId, { focused: true });
      return { ok: true, tabId: found.id, message: `Switched to ${found.title || found.url}.` };
    }

    case 'RETURN_TO_NEXUS': {
      const tabs = await chrome.tabs.query({});
      const nexus = tabs.find((t) => NEXUS_URL_HINTS.some((h) => (t.url || '').includes(h)));
      if (!nexus) return { ok: false, error: 'No open NexusAI tab found.' };
      await chrome.tabs.update(nexus.id, { active: true });
      await chrome.windows.update(nexus.windowId, { focused: true });
      return { ok: true, tabId: nexus.id, message: 'Returned to NexusAI.' };
    }

    case 'CLOSE_TAB': {
      if (action.confirmed !== true) {
        return { ok: false, requiresConfirmation: true, error: 'Confirmation required to close a tab.' };
      }
      const active = await getActiveTab();
      if (!active) return { ok: false, error: 'No active tab to close.' };
      await chrome.tabs.remove(active.id);
      return { ok: true, message: 'Closed the tab.' };
    }

    case 'REOPEN_CLOSED_TAB': {
      const restored = await chrome.sessions.restore();
      return restored
        ? { ok: true, message: 'Reopened recently closed tab.' }
        : { ok: false, error: 'No recently closed tab available.' };
    }

    case 'REFRESH': {
      const active = await getActiveTab();
      if (!active) return { ok: false, error: 'No active tab.' };
      await chrome.tabs.reload(active.id);
      return { ok: true, message: 'Refreshed page.' };
    }

    case 'GO_BACK': {
      const active = await getActiveTab();
      if (!active) return { ok: false, error: 'No active tab.' };
      await chrome.tabs.goBack(active.id);
      return { ok: true, message: 'Navigated back.' };
    }

    case 'GO_FORWARD': {
      const active = await getActiveTab();
      if (!active) return { ok: false, error: 'No active tab.' };
      await chrome.tabs.goForward(active.id);
      return { ok: true, message: 'Navigated forward.' };
    }

    case 'SCROLL': {
      const active = await getActiveTab();
      if (!active) return { ok: false, error: 'No active tab.' };
      return runScrollInTab(active.id, action.direction || 'down');
    }

    case 'ZOOM': {
      const active = await getActiveTab();
      if (!active) return { ok: false, error: 'No active tab.' };
      const cur = await chrome.tabs.getZoom(active.id);
      const next = action.direction === 'out' ? Math.max(0.5, cur - 0.15) : Math.min(3.0, cur + 0.15);
      await chrome.tabs.setZoom(active.id, next);
      return { ok: true, message: `Zoom ${Math.round(next * 100)}%.` };
    }

    case 'MEDIA_CONTROL': {
      const active = await getActiveTab();
      if (!active) return { ok: false, error: 'No active tab.' };
      return runMediaInTab(active.id, action.command || 'pause');
    }

    default:
      return { ok: false, error: `Unsupported action type: ${type}` };
  }
}

async function handleBatch(msg) {
  pruneDedupe();
  if (msg?.commandId) {
    if (RECENT_COMMANDS.has(msg.commandId)) {
      return { ok: true, duplicate: true, message: 'Command already executed.' };
    }
    RECENT_COMMANDS.set(msg.commandId, Date.now());
  }

  const actions = Array.isArray(msg?.actions) ? msg.actions : msg?.type ? [msg] : [];
  if (!actions.length) return { ok: false, error: 'No valid browser action provided.' };

  const results = [];
  for (const act of actions.slice(0, 6)) {
    try {
      const r = await executeAction(act);
      results.push(r);
      if (!r.ok && !r.requiresConfirmation) break;
    } catch (err) {
      results.push({ ok: false, error: err?.message || 'Action failed.' });
      break;
    }
  }
  const allOk = results.every((r) => r.ok);
  return { ok: allOk, results, message: results.map((r) => r.message || r.error).filter(Boolean).join(' ') };
}

function isAllowedExternalSender(sender) {
  try {
    const raw = sender?.origin || sender?.url || '';
    if (!raw) return false;
    const u = new URL(raw);
    const host = u.hostname.toLowerCase();
    if (u.protocol === 'http:' && (host === 'localhost' || host === '127.0.0.1')) return true;
    if (u.protocol === 'https:') {
      if (/^nexus-[a-z0-9-]+\.onrender\.com$/.test(host)) return true;
      if (/^nexus-[a-z0-9-]+\.vercel\.app$/.test(host)) return true;
    }
    return false;
  } catch {
    return false;
  }
}

chrome.runtime.onMessageExternal.addListener((msg, sender, sendResponse) => {
  if (!isAllowedExternalSender(sender)) {
    sendResponse({ ok: false, error: 'Unauthorized origin.' });
    return false;
  }
  handleBatch(msg).then(sendResponse);
  return true;
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  handleBatch(msg).then(sendResponse);
  return true;
});
