export function createSpeechRecognition({ language = 'en-IN', onFinal, onInterim, onError, onEnd }) {
  if (typeof window === 'undefined') return null;
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Recognition) return null;

  const recognition = new Recognition();
  recognition.lang = language;
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.maxAlternatives = 1;

  const processed = new Set();

  recognition.onresult = (event) => {
    let interim = '';
    for (let i = event.resultIndex; i < event.results.length; i += 1) {
      const result = event.results[i];
      const txt = (result?.[0]?.transcript || '').trim();
      if (!txt) continue;
      if (result.isFinal) {
        if (!processed.has(i)) {
          processed.add(i);
          onFinal?.(txt);
        }
      } else {
        interim += `${txt} `;
      }
    }
    onInterim?.(interim.trim());
  };

  recognition.onerror = (event) => onError?.(event.error);
  recognition.onend = () => {
    processed.clear();
    onEnd?.();
  };

  return recognition;
}
