export function isSpeechRecognitionSupported() {
  if (typeof window === 'undefined') return false;
  return Boolean(window.SpeechRecognition || window.webkitSpeechRecognition);
}

/**
 * Resilient browser Web Speech API manager:
 * - Handles Chrome/Edge automatic session ends with clean auto-restart while listening.
 * - Prevents duplicate final chunks within a recognition session.
 * - Stops immediately on permanent errors (not-allowed, service-not-allowed, audio-capture).
 */
export function createSpeechRecognition({
  language = 'en-IN',
  onSpeech,
  onFinal,
  onInterim,
  onStatus,
  onError,
  onEnd,
}) {
  if (!isSpeechRecognitionSupported()) {
    onError?.('not-supported');
    return null;
  }

  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  let shouldKeepListening = false;
  let active = false;
  let restartTimer = null;
  let fatalError = false;
  let recognition = null;

  const clearTimer = () => {
    if (restartTimer) {
      window.clearTimeout(restartTimer);
      restartTimer = null;
    }
  };

  const buildAndStart = () => {
    if (!shouldKeepListening || fatalError) return;
    try {
      const rec = new Recognition();
      rec.lang = language || 'en-IN';
      rec.continuous = true;
      rec.interimResults = true;
      rec.maxAlternatives = 1;

      const processedFinal = new Set();

      rec.onstart = () => {
        if (!shouldKeepListening) return;
        active = true;
        onStatus?.('listening');
      };

      rec.onspeechstart = () => shouldKeepListening && onSpeech?.(true);
      rec.onspeechend = () => shouldKeepListening && onSpeech?.(false);
      rec.onresult = (event) => {
        if (!shouldKeepListening) return;
        let interim = '';
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const result = event.results[i];
          const txt = (result?.[0]?.transcript || '').trim();
          if (!txt) continue;
          if (result.isFinal) {
            if (!processedFinal.has(i)) {
              processedFinal.add(i);
              onFinal?.(txt);
            }
          } else {
            interim += `${txt} `;
          }
        }
        onInterim?.(interim.trim());
      };

      rec.onerror = (event) => {
        if (!shouldKeepListening) return;
        const code = event?.error || 'unknown';
        if (code === 'no-speech' || code === 'aborted') {
          return;
        }
        if (code === 'not-allowed' || code === 'service-not-allowed' || code === 'audio-capture') {
          fatalError = true;
          shouldKeepListening = false;
          onStatus?.('error');
        }
        onError?.(code);
      };

      rec.onend = () => {
        active = false;
        if (!shouldKeepListening) return;
        onSpeech?.(false);
        processedFinal.clear();
        onInterim?.('');
        if (shouldKeepListening && !fatalError) {
          clearTimer();
          restartTimer = window.setTimeout(() => {
            if (shouldKeepListening && !fatalError) buildAndStart();
          }, 180);
        } else {
          onStatus?.('idle');
          onEnd?.();
        }
      };

      recognition = rec;
      rec.start();
    } catch {
      active = false;
      if (shouldKeepListening && !fatalError) {
        clearTimer();
        restartTimer = window.setTimeout(() => {
          if (shouldKeepListening && !fatalError) buildAndStart();
        }, 450);
      }
    }
  };

  return {
    start() {
      fatalError = false;
      shouldKeepListening = true;
      if (!active) buildAndStart();
    },
    stop() {
      shouldKeepListening = false;
      clearTimer();
      try {
        recognition?.stop();
      } catch {
        // ignore
      }
    },
    abort() {
      shouldKeepListening = false;
      clearTimer();
      try {
        recognition?.abort();
      } catch {
        // ignore
      }
      active = false;
      onInterim?.('');
      onStatus?.('idle');
    },
    isListening() {
      return shouldKeepListening && active;
    },
  };
}
