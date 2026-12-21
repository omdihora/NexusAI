export function speakQuestion(text, options = {}) {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window) || !text) {
      resolve();
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(String(text));
      utterance.lang = options.language || 'en-IN';
      utterance.rate = options.rate ?? 0.95;
      utterance.pitch = options.pitch ?? 1;
      utterance.volume = options.volume ?? 1;
      if (options.voice) utterance.voice = options.voice;

      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        resolve();
      };
      const check = () => {
        if (!window.speechSynthesis.speaking && !window.speechSynthesis.pending) done();
        else timer = window.setTimeout(check, 500);
      };
      let timer = window.setTimeout(check, Math.max(8000, String(text).length * 140));
      utterance.onend = done;
      utterance.onerror = done;
      window.speechSynthesis.speak(utterance);
    } catch {
      resolve();
    }
  });
}

export function stopInterviewerVoice() {
  try {
    window.speechSynthesis?.cancel();
  } catch {
    // ignore
  }
}
