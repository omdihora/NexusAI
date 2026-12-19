export function monitorBrowserSecurity({ onEvent, isActive }) {
  let lastTabSwitchAt = 0;

  function onVisibilityChange() {
    if (isActive() && document.visibilityState === 'hidden') {
      lastTabSwitchAt = Date.now();
      onEvent({
        type: 'TAB_SWITCH',
        timestamp: lastTabSwitchAt,
      });
    }
  }

  function onFullscreenChange() {
    if (isActive() && !document.fullscreenElement) {
      // Avoid double-firing when a tab switch itself causes fullscreen exit within 1.5s
      if (Date.now() - lastTabSwitchAt < 1500) return;
      onEvent({
        type: 'FULLSCREEN_EXIT',
        timestamp: Date.now(),
      });
    }
  }

  document.addEventListener('visibilitychange', onVisibilityChange);
  document.addEventListener('fullscreenchange', onFullscreenChange);

  return () => {
    document.removeEventListener('visibilitychange', onVisibilityChange);
    document.removeEventListener('fullscreenchange', onFullscreenChange);
  };
}

export async function enterInterviewFullscreen() {
  if (typeof document === 'undefined' || !document.fullscreenEnabled) {
    return false;
  }
  try {
    if (!document.fullscreenElement) {
      await document.documentElement.requestFullscreen();
    }
    return true;
  } catch {
    return false;
  }
}

export async function exitInterviewFullscreen() {
  try {
    if (typeof document !== 'undefined' && document.fullscreenElement) {
      await document.exitFullscreen();
    }
  } catch {
    // ignore
  }
}
