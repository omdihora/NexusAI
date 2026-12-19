function stripForSpeech(text) {
  return String(text || '')
    .replace(/```[\s\S]*?```/g, ' Code block omitted. ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[*_#>-]{1,3}/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export class SpeechQueue {
  constructor(language = 'en-IN', rate = 0.98) {
    this.language = language;
    this.rate = rate;
    this.voice = null;
    this.muted = false;
    this.queue = [];
    this.speaking = false;
    this.generation = 0;
    this.onStateChange = null;
  }

  setLanguage(lang) {
    this.language = lang || 'en-IN';
  }

  setRate(rate) {
    this.rate = Math.max(0.6, Math.min(1.5, Number(rate) || 0.98));
  }

  setVoice(voice) {
    this.voice = voice || null;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.muted) this.stop();
  }

  enqueue(text) {
    if (this.muted || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const clean = stripForSpeech(text);
    if (!clean) return;
    this.queue.push(clean);
    if (!this.speaking) this.next();
  }

  next() {
    if (!this.queue.length || this.muted) {
      this.speaking = false;
      this.onStateChange?.(false);
      return;
    }
    const gen = this.generation;
    const chunk = this.queue.shift();
    const utterance = new SpeechSynthesisUtterance(chunk);
    utterance.lang = this.language;
    utterance.rate = this.rate;
    if (this.voice) utterance.voice = this.voice;
    this.speaking = true;
    this.onStateChange?.(true);

    const finish = () => {
      if (gen !== this.generation) return;
      this.speaking = false;
      this.next();
    };
    utterance.onend = finish;
    utterance.onerror = finish;
    try {
      window.speechSynthesis.speak(utterance);
    } catch {
      finish();
    }
  }

  stop() {
    this.generation += 1;
    this.queue = [];
    this.speaking = false;
    this.onStateChange?.(false);
    try {
      window.speechSynthesis?.cancel();
    } catch {
      // ignore
    }
  }
}

export class InterruptionController {
  constructor({ speechQueue, onInterrupted, thresholdMs = 450 }) {
    this.speechQueue = speechQueue;
    this.onInterrupted = onInterrupted;
    this.thresholdMs = thresholdMs;
    this.abortController = null;
    this.speechStartedAt = null;
  }

  setRequest(controller) {
    this.abortController = controller;
  }

  onVoiceActivity({ speaking, reliable, timestamp = performance.now() }) {
    if (!speaking || !reliable) {
      this.speechStartedAt = null;
      return;
    }
    this.speechStartedAt ??= timestamp;
    if (this.speechQueue?.speaking && timestamp - this.speechStartedAt >= this.thresholdMs) {
      this.interrupt();
    }
  }

  interrupt() {
    this.abortController?.abort();
    this.speechQueue?.stop();
    this.speechStartedAt = null;
    this.onInterrupted?.();
  }
}
