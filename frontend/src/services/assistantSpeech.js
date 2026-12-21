// Smooth, crack-free playback channel for Nexus Voice Assistant & chat read-aloud.
// Uses natural voice selection, markdown cleanup, sentence chunking, and cancel cooldown.

const pending = [];
let playing = null;
let cachedVoices = [];

function loadVoices() {
  try {
    const list = window.speechSynthesis?.getVoices?.() || [];
    if (list.length) cachedVoices = list;
  } catch {
    // ignore
  }
  return cachedVoices;
}

if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
  loadVoices();
  window.speechSynthesis.addEventListener?.('voiceschanged', loadVoices);
}

function pickBestVoice(lang) {
  const voices = cachedVoices.length ? cachedVoices : loadVoices();
  if (!voices.length) return null;
  const target = String(lang || 'en-IN').toLowerCase();
  const base = target.split('-')[0];

  const score = (v) => {
    const name = (v.name || '').toLowerCase();
    const vl = (v.lang || '').toLowerCase();
    let s = 0;
    if (vl === target) s += 40;
    else if (vl.startsWith(base)) s += 25;
    if (name.includes('natural')) s += 35;
    if (name.includes('neural')) s += 30;
    if (name.includes('google')) s += 22;
    if (name.includes('microsoft')) s += 16;
    if (name.includes('aria') || name.includes('neerja') || name.includes('prabhat') || name.includes('samantha')) s += 18;
    if (v.localService) s += 6; // smoother, zero network stutter
    return s;
  };

  const candidates = voices.filter((v) => (v.lang || '').toLowerCase().startsWith(base));
  const pool = candidates.length ? candidates : voices;
  return [...pool].sort((a, b) => score(b) - score(a))[0] || null;
}

function cleanForSpeech(raw) {
  return String(raw || '')
    .replace(/```[\s\S]*?```/g, ' code snippet omitted. ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[*_~#>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitIntoChunks(text, maxLen = 170) {
  if (!text) return [];
  const sentences = text.match(/[^.!?\n]+[.!?\n]*/g) || [text];
  const chunks = [];
  let buf = '';
  for (const s of sentences) {
    const trimmed = s.trim();
    if (!trimmed) continue;
    if ((buf + ' ' + trimmed).trim().length <= maxLen) {
      buf = (buf + ' ' + trimmed).trim();
    } else {
      if (buf) chunks.push(buf);
      buf = trimmed.length > maxLen ? trimmed.slice(0, maxLen) : trimmed;
    }
  }
  if (buf) chunks.push(buf);
  return chunks;
}

function pump() {
  if (playing || !pending.length) return;
  const item = (playing = pending.shift());
  let pollTimer = null;
  let kickTimer = null;
  let chunkIndex = 0;

  const finish = () => {
    if (playing !== item) return;
    if (pollTimer) clearInterval(pollTimer);
    if (kickTimer) clearTimeout(kickTimer);
    playing = null;
    item.done?.();
    pump();
  };
  item.finish = finish;

  const cleaned = cleanForSpeech(item.text);
  const chunks = splitIntoChunks(cleaned);
  if (!chunks.length || typeof window === 'undefined' || !('speechSynthesis' in window)) {
    finish();
    return;
  }

  const opts = item.options || {};
  const chosenVoice = pickBestVoice(opts.lang);
  const safeRate = Math.max(0.85, Math.min(1.25, Number(opts.rate) || 1.0));
  const safePitch = Math.max(0.85, Math.min(1.15, Number(opts.pitch) || 1.0));

  const speakNext = () => {
    if (playing !== item) return;
    if (chunkIndex >= chunks.length) {
      finish();
      return;
    }
    try {
      const utterance = new SpeechSynthesisUtterance(chunks[chunkIndex++]);
      utterance.lang = opts.lang || 'en-IN';
      utterance.rate = safeRate;
      utterance.pitch = safePitch;
      utterance.volume = 1;
      if (chosenVoice) utterance.voice = chosenVoice;
      utterance.onend = () => {
        if (playing !== item) return;
        speakNext();
      };
      utterance.onerror = () => {
        if (playing !== item) return;
        finish();
      };
      window.speechSynthesis.speak(utterance);
      // Resume if Chromium pauses long synthesis silently
      if (window.speechSynthesis.paused) {
        window.speechSynthesis.resume();
      }
    } catch {
      finish();
    }
  };

  // Small 45ms settle after any prior cancel prevents audio buffer cracking
  kickTimer = setTimeout(() => {
    if (playing !== item) return;
    speakNext();
    pollTimer = setInterval(() => {
      if (playing !== item) return;
      if (window.speechSynthesis?.paused) {
        try { window.speechSynthesis.resume(); } catch {}
      }
      if (!window.speechSynthesis?.speaking && !window.speechSynthesis?.pending && chunkIndex >= chunks.length) {
        finish();
      }
    }, 900);
  }, 45);
}

export function playSpeech(text, options, done) {
  pending.push({ text, options, done });
  pump();
}

export function cancelSpeech() {
  const cancelled = pending.splice(0);
  const item = playing;
  if (item) {
    try {
      window.speechSynthesis?.cancel();
    } finally {
      item.finish?.();
    }
  }
  for (const entry of cancelled) entry.done?.();
}
