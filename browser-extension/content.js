// NexusAI Browser Control — Restricted Content Script (YouTube media helper)
// Does NOT monitor keystrokes, passwords, cookies, or page contents.
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === 'NEXUS_MEDIA_PING') {
    const hasVideo = Boolean(document.querySelector('video'));
    sendResponse({ ok: true, hasVideo });
  }
});
